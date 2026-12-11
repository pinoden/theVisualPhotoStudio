import type { DbLike } from "@/db/client";
import { sessionsOf, type Service } from "@/lib/domain/services";
import { dayTypeFor, studioCombinationError } from "@/lib/catalog-view";
import { combinedStarts, type StudioDay } from "@/lib/domain/availability";
import { findPrice, unpriced } from "@/lib/domain/pricing";
import { isIsoDate, type IsoDate } from "@/lib/domain/time";
import { loadDaysAvailability, type DayAvailability } from "./availability";
import { type Catalog } from "./catalog";

/**
 * Which days of a month a booking of these studios and this length fits on (the owner's brief of 2026-11-22, item 3):
 * the days the booking page's month calendar lets a client choose. A day counts only when the booking can really be
 * made on it: inside the booking window and the notice, at a length the studios are priced for on that kind of day (a
 * session the studio offers, for photography), and with a start time at which every studio, and for photography the
 * photographer, is free for the whole length. That is the same rule the start times follow (`combinedStarts`), from the
 * same availability (`loadDaysAvailability`, which a single day is read through too), so a day offered here always offers a time.
 */

export interface MonthFitsInput {
  /** "2026-12". */
  month: string;
  studioIds: string[];
  durationMinutes: number;
  photography: boolean;
  /** Whose session, for a session (question 69). */
  service?: Service;
  /**
   * Booking by date (the owners' requests of 2026-12-08, question 185): no studio is chosen yet, and a day counts when
   * any studio priced for the length on that day, alone or in a bundle, has a start time free for the whole of it: the
   * studios the times of that flow list (`pricedStudioIds` in BookingFlow.tsx). `studioIds` is then ignored.
   */
  anyStudio?: boolean;
  /** The booking a reschedule code moves: left out, so the new time may overlap it (question 9 of 2026-12-11). */
  excludeBookingId?: string | null;
}

export type MonthFitsResult = { ok: true; month: string; days: Record<IsoDate, boolean> } | { ok: false; message: string };

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** Every date of a month, "2026-12-01" to "2026-12-31". */
export function datesOfMonth(month: string): IsoDate[] {
  const match = MONTH.exec(month);
  if (!match) return [];
  const [year, number] = [Number(match[1]), Number(match[2])];
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return Array.from({ length: last }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`).filter(isIsoDate);
}

export async function loadMonthFits(db: DbLike, catalog: Catalog, input: MonthFitsInput, now: Date): Promise<MonthFitsResult> {
  const dates = datesOfMonth(input.month);
  if (dates.length === 0) return { ok: false, message: "Choose a month." };
  if (input.anyStudio && !input.photography) return loadAnyStudioFits(db, catalog, dates, input, now);
  const ids = [...new Set(input.studioIds)];
  if (ids.length === 0 || !ids.every((id) => catalog.studios.some((studio) => studio.id === id))) return { ok: false, message: "Choose a studio." };
  if (studioCombinationError(catalog.studios, ids)) return { ok: false, message: studioCombinationError(catalog.studios, ids)! };
  if (!Number.isInteger(input.durationMinutes) || input.durationMinutes <= 0) return { ok: false, message: "Choose a length." };
  const service = input.service ?? "photography";
  if (input.photography && (ids.length !== 1 || !sessionsOf(catalog.photoPackages, service).some((pack) => pack.studioId === ids[0] && pack.durationMinutes === input.durationMinutes))) {
    return { ok: false, message: "Choose a session this studio offers." };
  }

  // The days the studios are priced for at this length. Their taken time is read together, not day by day; a day
  // outside the booking window comes back with its problem and reads nothing from the database.
  const priced = dates.filter((date) => input.photography || unpriced(ids, dayTypeFor(catalog, date), input.durationMinutes, catalog.rules, catalog.bundlePrices) === null);
  const loaded = await loadDaysAvailability(db, catalog, priced, now, { withPhotographer: input.photography ? service : false, excludeBookingId: input.excludeBookingId ?? undefined });
  const fits = (day: DayAvailability | undefined): boolean => {
    if (!day || day.problem) return false;
    const all: StudioDay[] = ids.flatMap((id) => day.days.find((studio) => studio.studioId === id) ?? []);
    if (all.length < ids.length) return false;
    if (input.photography) {
      if (!day.photographer) return false;
      all.push(day.photographer);
    }
    return (
      combinedStarts(all, {
        durationMinutes: input.durationMinutes,
        incrementMinutes: catalog.settings.slotIncrementMinutes,
        earliestStartMinute: day.earliestStartMinute,
      }).length > 0
    );
  };
  return { ok: true, month: input.month, days: Object.fromEntries(dates.map((date) => [date, fits(loaded.get(date))])) };
}

/** The days on which some studio can be booked for this length: booking by date (`anyStudio`). */
async function loadAnyStudioFits(db: DbLike, catalog: Catalog, dates: IsoDate[], input: MonthFitsInput, now: Date): Promise<MonthFitsResult> {
  if (!Number.isInteger(input.durationMinutes) || input.durationMinutes <= 0) return { ok: false, message: "Choose a length." };
  const minutes = input.durationMinutes;
  const inBundle = (studioId: string) => catalog.bundlePrices.some((price) => price.durationMinutes === minutes && price.studioIds.includes(studioId));
  const pricedOn = (date: IsoDate) => catalog.studios.filter((studio) => findPrice(studio.id, dayTypeFor(catalog, date), minutes, catalog.rules) !== null || inBundle(studio.id)).map((studio) => studio.id);
  const priced = dates.filter((date) => pricedOn(date).length > 0);
  const loaded = await loadDaysAvailability(db, catalog, priced, now, { withPhotographer: false, excludeBookingId: input.excludeBookingId ?? undefined });
  const fits = (date: IsoDate): boolean => {
    const day = loaded.get(date);
    if (!day || day.problem) return false;
    const options = { durationMinutes: minutes, incrementMinutes: catalog.settings.slotIncrementMinutes, earliestStartMinute: day.earliestStartMinute };
    return pricedOn(date).some((id) => {
      const studio = day.days.find((one) => one.studioId === id);
      return studio !== undefined && combinedStarts([studio], options).length > 0;
    });
  };
  return { ok: true, month: input.month, days: Object.fromEntries(dates.map((date) => [date, fits(date)])) };
}
