import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { specialDates } from "@/db/schema";
import { dayTypeFor, selectionQuote } from "@/lib/catalog-view";
import { bookableDurations, PricingError, type Quote } from "@/lib/domain/pricing";
import type { IsoDate } from "@/lib/domain/time";
import { quoteSelection } from "./bookings";
import { forScreen, loadCatalog, type ScreenCatalog } from "./catalog";
import { saveSale } from "./sales";
import { saveSetting } from "./settings";
import { createTestWorld, expectOk, FAR, h, NEAR, NOW, type TestWorld } from "./testing";

/**
 * The price the booking screen shows is the price the server charges (the test audit of 2026-11-30, "Missing" 4).
 * Both build it in `selectionQuote`; this holds the screen's catalog (`forScreen`) to carrying everything it needs, and
 * the server's quote to being what a booking is charged.
 */
const TODAY = "2026-11-14";
const SATURDAY = "2026-12-12";

let world: TestWorld;
let screen: ScreenCatalog;

beforeAll(async () => {
  world = await createTestWorld();
  await saveSetting(world.db, "salesTaxBasisPoints", 650);
  // NEAR is a Wednesday the owners price as a weekend.
  await world.db.insert(specialDates).values({ day: NEAR, dayType: "weekend", note: "Holiday" });
  // A sale of one studio, for weekends only: it lowers some choices and not others.
  expectOk(
    await saveSale(world.db, null, {
      name: "Weekend sale",
      percent: "25",
      studioIds: [world.ids.paris],
      bookFrom: TODAY,
      bookUntil: "2026-11-15",
      visitFrom: "",
      visitUntil: "",
      days: "weekends",
    }),
  );
  screen = forScreen(await loadCatalog(world.db));
});
afterAll(() => world.close());

describe("the price on the booking screen", () => {
  it("is the server's, for every studio and bundle, length, kind of day, sale and add-on", async () => {
    const guest = screen.addons.find((addon) => addon.slug === "extra-guest")!;
    const pet = screen.addons.find((addon) => addon.slug === "pet-fee")!;
    const { blanche, dayglow, paris } = world.ids;
    const choices = [[blanche], [dayglow], [paris], [paris, dayglow], [blanche, paris], [blanche, dayglow, paris]];
    const addonSets = [[], [{ addonId: pet.id, quantity: 1 }], [{ addonId: guest.id, quantity: 2 }]];
    let compared = 0;
    let priced = 0;
    for (const studioIds of choices) {
      for (const date of [NEAR, FAR, SATURDAY] as IsoDate[]) {
        for (const durationMinutes of bookableDurations(studioIds, dayTypeFor(screen, date), screen.rules, screen.bundlePrices)) {
          for (const addons of addonSets) {
            const server = await quoteSelection(world.db, { studioIds, date, durationMinutes, addons }, NOW);
            // A choice with no price (a pet with studios that take none, more guests than they hold) has none on either side.
            let shown: Quote | "refused";
            try {
              shown = selectionQuote(screen, { studioIds, date, durationMinutes, addons, promo: null, membership: null, session: null, bookedOn: TODAY }).price;
            } catch (error) {
              if (!(error instanceof PricingError)) throw error;
              shown = "refused";
            }
            expect(server.ok ? server.quote : "refused", JSON.stringify({ studioIds, date, durationMinutes, addons })).toEqual(shown);
            if (shown !== "refused") priced++;
            compared++;
          }
        }
      }
    }
    expect(priced).toBeGreaterThan(100);
    expect(compared).toBeGreaterThan(priced);
  });

  it("is what the booking is charged", async () => {
    const { paris, dayglow } = world.ids;
    const choice = { studioIds: [paris, dayglow], date: SATURDAY as IsoDate, durationMinutes: 120, addons: [] };
    const shown = selectionQuote(screen, { ...choice, promo: null, membership: null, session: null, bookedOn: TODAY }).price;
    expect(shown.taxCents).toBeGreaterThan(0);
    const made = expectOk(await world.book({ ...choice, startMinute: h(10) }));
    expect(made.totalCents).toBe(shown.totalCents);
  });
});
