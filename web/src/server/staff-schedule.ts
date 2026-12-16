import { and, asc, eq, gte, inArray, ne } from "drizzle-orm";
import { staffScheduleShifts, staffUnavailable, users } from "@/db/schema";
import type { Db, DbLike } from "@/db/client";
import { worksInAdmin } from "@/lib/abilities";
import { isIsoDate, longDateLabel, type IsoDate } from "@/lib/domain/time";
import { queueEmail, staffShiftEmail } from "./email";
import type { AuthUser } from "./auth";

/**
 * The Staff Schedule (question 163, the owners' request of 2026-12-03): "a very simple scheduling system, not a full
 * employee time-tracking or payroll system".
 *
 *  - Each staff member marks the days, or the hours of a day, when they can't work, with a note if they like, and
 *    removes them again. Several days at once.
 *  - The owners, and the attendants or photographers they choose one by one (`users.manages_schedule`), see everyone on one calendar and
 *    assign, change and remove shifts: a day and its hours.
 *  - Everyone sees their own upcoming shifts.
 *
 * It is kept apart from what clients can book: nothing here blocks an appointment, and the booking code never reads it.
 * The staff are the attendants and photographers (the owners are not on it: they assign).
 */

export const NOTE_MAX = 200;
/** The most days one form may mark or assign at once: a month and a little. */
const DAYS_AT_ONCE_MAX = 40;

const STAFF_ROLES = ["staff", "manager", "photographer"] as const;

export interface ScheduleMember {
  id: string;
  name: string;
  email: string;
  /** Its place in the list, which picks its color on the calendar. */
  index: number;
}

export interface Unavailable {
  id: string;
  userId: string;
  day: IsoDate;
  /** Null for the whole day. */
  startMinute: number | null;
  endMinute: number | null;
  note: string;
}

export interface Shift {
  id: string;
  userId: string;
  day: IsoDate;
  startMinute: number;
  endMinute: number;
  note: string;
}

export interface ScheduleView {
  /** True for someone who sees everyone and assigns shifts. */
  manages: boolean;
  /** Whether the viewer is on the schedule themselves (staff, not an owner). */
  onSchedule: boolean;
  /** Everyone on the schedule, by name; for a staff member who doesn't manage it, only themselves. */
  members: ScheduleMember[];
  /** The month's, and for the lists, what is still to come; for a staff member who doesn't manage it, only their own. */
  unavailable: Unavailable[];
  shifts: Shift[];
}

/**
 * Whether the viewer manages the Staff Schedule: an owner always; an attendant or a photographer the owners chose on the
 * Staff page (the owners' answers of 2026-12-08, 19, question 179 in ProjectLibrary.md). Read at each request, so a
 * change applies at once.
 */
async function managesSchedule(db: DbLike, viewer: AuthUser): Promise<boolean> {
  if (viewer.role === "owner") return true;
  if (!worksInAdmin(viewer.role)) return false;
  const [row] = await db.select({ manages: users.managesSchedule }).from(users).where(eq(users.id, viewer.id)).limit(1);
  return row?.manages === true;
}

/** Everyone who can be scheduled: attendants and photographers, by name, then email. */
async function scheduleMembers(db: DbLike): Promise<ScheduleMember[]> {
  const rows = await db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(inArray(users.role, [...STAFF_ROLES]))
    .orderBy(asc(users.email));
  return rows
    .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email))
    .map((row, index) => ({ id: row.id, name: row.name, email: row.email, index }));
}

/**
 * What the viewer sees from the first day of the month shown (`from`), or from `today` if that is earlier: the calendar,
 * and the lists of what is still to come. Null for someone who doesn't work in the admin.
 */
export async function loadSchedule(db: DbLike, viewer: AuthUser, span: { from: IsoDate; today: IsoDate }): Promise<ScheduleView | null> {
  if (!worksInAdmin(viewer.role)) return null;
  const manages = (await managesSchedule(db, viewer));
  const everyone = await scheduleMembers(db);
  const onSchedule = everyone.some((member) => member.id === viewer.id);
  const members = manages ? everyone : everyone.filter((member) => member.id === viewer.id);
  const ids = members.map((member) => member.id);
  if (ids.length === 0) return { manages, onSchedule, members, unavailable: [], shifts: [] };

  // The month shown, or from today on, whichever starts first: the calendar and the lists below it.
  const from = span.from < span.today ? span.from : span.today;
  const unavailable = await db
    .select()
    .from(staffUnavailable)
    .where(and(inArray(staffUnavailable.userId, ids), gte(staffUnavailable.day, from)))
    .orderBy(asc(staffUnavailable.day), asc(staffUnavailable.startMinute));
  const shifts = await db
    .select()
    .from(staffScheduleShifts)
    .where(and(inArray(staffScheduleShifts.userId, ids), gte(staffScheduleShifts.day, from)))
    .orderBy(asc(staffScheduleShifts.day), asc(staffScheduleShifts.startMinute));
  return {
    manages,
    onSchedule,
    members,
    unavailable: unavailable.map((row) => ({ id: row.id, userId: row.userId, day: row.day, startMinute: row.startMinute, endMinute: row.endMinute, note: row.note })),
    shifts: shifts.map((row) => ({ id: row.id, userId: row.userId, day: row.day, startMinute: row.startMinute, endMinute: row.endMinute, note: row.note })),
  };
}

export type ScheduleResult = { ok: true; count: number; warnings: string[] } | { ok: false; message: string };

/** The days of a form: real dates, from today on, each once, in order. */
function cleanDays(raw: string[], today: IsoDate): { days: IsoDate[] } | { message: string } {
  const days = [...new Set(raw.map((day) => day.trim()).filter((day) => day !== ""))].sort();
  if (days.length === 0) return { message: "Tick at least one day on the calendar." };
  if (days.length > DAYS_AT_ONCE_MAX) return { message: `Choose at most ${DAYS_AT_ONCE_MAX} days at once.` };
  if (!days.every((day) => /^\d{4}-\d{2}-\d{2}$/.test(day) && isIsoDate(day))) return { message: "One of the days is not a date." };
  if (days[0] < today) return { message: "Days that have passed can't be changed. Untick them." };
  return { days };
}

function cleanNote(note: string): string {
  return note.replace(/\s+/g, " ").trim().slice(0, NOTE_MAX);
}

/** Hours of a day: whole minutes from start to end, start first. */
function cleanHours(start: number | null, end: number | null): { start: number; end: number } | null {
  if (start === null || end === null || !Number.isInteger(start) || !Number.isInteger(end)) return null;
  if (start < 0 || end > 1440 || start >= end) return null;
  return { start, end };
}

/** The staff member a form is about: the viewer themselves, or, for someone who manages the schedule, anyone on it. */
async function memberFor(db: DbLike, viewer: AuthUser, userId: string, manages: boolean): Promise<ScheduleMember | null> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return null;
  if (userId !== viewer.id && !manages) return null;
  return (await scheduleMembers(db)).find((member) => member.id === userId) ?? null;
}

const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start < b.end && b.start < a.end;
const hoursOf = (row: { startMinute: number | null; endMinute: number | null }) =>
  row.startMinute === null || row.endMinute === null ? { start: 0, end: 1440 } : { start: row.startMinute, end: row.endMinute };

/**
 * Mark days, or some hours of them, when a staff member can't work. Their own, or, for someone who manages the
 * schedule, anyone's. A day already marked for those hours is left as it is.
 */
export async function markUnavailable(
  db: Db,
  viewer: AuthUser,
  input: { userId: string; days: string[]; wholeDay: boolean; startMinute: number | null; endMinute: number | null; note: string },
  now: { today: IsoDate },
): Promise<ScheduleResult> {
  if (!worksInAdmin(viewer.role)) return { ok: false, message: "Only staff can use the schedule." };
  const manages = (await managesSchedule(db, viewer));
  const member = await memberFor(db, viewer, input.userId, manages);
  if (!member) return { ok: false, message: manages ? "Choose someone on the schedule." : "You can only change your own availability." };
  const days = cleanDays(input.days, now.today);
  if ("message" in days) return { ok: false, message: days.message };
  const hours = input.wholeDay ? null : cleanHours(input.startMinute, input.endMinute);
  if (!input.wholeDay && !hours) return { ok: false, message: "Enter the hours you can't work, the end after the start, or tick All day." };
  const span = hours ?? { start: 0, end: 1440 };

  return db.transaction(async (tx): Promise<ScheduleResult> => {
    const existing = await tx
      .select()
      .from(staffUnavailable)
      .where(and(eq(staffUnavailable.userId, member.id), inArray(staffUnavailable.day, days.days)));
    const shifts = await tx
      .select()
      .from(staffScheduleShifts)
      .where(and(eq(staffScheduleShifts.userId, member.id), inArray(staffScheduleShifts.day, days.days)));
    let added = 0;
    for (const day of days.days) {
      // Already covered: the whole day, or exactly these hours.
      if (existing.some((row) => row.day === day && (row.startMinute === null || (row.startMinute === span.start && row.endMinute === span.end)))) continue;
      await tx.insert(staffUnavailable).values({
        userId: member.id,
        day,
        startMinute: hours ? hours.start : null,
        endMinute: hours ? hours.end : null,
        note: cleanNote(input.note),
        createdBy: viewer.email,
      });
      added += 1;
    }
    // A shift already assigned at that time stays: the person who manages the schedule decides. Say so.
    const clash = shifts.filter((shift) => overlaps(hoursOf(shift), span)).map((shift) => shift.day);
    const warnings = clash.length > 0 ? [`${clash.length === 1 ? "A shift is" : "Shifts are"} already assigned then (${clash.join(", ")}). Tell whoever makes the schedule.`] : [];
    return { ok: true, count: added, warnings };
  });
}

/** Take a marked time away again: one's own, or anyone's for someone who manages the schedule. */
export async function removeUnavailable(db: Db, viewer: AuthUser, id: string): Promise<boolean> {
  if (!worksInAdmin(viewer.role) || !/^[0-9a-f-]{36}$/i.test(id)) return false;
  const manages = (await managesSchedule(db, viewer));
  const removed = await db
    .delete(staffUnavailable)
    .where(and(eq(staffUnavailable.id, id), manages ? undefined : eq(staffUnavailable.userId, viewer.id)))
    .returning({ id: staffUnavailable.id });
  return removed.length > 0;
}

/** What a shift clashes with: another shift of the same person, refused; a time they marked, allowed but said. */
async function shiftCheck(
  tx: DbLike,
  member: ScheduleMember,
  days: IsoDate[],
  hours: { start: number; end: number },
  except: string | null,
): Promise<{ clash: IsoDate[]; unavailable: IsoDate[] }> {
  const shifts = await tx
    .select()
    .from(staffScheduleShifts)
    .where(and(eq(staffScheduleShifts.userId, member.id), inArray(staffScheduleShifts.day, days), except ? ne(staffScheduleShifts.id, except) : undefined));
  const marked = await tx
    .select()
    .from(staffUnavailable)
    .where(and(eq(staffUnavailable.userId, member.id), inArray(staffUnavailable.day, days)));
  return {
    clash: [...new Set(shifts.filter((shift) => overlaps(hoursOf(shift), hours)).map((shift) => shift.day))],
    unavailable: [...new Set(marked.filter((row) => overlaps(hoursOf(row), hours)).map((row) => row.day))],
  };
}

const memberName = (member: ScheduleMember) => member.name || member.email;

/** "10:00 AM", "2:30 PM". */
function clock(minute: number): string {
  const hour = Math.floor(minute / 60) % 24;
  return `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute % 60).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

/** A shift's hours, and its note when it has one: "10:00 AM to 2:00 PM (Open the studio)". */
function shiftText(shift: { startMinute: number; endMinute: number; note: string }): string {
  return `${clock(shift.startMinute)} to ${clock(shift.endMinute)}${shift.note ? ` (${shift.note})` : ""}`;
}

/**
 * Tell a staff member of a change to their shift (the owners, 2026-12-15: "employees get an email when a shift is
 * assigned or changed"). Queued in the change's transaction, so it goes only if the change stands. The owners can
 * switch it off under Emails. A shift of a day already past says nothing.
 */
async function tellShift(
  tx: DbLike,
  to: { email: string; name: string },
  day: IsoDate,
  change: "assigned" | "changed" | "removed",
  shift: string,
  scheduleUrl: string,
): Promise<void> {
  await queueEmail(tx, staffShiftEmail({ to: to.email, name: to.name || to.email, day: longDateLabel(day), change, shift, scheduleUrl }));
}

function unavailableWarning(member: ScheduleMember, days: IsoDate[]): string[] {
  return days.length > 0 ? [`${memberName(member)} marked ${days.length === 1 ? "this time" : "these times"} as unavailable: ${days.join(", ")}.`] : [];
}

/** Assign a shift on one day or several, to anyone on the schedule. Only for those who manage it. */
export async function assignShifts(
  db: Db,
  viewer: AuthUser,
  input: { userId: string; days: string[]; startMinute: number | null; endMinute: number | null; note: string },
  now: { today: IsoDate; scheduleUrl: string },
): Promise<ScheduleResult> {
  if (!(await managesSchedule(db, viewer))) return { ok: false, message: "You can't assign shifts." };
  const member = await memberFor(db, viewer, input.userId, true);
  if (!member) return { ok: false, message: "Choose who works the shift." };
  const days = cleanDays(input.days, now.today);
  if ("message" in days) return { ok: false, message: days.message };
  const hours = cleanHours(input.startMinute, input.endMinute);
  if (!hours) return { ok: false, message: "Enter the shift's hours, the end after the start." };

  return db.transaction(async (tx): Promise<ScheduleResult> => {
    const { clash, unavailable } = await shiftCheck(tx, member, days.days, hours, null);
    if (clash.length > 0) return { ok: false, message: `${memberName(member)} already has a shift at that time on ${clash.join(", ")}. Change that shift, or untick the day.` };
    const note = cleanNote(input.note);
    await tx.insert(staffScheduleShifts).values(
      days.days.map((day) => ({ userId: member.id, day, startMinute: hours.start, endMinute: hours.end, note, createdBy: viewer.email })),
    );
    for (const day of days.days) await tellShift(tx, member, day, "assigned", shiftText({ startMinute: hours.start, endMinute: hours.end, note }), now.scheduleUrl);
    return { ok: true, count: days.days.length, warnings: unavailableWarning(member, unavailable) };
  });
}

/** Change a shift: who works it, the day, the hours or the note. */
export async function updateShift(
  db: Db,
  viewer: AuthUser,
  input: { id: string; userId: string; day: string; startMinute: number | null; endMinute: number | null; note: string },
  now: { today: IsoDate; at: Date; scheduleUrl: string },
): Promise<ScheduleResult> {
  if (!(await managesSchedule(db, viewer))) return { ok: false, message: "You can't change shifts." };
  if (!/^[0-9a-f-]{36}$/i.test(input.id)) return { ok: false, message: "That shift was not found." };
  const member = await memberFor(db, viewer, input.userId, true);
  if (!member) return { ok: false, message: "Choose who works the shift." };
  const days = cleanDays([input.day], now.today);
  if ("message" in days) return { ok: false, message: days.message };
  const hours = cleanHours(input.startMinute, input.endMinute);
  if (!hours) return { ok: false, message: "Enter the shift's hours, the end after the start." };

  return db.transaction(async (tx): Promise<ScheduleResult> => {
    const [shift] = await tx.select().from(staffScheduleShifts).where(eq(staffScheduleShifts.id, input.id)).for("update").limit(1);
    if (!shift) return { ok: false, message: "That shift was not found. Someone may have removed it." };
    const { clash, unavailable } = await shiftCheck(tx, member, days.days, hours, shift.id);
    if (clash.length > 0) return { ok: false, message: `${memberName(member)} already has a shift at that time that day.` };
    const after = { userId: member.id, day: days.days[0], startMinute: hours.start, endMinute: hours.end, note: cleanNote(input.note) };
    await tx
      .update(staffScheduleShifts)
      .set({ ...after, updatedAt: now.at })
      .where(eq(staffScheduleShifts.id, shift.id));
    if (shift.userId !== member.id) {
      // Given to someone else: the one who had it is told it was removed, the other that it is theirs.
      const [was] = await tx.select({ email: users.email, name: users.name }).from(users).where(eq(users.id, shift.userId)).limit(1);
      if (was && shift.day >= now.today) await tellShift(tx, was, shift.day, "removed", shiftText(shift), now.scheduleUrl);
      await tellShift(tx, member, after.day, "assigned", shiftText(after), now.scheduleUrl);
    } else if (shift.day !== after.day || shift.startMinute !== after.startMinute || shift.endMinute !== after.endMinute || shift.note !== after.note) {
      const moved = shift.day !== after.day ? ` on ${longDateLabel(after.day)}` : "";
      await tellShift(tx, member, shift.day, "changed", `Now ${shiftText(after)}${moved}. It was ${shiftText(shift)}.`, now.scheduleUrl);
    }
    return { ok: true, count: 1, warnings: unavailableWarning(member, unavailable) };
  });
}

/** Remove a shift. Only for those who manage the schedule. */
export async function removeShift(db: Db, viewer: AuthUser, id: string, now: { today: IsoDate; scheduleUrl: string }): Promise<boolean> {
  if (!(await managesSchedule(db, viewer)) || !/^[0-9a-f-]{36}$/i.test(id)) return false;
  return db.transaction(async (tx) => {
    const [removed] = await tx.delete(staffScheduleShifts).where(eq(staffScheduleShifts.id, id)).returning();
    if (!removed) return false;
    const [who] = await tx.select({ email: users.email, name: users.name }).from(users).where(eq(users.id, removed.userId)).limit(1);
    if (who && removed.day >= now.today) await tellShift(tx, who, removed.day, "removed", shiftText(removed), now.scheduleUrl);
    return true;
  });
}
