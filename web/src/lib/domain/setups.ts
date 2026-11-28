/**
 * The studio's seasonal decor setups (question 101 in ProjectLibrary.md; the old website's "Styled Setups"): an
 * installation in one studio for some days, included with the studio's rental. Whether a setup is current, upcoming
 * or past follows from its days and the studio's today alone, so nothing is switched by hand.
 */
import { parseIsoDate, type IsoDate } from "./time";

export interface Setup {
  id: string;
  slug: string;
  name: string;
  studioId: string;
  /** The first and the last day it is in the studio, both included. */
  startsOn: IsoDate;
  endsOn: IsoDate;
  description: string;
  /** Its parts, a line each. */
  highlights: string[];
  /** It stays in place and cannot be moved during a booking. */
  fixed: boolean;
  /** Its pictures, from the media library, in order. */
  photos: string[];
}

export type SetupState = "current" | "upcoming" | "past";

export function setupState(setup: Pick<Setup, "startsOn" | "endsOn">, today: IsoDate): SetupState {
  if (setup.endsOn < today) return "past";
  return setup.startsOn > today ? "upcoming" : "current";
}

/** The setups in a studio on a day: what a client booking that studio that day finds there. */
export function setupsOn<T extends Pick<Setup, "studioId" | "startsOn" | "endsOn">>(setups: readonly T[], studioIds: readonly string[], day: IsoDate): T[] {
  return setups.filter((setup) => studioIds.includes(setup.studioId) && setup.startsOn <= day && day <= setup.endsOn);
}

/**
 * The setups by state, each in the order a visitor wants: the current and the upcoming soonest first, the past most
 * recent first.
 */
export function setupsByState<T extends Pick<Setup, "startsOn" | "endsOn" | "name">>(setups: readonly T[], today: IsoDate): Record<SetupState, T[]> {
  const by = (state: SetupState) => setups.filter((setup) => setupState(setup, today) === state);
  const soonest = (a: T, b: T) => a.startsOn.localeCompare(b.startsOn) || a.name.localeCompare(b.name);
  return {
    current: by("current").sort(soonest),
    upcoming: by("upcoming").sort(soonest),
    past: by("past").sort((a, b) => b.endsOn.localeCompare(a.endsOn) || a.name.localeCompare(b.name)),
  };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "June 20 – September 29, 2026", "October 5, 2026 – January 2, 2027", "February 14, 2026" for one day. */
export function setupDaysText(setup: Pick<Setup, "startsOn" | "endsOn">): string {
  const a = parseIsoDate(setup.startsOn);
  const b = parseIsoDate(setup.endsOn);
  if (!a || !b) return `${setup.startsOn} – ${setup.endsOn}`;
  const day = (d: { month: number; day: number }) => `${MONTHS[d.month - 1]} ${d.day}`;
  if (setup.startsOn === setup.endsOn) return `${day(b)}, ${b.year}`;
  return a.year === b.year ? `${day(a)} – ${day(b)}, ${b.year}` : `${day(a)}, ${a.year} – ${day(b)}, ${b.year}`;
}

/** What the booking screen tells a client who books a studio on a day with a setup in it. */
export function setupNote(setup: Pick<Setup, "name" | "fixed" | "startsOn" | "endsOn">, studioName: string): string {
  return `${setup.name} is in ${studioName} that day (${setupDaysText(setup)})${setup.fixed ? ": it stays in place and cannot be moved during your booking." : "."}`;
}

/** What a setup can hold. */
export const SETUP_LIMITS = { name: 80, description: 1000, highlight: 300, highlights: 8, photos: 12 } as const;
