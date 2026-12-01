import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { promoCodes } from "@/db/schema";
import { PROMO_MISFIT_TEXT, promoFitsLength, promoFitsStudios } from "@/lib/domain/pricing";
import { createManualCode, listCodes } from "./admin";
import { codeUsage } from "./code-usage";
import { createTestWorld, expectOk, FAR, h, NEAR, NOW, type TestWorld } from "./testing";

/**
 * The owners' Website Fixes of 2026-11-30, item 21: a code's expiry (after some days, on a date, never), the studios,
 * bundles and lengths it is for, and its history of use.
 */
let world: TestWorld;
beforeAll(async () => {
  world = await createTestWorld();
});
afterAll(() => world.close());
beforeEach(() => world.reset());

const base = { kind: "percent" as const, value: 10, email: null, validDays: 30, maxUses: 5, note: "" };

describe("what a code is for", () => {
  it("fits exactly the studios or bundles ticked, and the lengths ticked; nothing ticked fits any", () => {
    expect(promoFitsStudios({ forStudios: null }, ["a"])).toBe(true);
    expect(promoFitsStudios({ forStudios: [["a"], ["b", "c"]] }, ["a"])).toBe(true);
    expect(promoFitsStudios({ forStudios: [["a"], ["b", "c"]] }, ["c", "b"])).toBe(true);
    expect(promoFitsStudios({ forStudios: [["a"], ["b", "c"]] }, ["b"])).toBe(false);
    expect(promoFitsStudios({ forStudios: [["a"]] }, ["a", "b"])).toBe(false);
    expect(promoFitsLength({ forLengths: [60, 120] }, 120)).toBe(true);
    expect(promoFitsLength({ forLengths: [60, 120] }, 90)).toBe(false);
    expect(promoFitsLength({ forLengths: null }, 90)).toBe(true);
  });

  it("is refused for another studio or another length, with the reason, and kept for the client", async () => {
    const made = expectOk(await createManualCode(world.db, { ...base, forStudios: [[world.ids.blanche]], forLengths: [120] }, NOW));
    expect(await world.book({ promoCode: made.code, studioIds: [world.ids.paris] })).toMatchObject({ ok: false, code: "invalid_code", message: PROMO_MISFIT_TEXT.studios });
    expect(await world.book({ promoCode: made.code, durationMinutes: 60 })).toMatchObject({ ok: false, code: "invalid_code", message: PROMO_MISFIT_TEXT.length });
    // Blanche for two hours: 10% off $176.
    expect(expectOk(await world.book({ promoCode: made.code })).totalCents).toBe(15840);
    const [listed] = await listCodes(world.db);
    expect(listed).toMatchObject({ forStudios: [[world.ids.blanche]], forLengths: [120] });
  });

  it("is for a bundle as a bundle: not for one of its studios alone", async () => {
    const made = expectOk(await createManualCode(world.db, { ...base, forStudios: [[world.ids.paris, world.ids.dayglow]] }, NOW));
    expect(await world.book({ promoCode: made.code, studioIds: [world.ids.paris] })).toMatchObject({ ok: false, code: "invalid_code" });
    expect((await world.book({ promoCode: made.code, studioIds: [world.ids.dayglow, world.ids.paris] })).ok).toBe(true);
  });
});

describe("when a code expires", () => {
  it("after some days, at the end of a date of the studio's, or never", async () => {
    const inDays = expectOk(await createManualCode(world.db, { ...base, validDays: 10 }, NOW));
    const onDate = expectOk(await createManualCode(world.db, { ...base, expiresOn: "2026-12-31" }, NOW));
    const never = expectOk(await createManualCode(world.db, { ...base, neverExpires: true }, NOW));
    const expiry = async (code: string) => (await world.db.select().from(promoCodes).where(eq(promoCodes.code, code)))[0].expiresAt;
    expect(await expiry(inDays.code)).toEqual(new Date(NOW.getTime() + 10 * 86_400_000));
    expect(await expiry(onDate.code)).toEqual(new Date("2027-01-01T05:00:00Z")); // midnight after Dec 31, Eastern
    expect(await expiry(never.code)).toBeNull();
    expect(await createManualCode(world.db, { ...base, expiresOn: "2026-11-01" }, NOW)).toMatchObject({ ok: false });
  });
});

describe("a code's history", () => {
  it("lists each booking made with it, its client, when, what it took off and its status, and what is left", async () => {
    const made = expectOk(await createManualCode(world.db, { ...base, maxUses: 3 }, NOW));
    const first = expectOk(await world.book({ promoCode: made.code, date: NEAR }));
    const second = expectOk(await world.book({ promoCode: made.code, date: FAR, startMinute: h(14), customer: { name: "Eve Example", email: "eve@example.com", phone: "5550100100" } }));
    const [listed] = await listCodes(world.db);
    const usage = (await codeUsage(world.db, listed.id))!;
    expect(usage).toMatchObject({ code: made.code, usedCount: 2, maxUses: 3 });
    expect(usage.uses.map((use) => [use.ref, use.customerName, use.studios, use.type, use.appliedCents, use.label])).toEqual([
      [first.ref, "Jane Smith", ["Studio Blanche"], "rental", 1760, "confirmed"],
      [second.ref, "Eve Example", ["Studio Blanche"], "rental", 1760, "confirmed"],
    ]);
    expect(await codeUsage(world.db, "not-an-id")).toBeNull();
  });
});
