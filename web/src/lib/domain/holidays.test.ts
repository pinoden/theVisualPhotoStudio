import { describe, expect, it } from "vitest";
import { HOLIDAYS, holidayDays, MAIN_HOLIDAYS } from "./holidays";

const on = (id: string, year: number) => HOLIDAYS.find((holiday) => holiday.id === id)!.on(year);

describe("the holidays (the owner, 2026-11-29: \"offer main by default\")", () => {
  it("fall on their days", () => {
    expect([2026, 2027].map((year) => on("thanksgiving", year))).toEqual(["2026-11-26", "2027-11-25"]);
    expect(on("black-friday", 2026)).toBe("2026-11-27");
    expect(on("memorial-day", 2026)).toBe("2026-05-25");
    expect(on("labor-day", 2026)).toBe("2026-09-07");
    expect(on("mlk-day", 2026)).toBe("2026-01-19");
    expect(on("presidents-day", 2027)).toBe("2027-02-15");
    expect(on("mothers-day", 2026)).toBe("2026-05-10");
    expect(on("fathers-day", 2026)).toBe("2026-06-21");
    expect(on("columbus-day", 2026)).toBe("2026-10-12");
    expect([2026, 2027, 2028].map((year) => on("easter", year))).toEqual(["2026-04-05", "2027-03-28", "2028-04-16"]);
    expect(on("independence-day", 2027)).toBe("2027-07-04");
  });

  it("are the main three as the site starts, and those ticked and the owners' own", () => {
    expect(MAIN_HOLIDAYS.every((id) => HOLIDAYS.some((holiday) => holiday.id === id))).toBe(true);
    const days = holidayDays(MAIN_HOLIDAYS, [{ day: "2027-03-14", name: "Studio birthday" }, { day: "2031-01-02", name: "Too far" }], 2026, 2027);
    expect(Object.keys(days)).toHaveLength(7);
    expect(days["2026-05-25"]).toBeUndefined(); // Memorial Day: listed, not ticked
    expect(days["2026-11-26"]).toBe("Thanksgiving Day");
    expect(days["2027-12-25"]).toBe("Christmas Day");
    expect(days["2027-03-14"]).toBe("Studio birthday");
    expect(days["2026-11-27"]).toBeUndefined();
    expect(holidayDays([], [], 2026, 2027)).toEqual({});
  });
});
