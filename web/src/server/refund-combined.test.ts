import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { addons, bookings, promoCodes } from "@/db/schema";
import { cancelBooking } from "./manage";
import { issuePromo } from "./promos";
import { saveSale } from "./sales";
import { saveSetting } from "./settings";
import { createTestWorld, daysAfter, expectOk, FAR, NEAR, NOW, type TestWorld } from "./testing";

/**
 * A booking with everything that changes its money at once (the test audit of 2026-11-30, "Missing" 7): each is
 * tested alone elsewhere. Dayglow for an hour on a weekday is $78; a 20% sale that takes codes on top makes it $62
 * (sales are in whole dollars); a 10% code takes $6.20 off the studio time, not the pet fee ($40); 6.5% tax on the
 * $55.80 left of the studio time is $3.63, none on the pet fee (the owners, 2026-12-08). The client pays $99.43.
 */
let world: TestWorld;
let petFeeId: string;
beforeAll(async () => {
  world = await createTestWorld();
});
afterAll(() => world.close());
beforeEach(async () => {
  await world.reset();
  petFeeId = (await world.db.select().from(addons).where(eq(addons.slug, "pet-fee")))[0].id;
  await saveSetting(world.db, "salesTaxBasisPoints", 650);
  expectOk(
    await saveSale(world.db, null, { name: "Winter sale", percent: "20", studioIds: [], bookFrom: "2026-11-14", bookUntil: "2026-11-30", visitFrom: "", visitUntil: "", withCodes: true }),
  );
});

const JANE = "jane@example.com";
const byToken = (token: string) => ({ kind: "token", token }) as const;

async function bookAll(date: string) {
  const code = (await issuePromo(world.db, { kind: "percent", value: 10, source: "manual", email: JANE, expiresAt: daysAfter(NOW, 90) }))!.code;
  const booked = expectOk(await world.book({ studioIds: [world.ids.dayglow], durationMinutes: 60, date, addons: [{ addonId: petFeeId, quantity: 1 }], promoCode: code }));
  const [row] = await world.db.select().from(bookings).where(eq(bookings.ref, booked.ref));
  expect(row).toMatchObject({ studiosSubtotalCents: 6200, saleCents: 1600, promoDiscountCents: 620, addonsCents: 4000, taxCents: 363, totalCents: 9943 });
  const codeRow = async () => (await world.db.select().from(promoCodes).where(eq(promoCodes.code, code)))[0];
  return { booked, codeRow };
}

describe("cancelling a booking with a sale, a pet fee, a discount code and tax together", () => {
  it("in time: the card gets back all but the pet fee, less 5%; the pet fee comes back as credit, and the code is given back", async () => {
    const { booked, codeRow } = await bookAll(FAR);
    const result = expectOk(await cancelBooking(world.db, booked.ref, byToken(booked.manageToken), world.manageDeps()));
    // $99.43 less the $40 pet fee is $59.43, with all the tax; its 5% fee is $2.97.
    expect(result).toMatchObject({ refundCents: 5646, feeCents: 297, creditCents: 4000, refund: "none" });
    // Suggested to an owner, who sends it (question 178).
    expect(expectOk(await world.makeSuggestedRefund(booked.ref)).refund).toBe("sent");
    expect(world.refundCalls.map((call) => call.amountCents)).toEqual([5646]);
    // Every cent is accounted for: to the card, as credit, and the fee kept.
    expect(5646 + 4000 + 297).toBe(9943);
    expect((await codeRow()).usedCount).toBe(0);
    const credit = (await world.db.select().from(promoCodes).where(eq(promoCodes.source, "pet_fee")))[0];
    expect(credit).toMatchObject({ kind: "amount", value: 4000, email: JANE });
  });

  it("too late for a refund: everything paid, the pet fee included, becomes one credit code, and the discount code is used up", async () => {
    const { booked, codeRow } = await bookAll(NEAR);
    const result = expectOk(await cancelBooking(world.db, booked.ref, byToken(booked.manageToken), world.manageDeps()));
    expect(result).toMatchObject({ refundCents: 0, feeCents: 0, refund: "none" });
    expect(result.message).toContain("What you paid, $99.43, is given to you as a credit code");
    expect(world.refundCalls).toEqual([]);
    expect((await codeRow()).usedCount).toBe(1);
    const credits = await world.db.select().from(promoCodes).where(eq(promoCodes.kind, "amount"));
    expect(credits).toEqual([expect.objectContaining({ value: 9943, email: JANE })]);
  });
});
