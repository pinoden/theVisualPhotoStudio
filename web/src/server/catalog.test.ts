import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { forScreen, loadCatalog } from "./catalog";
import { DEFAULT_SETTINGS } from "./settings";
import { createTestWorld, type TestWorld } from "./testing";

/**
 * The booking screen runs in the visitor's browser, so what it is handed anyone can read. The tester's pass of
 * 2026-12-05 found the whole of the studio's settings in every booking page: who may do what in the admin, how long
 * records are kept, the emails' switches. Nothing personal, and nothing the screen needs.
 */
describe("the catalog as the booking screen is handed it", () => {
  let world: TestWorld;
  beforeAll(async () => {
    world = await createTestWorld();
  });
  afterAll(() => world.close());

  it("carries the settings the screen reads and no others", async () => {
    const catalog = await loadCatalog(world.db);
    const screen = forScreen(catalog);
    expect(Object.keys(screen.settings).sort()).toEqual([
      "contentNoticeBusinessDays",
      "maxAdvanceDays",
      "minLeadHours",
      "multiStudioPercent",
      "photoMinLeadHours",
      "photoRefundWindowHours",
      "refundFeePercent",
      "salesTaxBasisPoints",
      "shownLengthsMinutes",
      "slotIncrementMinutes",
      "taxAddons",
      "taxExtraGuests",
      "taxPetFees",
      "taxSessions",
      "taxStudioTime",
      "threeStudioGuestLimit",
      "twoStudioGuestLimit",
    ]);
    // Each as the owners set it; the catalog itself keeps them all, for the server's own use.
    for (const [key, value] of Object.entries(screen.settings)) expect(value).toEqual(catalog.settings[key as keyof typeof catalog.settings]);
    expect(Object.keys(catalog.settings).length).toBe(Object.keys(DEFAULT_SETTINGS).length);
    expect(JSON.stringify(screen)).not.toMatch(/staffSets|retentionYears|reminderHours/);
    // What can be booked is as it was.
    expect({ ...screen, settings: null }).toEqual({ ...catalog, settings: null });
  });
});
