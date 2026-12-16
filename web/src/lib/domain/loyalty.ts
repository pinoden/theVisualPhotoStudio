/**
 * The loyalty rule: a client who visits on five separate days gets one free
 * hour. Pure functions, so the rule is the same wherever it is asked.
 *
 * A visit that counts gives one stamp. The owner's rule (2026-11-15):
 *  - A day counts once, however many bookings or studios it had.
 *  - A visit made as a bundle of studios counts like any other.
 *  - A visit on which a free hour was used does not count towards the next one.
 *  - A photography session with the in-house photographer does not count
 *    (the owner, 2026-11-15): the reward is for renting the studios.
 *  - The count starts again after each free hour, so every fifth stamp earns one.
 *
 * An administrator can add or take away stamps by hand (a visit from before
 * the site counted them, a correction). Those changes are a number on top of
 * the days: they never touch the visits themselves.
 */
import type { IsoDate } from "./time";

/** One completed visit, as far as loyalty is concerned. */
export interface LoyaltyVisit {
  bookingId: string;
  /** The studio-local date of the visit. */
  day: IsoDate;
  /** When it started (milliseconds), for a stable order within a day. */
  startAt: number;
  /** A free hour was used on this booking. */
  usedFreeHour: boolean;
  /** A photography session, not a studio rental. */
  photography: boolean;
}

export interface LoyaltyStanding {
  /** The days that count, oldest first, each with the booking that stands for it. One stamp each. */
  days: { day: IsoDate; bookingId: string }[];
  /** Stamps an administrator added (positive) or took away (negative), in total. */
  adjustment: number;
  /** Every stamp: one for each day that counts, plus or minus the administrator's changes. Never below 0. */
  stamps: number;
  /** Free hours earned so far: one for every `visitsPerReward` stamps. */
  earned: number;
  /** Stamps the first free hour takes, when it is not the same as the ones after it (the old program's). */
  firstAt: number;
  /** Stamps counted towards the next free hour. */
  towardsNext: number;
  /** Stamps still needed for the next free hour. */
  needed: number;
  /**
   * For each free hour earned, in order, the booking whose day completed it.
   * Null when no single visit did: an administrator's stamps completed it.
   */
  milestones: (string | null)[];
}

/**
 * With `firstAt`, the first free hour takes that many stamps and each one after it `visitsPerReward`: a client of the
 * old 5-visit program gets its reward at the fifth visit and then goes on in the new one (the owners, 2026-12-08).
 */
export function loyaltyStanding(visits: LoyaltyVisit[], visitsPerReward: number, adjustment = 0, firstAt = visitsPerReward): LoyaltyStanding {
  const extra = Number.isInteger(adjustment) ? adjustment : 0;
  if (!Number.isInteger(visitsPerReward) || visitsPerReward < 1 || !Number.isInteger(firstAt) || firstAt < 1) {
    return { days: [], adjustment: extra, stamps: 0, earned: 0, firstAt: 0, towardsNext: 0, needed: 0, milestones: [] };
  }
  const ordered = visits
    .filter((visit) => !visit.usedFreeHour && !visit.photography)
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.startAt - b.startAt || (a.bookingId < b.bookingId ? -1 : 1)));

  const days: LoyaltyStanding["days"] = [];
  for (const visit of ordered) {
    if (days.at(-1)?.day !== visit.day) days.push({ day: visit.day, bookingId: visit.bookingId });
  }

  const stamps = Math.max(0, days.length + extra);
  const earned = stamps >= firstAt ? 1 + Math.floor((stamps - firstAt) / visitsPerReward) : 0;
  const goal = earned === 0 ? firstAt : visitsPerReward;
  const towardsNext = earned === 0 ? stamps : (stamps - firstAt) % visitsPerReward;
  const milestones = Array.from({ length: earned }, (_, index) => {
    // An administrator's stamps count as if they had come first, so each free hour still belongs to one day.
    const dayNumber = firstAt + index * visitsPerReward - extra;
    return dayNumber >= 1 && dayNumber <= days.length ? days[dayNumber - 1].bookingId : null;
  });
  return { days, adjustment: extra, stamps, earned, firstAt, towardsNext, needed: goal - towardsNext, milestones };
}

export type LoyaltyProgram = "new" | "old";

/**
 * Who collects stamps, and in which program (the owners' answers 1 and 3 of 2026-12-08). Only enrolled clients do.
 * A client with no appointment from before this website is enrolled by the site; one with such an appointment is
 * enrolled by the studio, and counts from that day. The studio's choice of program stands; otherwise a client with a
 * stamp from before the cutoff date finishes the old program. Null: not enrolled.
 */
export function loyaltyMembership(input: {
  /** What the studio set for this address, if anything. */
  chosen: { program: LoyaltyProgram; since: Date } | null;
  /** Whether they had an appointment before this website (one brought in from Acuity). */
  before: boolean;
  /** The day of their first stamp, and the owners' cutoff date of the old program (null: not chosen). */
  firstStampDay: IsoDate | null;
  cutoff: IsoDate | null;
}): { program: LoyaltyProgram; countFrom: Date | null } | null {
  const { chosen, before, firstStampDay, cutoff } = input;
  if (chosen) return { program: chosen.program, countFrom: before ? chosen.since : null };
  if (before) return null;
  return { program: cutoff && firstStampDay && firstStampDay < cutoff ? "old" : "new", countFrom: null };
}

/** "two more stamps", "one more stamp": the words under the row of circles. */
export function stampsNeededInWords(needed: number): string {
  const words = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
  const count = needed >= 0 && needed < words.length ? words[needed] : String(needed);
  return `${count} more ${needed === 1 ? "stamp" : "stamps"}`;
}
