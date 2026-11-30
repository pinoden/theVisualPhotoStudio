import { describe, expect, it } from "vitest";
import { agendaLabel, closedSpans, isWeekPart, monthLabel, monthWeeks, rangeOf, shiftDate, shortDayLabel, weekDays, weekLabel, weekPartDays, weekStart } from "./calendar";

describe("the calendar's weeks", () => {
  it("run from Monday to Sunday for the admin (the owner, 2026-11-28)", () => {
    expect(weekStart("2026-11-18")).toBe("2026-11-16"); // a Wednesday
    expect(weekStart("2026-11-16")).toBe("2026-11-16"); // a Monday is its own start
    expect(weekStart("2026-11-22")).toBe("2026-11-16"); // a Sunday ends the week
    expect(weekDays("2026-11-18")).toEqual([
      "2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22",
    ]);
  });

  it("cross a month and a year without losing a day", () => {
    expect(weekDays("2026-12-31")).toEqual([
      "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03",
    ]);
  });

  it("show every day, Monday to Thursday, or Friday to Sunday", () => {
    expect(weekPartDays("2026-11-22", "mon-thu")).toEqual(["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19"]);
    expect(weekPartDays("2026-11-16", "fri-sun")).toEqual(["2026-11-20", "2026-11-21", "2026-11-22"]);
    expect(weekPartDays("2026-11-18", "all")).toHaveLength(7);
    expect(weekLabel("2026-11-18", "fri-sun")).toBe("Nov 20 – 22, 2026");
    expect(weekLabel("2026-11-30", "mon-thu")).toBe("Nov 30 – Dec 3, 2026");
    expect([isWeekPart("mon-thu"), isWeekPart("weekend"), isWeekPart(undefined)]).toEqual([true, false, false]);
  });
});

describe("the month view", () => {
  it("shows whole weeks that cover the month", () => {
    const weeks = monthWeeks("2026-11-18");
    expect(weeks).toHaveLength(6);
    expect(weeks[0][0]).toBe("2026-10-26"); // November 2026 begins on a Sunday, the last day of a week
    expect(weeks[5][6]).toBe("2026-12-06");
    expect(weeks.flat().filter((day) => day.startsWith("2026-11"))).toHaveLength(30);
  });

  it("needs six weeks for some months and four for others", () => {
    expect(monthWeeks("2026-08-10")).toHaveLength(6); // begins on a Saturday
    expect(monthWeeks("2027-02-10")).toHaveLength(4); // 28 days from a Monday
    expect(monthWeeks("2026-08-10")[0][0]).toBe("2026-07-27");
  });
});

describe("what a view shows and where the arrows lead", () => {
  it("covers a day, a week, or the weeks of a month; the end is the day after the last", () => {
    expect(rangeOf("day", "2026-11-18")).toEqual({ from: "2026-11-18", to: "2026-11-19" });
    expect(rangeOf("week", "2026-11-18")).toEqual({ from: "2026-11-16", to: "2026-11-23" });
    expect(rangeOf("month", "2026-11-18")).toEqual({ from: "2026-10-26", to: "2026-12-07" });
  });

  it("moves by a day, a week or a month", () => {
    expect(shiftDate("day", "2026-11-30", 1)).toBe("2026-12-01");
    expect(shiftDate("week", "2026-11-18", -1)).toBe("2026-11-11");
    expect(shiftDate("month", "2026-11-18", 1)).toBe("2026-12-01");
    expect(shiftDate("month", "2026-01-31", 1)).toBe("2026-02-01"); // never skips the short month
    expect(shiftDate("month", "2026-01-15", -1)).toBe("2025-12-01");
  });

  it("lists two weeks from the day chosen in the agenda, and moves by two weeks", () => {
    expect(rangeOf("agenda", "2026-11-23")).toEqual({ from: "2026-11-23", to: "2026-12-07" });
    expect(shiftDate("agenda", "2026-11-23", 1)).toBe("2026-12-07");
    expect(shiftDate("agenda", "2026-11-23", -1)).toBe("2026-11-09");
    expect(agendaLabel("2026-11-23")).toBe("Nov 23 – Dec 6, 2026");
    expect(weekLabel("2026-11-18")).toBe("Nov 16 – 22, 2026");
  });

  it("names what is on screen", () => {
    expect(monthLabel("2026-11-18")).toBe("November 2026");
    expect(shortDayLabel("2026-11-18")).toBe("Wed 18");
    expect(shortDayLabel("2026-11-15")).toBe("Sun 15");
    expect(weekLabel("2026-11-18")).toBe("Nov 16 – 22, 2026");
    expect(weekLabel("2026-12-01")).toBe("Nov 30 – Dec 6, 2026");
  });
});

describe("the calendar's closed hours", () => {
  const h = (open: number, close: number) => ({ openMinute: open * 60, closeMinute: close * 60 });
  const spans = (list: ReturnType<typeof closedSpans>) => list.map(({ from, to }) => [from / 60, to / 60]);

  it("are before opening and after closing", () => {
    expect(spans(closedSpans([h(9, 19)], 7 * 60, 21 * 60))).toEqual([[7, 9], [19, 21]]);
  });

  it("are where no studio of the week's column is open: the union of their hours", () => {
    expect(spans(closedSpans([h(12, 20), h(9, 17)], 7 * 60, 21 * 60))).toEqual([[7, 9], [20, 21]]);
  });

  it("include a gap between two studios' hours", () => {
    expect(spans(closedSpans([h(9, 12), h(14, 19)], 7 * 60, 21 * 60))).toEqual([[7, 9], [12, 14], [19, 21]]);
  });

  it("are the whole grid on a day no studio opens", () => {
    expect(spans(closedSpans([], 8 * 60, 20 * 60))).toEqual([[8, 20]]);
  });

  it("stop at the grid's edges, and are none when the hours fill it", () => {
    expect(spans(closedSpans([h(6, 22)], 7 * 60, 21 * 60))).toEqual([]);
    expect(spans(closedSpans([h(6, 12)], 7 * 60, 21 * 60))).toEqual([[12, 21]]);
  });
});
