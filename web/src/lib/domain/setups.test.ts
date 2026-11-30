import { describe, expect, it } from "vitest";
import { setupDaysText, setupNote, setupsByState, setupsOn, setupState } from "./setups";

const summer = { name: "Summer 2026", studioId: "paris", startsOn: "2026-06-20", endsOn: "2026-09-29", fixed: true };
const christmas = { name: "Christmas 2026", studioId: "paris", startsOn: "2026-10-05", endsOn: "2027-01-02", fixed: true };
const valentines = { name: "Valentine's Day 2026", studioId: "dayglow", startsOn: "2026-02-01", endsOn: "2026-02-14", fixed: false };
const christmasDayglow = { name: "Christmas 2026", studioId: "dayglow", startsOn: "2026-10-01", endsOn: "2027-01-02", fixed: true };

describe("seasonal setups (question 101)", () => {
  it("are current, upcoming or past by their days alone, both days included", () => {
    expect(setupState(christmas, "2026-10-04")).toBe("upcoming");
    expect(setupState(christmas, "2026-10-05")).toBe("current");
    expect(setupState(christmas, "2027-01-02")).toBe("current");
    expect(setupState(christmas, "2027-01-03")).toBe("past");
  });

  it("are sorted for visitors: the soonest first, the past the most recent first", () => {
    const by = setupsByState([valentines, christmas, summer, christmasDayglow], "2026-08-01");
    expect(by.current.map((setup) => setup.name)).toEqual(["Summer 2026"]);
    expect(by.upcoming.map((setup) => setup.studioId)).toEqual(["dayglow", "paris"]);
    expect(by.past.map((setup) => setup.name)).toEqual(["Valentine's Day 2026"]);
  });

  it("are found in the studios and on the day a client books", () => {
    expect(setupsOn([summer, christmas, christmasDayglow], ["paris"], "2026-12-24")).toEqual([christmas]);
    expect(setupsOn([summer, christmas, christmasDayglow], ["paris", "dayglow"], "2026-10-02")).toEqual([christmasDayglow]);
    expect(setupsOn([summer, christmas], ["blanche"], "2026-12-24")).toEqual([]);
  });

  it("say their days as the old website did, and what the booking screen tells a client", () => {
    expect(setupDaysText(summer)).toBe("June 20 - September 29, 2026");
    expect(setupDaysText(christmas)).toBe("October 5, 2026 - January 2, 2027");
    expect(setupDaysText({ startsOn: "2026-02-14", endsOn: "2026-02-14" })).toBe("February 14, 2026");
    expect(setupNote(christmas, "Studio Paris")).toBe(
      "Christmas 2026 is in Studio Paris that day (October 5, 2026 - January 2, 2027): it stays in place and cannot be moved during your booking.",
    );
    expect(setupNote(valentines, "Studio Dayglow")).toBe("Valentine's Day 2026 is in Studio Dayglow that day (February 1 - February 14, 2026).");
  });
});
