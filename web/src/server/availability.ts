import { and, asc, eq, lt, sql } from "drizzle-orm";
import { bookings, photographerHours, photographers } from "@/db/schema";
import type { Service } from "@/lib/domain/services";
import { queryRows, together, type DbLike } from "@/db/client";
import { afterBusinessDays, noticeHours, type StudioDay } from "@/lib/domain/availability";
import { daysBetween, isIsoDate, isoWeekday, type DayType, type IsoDate } from "@/lib/domain/time";
import { dayTypeFor } from "@/lib/catalog-view";
import { type Catalog } from "./catalog";
import { releaseHolds } from "./holds";
import { giveBackUnmadeMinutes } from "./membership-minutes";
import { giveBackUnmade } from "./promos";
import { clockChangeOn, dayBoundsUtc, localDateOf, localMinuteOn, localMinuteOnFloor } from "./tz";

/**
 * Free the slots of bookings whose payment never completed (the server
 * stopped while the card was answering), and give back the codes they spent:
 * the booking was never made. Runs before every availability read and every
 * booking attempt, so no scheduler is needed.
 */
export async function releaseExpiredHolds(db: DbLike, now: Date): Promise<number> {
  // Almost always nothing is due: one read of an index (`bookings_pending_hold_idx`) says so, and spares every
  // availability read a write transaction. What is found is released under the transaction below, as before.
  const due = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.status, "pending_payment"), lt(bookings.holdExpiresAt, now)))
    .limit(1);
  if (due.length === 0) return 0;
  return db.transaction(async (tx) => {
    const expired = await tx
      .update(bookings)
      .set({ status: "expired" })
      .where(and(eq(bookings.status, "pending_payment"), lt(bookings.holdExpiresAt, now)))
      .returning({
        id: bookings.id,
        promoCodeId: bookings.promoCodeId,
        promoDiscountCents: bookings.promoDiscountCents,
        creditAppliedCents: bookings.creditAppliedCents,
      });
    if (expired.length === 0) return 0;
    await releaseHolds(
      tx,
      expired.map((b) => b.id),
    );
    for (const booking of expired) await giveBackUnmade(tx, booking);
    await giveBackUnmadeMinutes(
      tx,
      expired.map((b) => b.id),
    );
    return expired.length;
  });
}

export type WindowProblem = "invalid_date" | "past" | "too_far";

export interface DayAvailability {
  date: IsoDate;
  dayType: DayType;
  /** Set when nothing on this date can be booked at all. */
  problem: WindowProblem | null;
  /** Starts earlier than this minute are inside the minimum notice period. */
  earliestStartMinute: number;
  days: StudioDay[];
  /**
   * The photographer's day, when it was asked for: the hours they work and
   * the time they are taken. Its `studioId` is the photographer's id. Null
   * when there is no photographer to book.
   */
  photographer?: StudioDay | null;
}

/** Which dates can be booked right now, and from what time on the first day. */
function bookingWindow(
  date: string,
  now: Date,
  settings: Catalog["settings"],
  /** The first day that can be booked at all, when the notice is days rather than hours (content creation's). */
  firstDate: IsoDate | null = null,
): { problem: WindowProblem | null; earliestStartMinute: number } {
  if (!isIsoDate(date)) return { problem: "invalid_date", earliestStartMinute: 1440 };
  const today = localDateOf(now);
  if (date < today) return { problem: "past", earliestStartMinute: 1440 };
  if (daysBetween(today, date) > settings.maxAdvanceDays) return { problem: "too_far", earliestStartMinute: 1440 };
  // Before the first day of a notice in days: nothing to offer, as a time inside the notice in hours.
  if (firstDate !== null && date < firstDate) return { problem: null, earliestStartMinute: 1440 };
  const earliest = new Date(now.getTime() + settings.minLeadHours * 3_600_000);
  return { problem: null, earliestStartMinute: localMinuteOn(earliest, date) };
}

export interface AvailabilityOptions {
  /** Leave this booking's own holds out. For moving it: its present time does not stand in its own way. */
  excludeBookingId?: string;
  /**
   * An administrator is booking or moving. The notice period that customers
   * have to give does not apply: any time from now on can be chosen. Opening
   * hours, existing bookings and the gap between them apply as for anyone; an owner passes over them only through
   * src/server/override.ts.
   */
  asAdmin?: boolean;
  /**
   * Also report the day of a session's person: for a session, which needs both the studio and the person. True is the
   * photographer's; a service names whose (question 69 in ProjectLibrary.md).
   */
  withPhotographer?: boolean | Service;
}

/** Whose session a booking is, by the person it holds; false for a studio rental, which holds nobody. */
export async function sessionServiceOf(db: DbLike, photographerId: string | null): Promise<Service | false> {
  if (photographerId === null) return false;
  const [person] = await db.select({ service: photographers.service }).from(photographers).where(eq(photographers.id, photographerId)).limit(1);
  return person?.service ?? "photography";
}

/** The service a `withPhotographer` option asks for, or null when it asks for none. */
export const serviceAsked = (asked: boolean | Service | undefined): Service | null => (asked === true ? "photography" : asked ? asked : null);

/** When a studio, or a session's person, is taken: from one instant until another. */
interface TakenTime {
  start: Date;
  end: Date;
}

type HoldRow = { start_at: string | Date; end_at: string | Date };
type Instants = { start: Date; end: Date };

const takenOf = (row: HoldRow): TakenTime => ({ start: new Date(row.start_at), end: new Date(row.end_at) });

/** The time each studio is taken between two instants, by studio. */
async function loadStudioHolds(db: DbLike, range: Instants, excludeBookingId: string | null): Promise<Map<string, TakenTime[]>> {
  const rows = await queryRows<HoldRow & { studio_id: string }>(
    db,
    sql`
      select studio_id, lower(occupied) as start_at, upper(occupied) as end_at
      from studio_holds
      where active
        and occupied && tstzrange(${range.start.toISOString()}::timestamptz, ${range.end.toISOString()}::timestamptz, '[)')
        and (${excludeBookingId}::uuid is null or booking_id is distinct from ${excludeBookingId}::uuid)
    `,
  );
  const byStudio = new Map<string, TakenTime[]>();
  for (const row of rows) {
    const taken = byStudio.get(row.studio_id);
    if (taken) taken.push(takenOf(row));
    else byStudio.set(row.studio_id, [takenOf(row)]);
  }
  return byStudio;
}

/** A session's person: the hours they work, by weekday, and the time they are already taken. */
interface PersonTime {
  id: string;
  hours: Map<number, { openMinute: number; closeMinute: number }>;
  taken: TakenTime[];
}

/**
 * The person who gives a service's sessions, the hours they work, and the time they are already taken between two
 * instants: by sessions, in whatever studio, and by time blocked in the admin. Null when there is nobody to book.
 */
async function loadPersonTime(db: DbLike, range: Instants, excludeBookingId: string | null, service: Service): Promise<PersonTime | null> {
  const [person] = await db
    .select({ id: photographers.id })
    .from(photographers)
    .where(and(eq(photographers.active, true), eq(photographers.service, service)))
    .orderBy(asc(photographers.sortOrder), asc(photographers.name))
    .limit(1);
  if (!person) return null;
  const [hours, holds] = await together(db, [
    () => db.select().from(photographerHours).where(eq(photographerHours.photographerId, person.id)),
    () =>
      queryRows<HoldRow>(
        db,
        sql`
          select lower(occupied) as start_at, upper(occupied) as end_at
          from photographer_holds
          where active
            and photographer_id = ${person.id}
            and occupied && tstzrange(${range.start.toISOString()}::timestamptz, ${range.end.toISOString()}::timestamptz, '[)')
            and (${excludeBookingId}::uuid is null or booking_id is distinct from ${excludeBookingId}::uuid)
        `,
      ),
  ]);
  return { id: person.id, hours: new Map(hours.map((row) => [row.weekday, row])), taken: holds.map(takenOf) };
}

/**
 * The part of each taken time that falls on `date`, in that day's wall-clock minutes, with the hour the clocks skip or
 * repeat on it: earliest first.
 */
function busyOn(taken: TakenTime[], date: IsoDate): { start: number; end: number }[] {
  const day = dayBoundsUtc(date);
  const change = clockChangeOn(date);
  return taken
    .filter((time) => time.start.getTime() < day.end.getTime() && time.end.getTime() > day.start.getTime())
    .map((time) => ({ start: localMinuteOnFloor(time.start, date), end: localMinuteOn(time.end, date) }))
    .filter((span) => span.end > span.start)
    .concat(change ? [change] : [])
    .sort((a, b) => a.start - b.start || a.end - b.end);
}

/**
 * Opening hours and taken time for every active studio on each of `dates`, by the date as it was given. The taken
 * time of all of them is read together: one query for the studios and three for a session's person, however many days
 * are asked for. The month calendar asks for a month's days; until the code review of 2026-12-04 it read each day by
 * itself, up to 124 queries for one month. The dates are meant to lie near each other: everything from the first that
 * can be booked to the last is read.
 */
export async function loadDaysAvailability(
  db: DbLike,
  catalog: Catalog,
  dates: readonly string[],
  now: Date,
  options: AvailabilityOptions = {},
): Promise<Map<string, DayAvailability>> {
  // The notice customers give: none for an administrator, and longer for a session with the photographer.
  const service = serviceAsked(options.withPhotographer);
  const minLeadHours = options.asAdmin ? 0 : noticeHours(catalog.settings, service === "photography");
  // Content creation's notice is business days (question 69): from the start of the first day it allows.
  const firstDate = !options.asAdmin && service === "content" ? afterBusinessDays(localDateOf(now), catalog.settings.contentNoticeBusinessDays) : null;
  const settings = { ...catalog.settings, minLeadHours };
  const windows = new Map(dates.map((date) => [date, bookingWindow(date, now, settings, firstDate)]));

  // A date that cannot be booked (past, or beyond the horizon) is answered with its problem, and its taken time is not
  // read: nothing is offered on it, and a date far enough ahead (9999-12-31) ends in a year the database cannot read.
  const open = [...windows].filter(([, window]) => window.problem === null).map(([date]) => date).sort();
  const range = open.length > 0 ? { start: dayBoundsUtc(open[0]).start, end: dayBoundsUtc(open[open.length - 1]).end } : null;
  const exclude = options.excludeBookingId ?? null;
  const [holds, person] = range
    ? await together(db, [() => loadStudioHolds(db, range, exclude), () => (service ? loadPersonTime(db, range, exclude, service) : null)])
    : [new Map<string, TakenTime[]>(), null];
  // Between two sessions the photographer keeps the gap the studios keep between bookings.
  const personBuffer = Math.max(0, ...catalog.studios.map((studio) => studio.bufferMinutes));

  const loaded = new Map<string, DayAvailability>();
  for (const [date, window] of windows) {
    if (window.problem === "invalid_date") {
      loaded.set(date, { date, dayType: "weekday", problem: window.problem, earliestStartMinute: 1440, days: [] });
      continue;
    }
    const weekday = isoWeekday(date);
    const days: StudioDay[] = catalog.studios.map((studio) => {
      const hours = studio.hours[weekday];
      return {
        studioId: studio.id,
        openMinute: hours ? hours.openMinute : null,
        closeMinute: hours ? hours.closeMinute : null,
        bufferMinutes: studio.bufferMinutes,
        busy: busyOn(holds.get(studio.id) ?? [], date),
      };
    });
    const worked = person?.hours.get(weekday);
    const photographer: StudioDay | null = person
      ? { studioId: person.id, openMinute: worked ? worked.openMinute : null, closeMinute: worked ? worked.closeMinute : null, bufferMinutes: personBuffer, busy: busyOn(person.taken, date), anyStart: true }
      : null;
    loaded.set(date, {
      date,
      dayType: dayTypeFor(catalog, date),
      problem: window.problem,
      earliestStartMinute: window.earliestStartMinute,
      days,
      ...(service && !window.problem ? { photographer } : {}),
    });
  }
  return loaded;
}

/** Opening hours and taken time for every active studio on one date. */
export async function loadDayAvailability(db: DbLike, catalog: Catalog, date: string, now: Date, options: AvailabilityOptions = {}): Promise<DayAvailability> {
  return (await loadDaysAvailability(db, catalog, [date], now, options)).get(date)!;
}
