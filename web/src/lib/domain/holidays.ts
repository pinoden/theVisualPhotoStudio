/**
 * The studio's holidays (the owner, 2026-11-29: "we need to add holidays calendar, "weekends and holidays" and let the
 * owner decide what's the holiday (offer main by default)"). The United States' holidays the owners tick under Admin →
 * Prices, the main ones ticked as the site starts (`MAIN_HOLIDAYS`), and dates of their own. A sale can be for
 * weekends and holidays (sale.ts). A holiday is the day itself, not the weekday a holiday on a weekend is observed on.
 */
import { addDays, type IsoDate } from "./time";

export interface Holiday {
  id: string;
  name: string;
  /** Its day in a year. */
  on: (year: number) => IsoDate;
}

/** A day of the owners' own: "Studio anniversary" on a date. */
export interface OwnHoliday {
  day: IsoDate;
  name: string;
}

const iso = (year: number, month: number, day: number) => `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` as IsoDate;
/** The weekday of a date: 0 Sunday to 6 Saturday. */
const weekdayOf = (year: number, month: number, day: number) => new Date(Date.UTC(year, month - 1, day)).getUTCDay();
/** The `nth` such weekday of a month (1, the first; -1, the last). */
function nthWeekday(year: number, month: number, weekday: number, nth: number): IsoDate {
  if (nth > 0) return iso(year, month, 1 + ((weekday - weekdayOf(year, month, 1) + 7) % 7) + (nth - 1) * 7);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return iso(year, month, last - ((weekdayOf(year, month, last) - weekday + 7) % 7));
}
/** Easter Sunday (the Gregorian computus, Meeus/Jones/Butcher). */
function easter(year: number): IsoDate {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  return iso(year, month, ((h + l - 7 * m + 114) % 31) + 1);
}

/** The holidays the owners can tick, in the order of the year. */
export const HOLIDAYS: readonly Holiday[] = [
  { id: "new-years-day", name: "New Year's Day", on: (y) => iso(y, 1, 1) },
  { id: "mlk-day", name: "Martin Luther King Jr. Day", on: (y) => nthWeekday(y, 1, 1, 3) },
  { id: "valentines-day", name: "Valentine's Day", on: (y) => iso(y, 2, 14) },
  { id: "presidents-day", name: "Presidents' Day", on: (y) => nthWeekday(y, 2, 1, 3) },
  { id: "easter", name: "Easter Sunday", on: easter },
  { id: "mothers-day", name: "Mother's Day", on: (y) => nthWeekday(y, 5, 0, 2) },
  { id: "memorial-day", name: "Memorial Day", on: (y) => nthWeekday(y, 5, 1, -1) },
  { id: "fathers-day", name: "Father's Day", on: (y) => nthWeekday(y, 6, 0, 3) },
  { id: "juneteenth", name: "Juneteenth", on: (y) => iso(y, 6, 19) },
  { id: "independence-day", name: "Independence Day", on: (y) => iso(y, 7, 4) },
  { id: "labor-day", name: "Labor Day", on: (y) => nthWeekday(y, 9, 1, 1) },
  { id: "columbus-day", name: "Columbus Day", on: (y) => nthWeekday(y, 10, 1, 2) },
  { id: "halloween", name: "Halloween", on: (y) => iso(y, 10, 31) },
  { id: "veterans-day", name: "Veterans Day", on: (y) => iso(y, 11, 11) },
  { id: "thanksgiving", name: "Thanksgiving Day", on: (y) => nthWeekday(y, 11, 4, 4) },
  { id: "black-friday", name: "Black Friday", on: (y) => addDays(nthWeekday(y, 11, 4, 4), 1) },
  { id: "christmas-eve", name: "Christmas Eve", on: (y) => iso(y, 12, 24) },
  { id: "christmas-day", name: "Christmas Day", on: (y) => iso(y, 12, 25) },
  { id: "new-years-eve", name: "New Year's Eve", on: (y) => iso(y, 12, 31) },
];

/**
 * The main holidays, ticked as the site starts: New Year's Day, Thanksgiving and Christmas Day (the owner, 2026-12-10,
 * question 172: "For now let's set only Christmas, January first and Thanksgiving as major, the rest will be adjustable
 * by owner"). The others stay in the list, unticked, for the owners to tick.
 */
export const MAIN_HOLIDAYS: readonly string[] = ["new-years-day", "thanksgiving", "christmas-day"];

/** The holidays' days from `fromYear` to `toYear`, each with its name: the ticked ones and the owners' own. */
export function holidayDays(ticked: readonly string[], own: readonly OwnHoliday[], fromYear: number, toYear: number): Record<IsoDate, string> {
  const days: Record<IsoDate, string> = {};
  for (let year = fromYear; year <= toYear; year++) {
    for (const holiday of HOLIDAYS) if (ticked.includes(holiday.id)) days[holiday.on(year)] = holiday.name;
  }
  for (const day of own) if (Number(day.day.slice(0, 4)) >= fromYear && Number(day.day.slice(0, 4)) <= toYear) days[day.day] = day.name;
  return days;
}
