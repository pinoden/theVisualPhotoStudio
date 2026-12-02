import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bookingWelcomeParts, loadBookingWelcome, saveBookingWelcome } from "./settings";
import { createTestWorld, type TestWorld } from "./testing";

let world: TestWorld;
beforeAll(async () => {
  world = await createTestWorld();
});
afterAll(() => world.close());
beforeEach(() => world.reset());

/** The note at the top of the Book page (the owners' Website Fixes of 2026-12-01, item 10). */
describe("the note on the Book page", () => {
  it("is the owners' words until they change it, and none once emptied", async () => {
    const start = bookingWelcomeParts(await loadBookingWelcome(world.db))!;
    expect(start.heading).toBe("A new booking experience!");
    expect(start.paragraphs).toEqual([
      "We've been working behind the scenes to make your experience at The Visuals even better. Our new website makes it easier to book your sessions, manage appointments, track loyalty rewards, and much more!",
      "If you have any questions while exploring our new website, we're always happy to help.",
    ]);

    expect(await saveBookingWelcome(world.db, "Holiday hours\r\n\r\nWe close at 5 PM\non December 24.\n\n\nHappy holidays!")).toBe(true);
    expect(bookingWelcomeParts(await loadBookingWelcome(world.db))).toEqual({
      heading: "Holiday hours",
      paragraphs: ["We close at 5 PM on December 24.", "Happy holidays!"],
    });

    expect(await saveBookingWelcome(world.db, "x".repeat(1001))).toBe(false);
    expect(await saveBookingWelcome(world.db, "   ")).toBe(true);
    expect(await loadBookingWelcome(world.db)).toBe("");
    expect(bookingWelcomeParts("")).toBeNull();
  });
});
