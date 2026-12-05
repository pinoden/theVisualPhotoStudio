import { describe, expect, it } from "vitest";
import { can, isAdminLevel, MANAGER_SWITCH_KEYS, roleTitle, switchFor, worksInAdmin, type Ability, type AbilitySettings } from "./abilities";

const ALL: Ability[] = [
  "setLabels",
  "seeAllDays",
  "seeContact",
  "seePrices",
  "moveBookings",
  "createBookings",
  "recordPayments",
  "setPhotographerTimes",
  "setCreatorTimes",
  "seeCustomers",
  "correctLoyalty",
  "refund",
  "blockTime",
  "editDesign",
  "editPages",
  "publishWebsite",
];
/** Every switch of both levels. */
const STAFF_SWITCH_KEYS = MANAGER_SWITCH_KEYS.flatMap((key) => [key, switchFor("photographer", key)]);
const every = (value: boolean) => Object.fromEntries(STAFF_SWITCH_KEYS.map((key) => [key, value])) as AbilitySettings;
const allowed = (role: string, settings: AbilitySettings) => ALL.filter((ability) => can({ role }, ability, settings));
const RUNS_THE_CALENDAR: Ability[] = ["setLabels", "seeAllDays", "seeContact", "moveBookings", "createBookings"];

/** The owner's levels (2026-12-01, question 141): owners, Photographers, Studio Attendants (stored as `manager`), customers. */
describe("what each level of the admin may do", () => {
  it("lets an owner do everything, whatever the switches say", () => {
    expect(allowed("owner", every(false))).toEqual(ALL);
  });

  it("lets a customer, or anyone unknown, do nothing, whatever the switches say", () => {
    expect(allowed("customer", every(true))).toEqual([]);
    expect(allowed("", every(true))).toEqual([]);
    expect(allowed("admin", every(true))).toEqual([]);
  });

  it("gives a studio attendant what running the calendar needs, with every switch off, and never anyone's schedule", () => {
    expect(allowed("manager", every(false))).toEqual(RUNS_THE_CALENDAR);
    expect(allowed("manager", every(true))).toEqual(ALL.filter((ability) => ability !== "setPhotographerTimes" && ability !== "setCreatorTimes"));
  });

  it("gives a photographer everything an attendant has, and the photographer's schedule; content creation stays the owners'", () => {
    expect(allowed("photographer", every(false))).toEqual([...RUNS_THE_CALENDAR, "setPhotographerTimes"]);
    expect(allowed("photographer", every(true))).toEqual(ALL.filter((ability) => ability !== "setCreatorTimes"));
  });

  it("gives the rest switch by switch, each level by switches of its own", () => {
    for (const role of ["manager", "photographer"] as const) {
      const only = (key: (typeof MANAGER_SWITCH_KEYS)[number]) => allowed(role, { ...every(false), [switchFor(role, key)]: true }).filter((ability) => !allowed(role, every(false)).includes(ability));
      expect(only("managerSeesPrices")).toEqual(["seePrices"]);
      expect(only("managerRecordsPayments")).toEqual(["recordPayments"]);
      expect(only("managerRefunds")).toEqual(["refund"]);
      expect(only("managerSeesCustomers")).toEqual(["seeCustomers"]);
      expect(only("managerCorrectsLoyalty")).toEqual(["correctLoyalty"]);
      expect(only("managerBlocksTime")).toEqual(["blockTime"]);
      expect(only("managerEditsDesign")).toEqual(["editDesign"]);
      expect(only("managerEditsPages")).toEqual(["editPages"]);
      expect(only("managerPublishesWebsite")).toEqual(["publishWebsite"]);
    }
  });

  it("keeps the two sets apart: an attendant's switch opens nothing for a photographer, nor theirs for an attendant (question 153)", () => {
    for (const key of MANAGER_SWITCH_KEYS) {
      expect(allowed("photographer", { ...every(false), [key]: true })).toEqual(allowed("photographer", every(false)));
      expect(allowed("manager", { ...every(false), [switchFor("photographer", key)]: true })).toEqual(allowed("manager", every(false)));
    }
    expect(switchFor("photographer", "managerSeesPrices")).toBe("photographerSeesPrices");
    expect(switchFor("manager", "managerSeesPrices")).toBe("managerSeesPrices");
  });

  it("treats the retired attendant of assigned days (`staff`) as a studio attendant", () => {
    expect(allowed("staff", every(false))).toEqual(allowed("manager", every(false)));
    expect(allowed("staff", every(true))).toEqual(allowed("manager", every(true)));
    expect(worksInAdmin("staff")).toBe(true);
  });

  it("names the levels as the owner does", () => {
    expect(roleTitle("owner")).toBe("Owner");
    expect(roleTitle("photographer")).toBe("Photographer");
    expect(roleTitle("manager")).toBe("Studio Attendant");
    expect(roleTitle("staff")).toBe("Studio Attendant");
    expect(roleTitle("customer")).toBe("Customer");
    expect(isAdminLevel("manager")).toBe(true);
    expect(isAdminLevel("photographer")).toBe(true);
    expect(isAdminLevel("staff")).toBe(false);
    expect(isAdminLevel("owner")).toBe(false);
    expect(worksInAdmin("customer")).toBe(false);
  });
});
