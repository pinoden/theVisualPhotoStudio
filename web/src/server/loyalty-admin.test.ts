import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { bookings, promoCodes, settings } from "@/db/schema";
import { createManualCode, voidCode } from "./admin";
import type { AuthUser } from "./auth";
import { FREE_HOUR_MINUTES } from "./loyalty";
import { filterClients, filterRewards, loadLoyaltyPage, type LoyaltyFilters } from "./loyalty-admin";
import { adjustStamps, enrollClient } from "./rewards";
import { loadSettings, saveSetting } from "./settings";
import { completeVisits } from "./tasks";
import { BASE_URL, createTestWorld, expectOk, NOW, type TestWorld } from "./testing";

/** The admin's Loyalty page (question 160): every client's stamps and every free hour, by client or by code. */
let world: TestWorld;
let owner: AuthUser;
let attendant: AuthUser;

beforeAll(async () => {
  world = await createTestWorld();
});
afterAll(() => world.close());
beforeEach(async () => {
  await world.reset();
  owner = await world.addUser("owner@studio.test", "owner", "Olivia");
  attendant = await world.addUser("amy@studio.test", "manager", "Amy");
});

const JANE = "jane@example.com";
const BOB = "bob@example.com";
const DAYS = ["2026-11-18", "2026-11-19", "2026-11-20", "2026-11-23", "2026-11-24"];
const evening = (date: string) => new Date(`${date}T23:00:00-05:00`);
const NONE: LoyaltyFilters = { q: "", status: "", from: "", to: "" };

async function visitOn(days: string[], customer?: { name: string; email: string; phone: string }) {
  for (const date of days) {
    expectOk(await world.book({ date, ...(customer ? { customer, startMinute: 14 * 60 } : {}) }));
    await completeVisits(world.db, evening(date), BASE_URL);
  }
}

describe("the Loyalty page", () => {
  it("counts the clients in the program and their rewards, and lists each client with their stamps and codes", async () => {
    await visitOn(DAYS); // Jane: five days, one free hour
    await visitOn(DAYS.slice(0, 2), { name: "Bob Brown", email: BOB, phone: "407-555-0101" });
    const handed = await createManualCode(world.db, { kind: "free_hour", value: FREE_HOUR_MINUTES, email: "zoe@example.com", validDays: 30, maxUses: 1, note: "" }, NOW);
    if (!handed.ok) throw new Error(handed.message);
    const [made] = await world.db.select().from(promoCodes).where(eq(promoCodes.code, handed.code));
    await voidCode(world.db, made.id, NOW);

    const page = await loadLoyaltyPage(world.db, owner, evening(DAYS[4]));
    expect(page?.overview).toEqual({ enrolled: 3, old: 0, issued: 2, redeemed: 0, unused: 1, expired: 0, cancelled: 1 });
    expect(page?.clients.map((client) => [client.email, client.standing.stamps, client.rewards.length])).toEqual([
      [JANE, 5, 1],
      [BOB, 2, 0],
      ["zoe@example.com", 0, 1],
    ]);
    expect(page?.clients[1].name).toBe("Bob Brown");
    expect(page?.rewards.map((reward) => reward.email).sort()).toEqual([JANE, "zoe@example.com"]);
  });

  it("counts a client's stamps added by hand, and leaves out one whose stamps were all taken away", async () => {
    expectOk(await adjustStamps(world.db, owner, { email: BOB, stamps: 3, reason: "Visits before the site" }, { now: NOW, baseUrl: BASE_URL }));
    expect((await loadLoyaltyPage(world.db, owner, NOW))?.clients.map((client) => [client.email, client.standing.stamps])).toEqual([[BOB, 3]]);
    expectOk(await adjustStamps(world.db, owner, { email: BOB, stamps: -3, reason: "Given by mistake" }, { now: NOW, baseUrl: BASE_URL }));
    expect((await loadLoyaltyPage(world.db, owner, NOW))?.clients).toEqual([]);
  });

  it("is for those who may see the customers", async () => {
    expect(await loadLoyaltyPage(world.db, attendant, NOW)).not.toBeNull();
    await world.db.insert(settings).values({ key: "managerSeesCustomers", value: false });
    expect(await loadLoyaltyPage(world.db, attendant, NOW)).toBeNull();
  });

  it("finds clients and codes by name, email or code, and filters by status and the day a code was issued", async () => {
    await visitOn(DAYS);
    await visitOn(DAYS.slice(0, 1), { name: "Bob Brown", email: BOB, phone: "407-555-0101" });
    const page = (await loadLoyaltyPage(world.db, owner, evening(DAYS[4])))!;
    const code = page.rewards[0].code;

    expect(filterClients(page.clients, { ...NONE, q: "bob" }).map((client) => client.email)).toEqual([BOB]);
    expect(filterClients(page.clients, { ...NONE, q: code.toLowerCase() }).map((client) => client.email)).toEqual([JANE]);
    expect(filterClients(page.clients, { ...NONE, status: "available" }).map((client) => client.email)).toEqual([JANE]);
    expect(filterRewards(page.rewards, { ...NONE, q: "jane" })).toHaveLength(1);
    expect(filterRewards(page.rewards, { ...NONE, status: "redeemed" })).toHaveLength(0);
    expect(filterRewards(page.rewards, { ...NONE, from: DAYS[4], to: DAYS[4] })).toHaveLength(1);
    expect(filterRewards(page.rewards, { ...NONE, to: DAYS[3] })).toHaveLength(0);
  });

  it("leaves a client from before the website out until the studio enrolls them, and counts from then", async () => {
    await visitOn(DAYS.slice(0, 2));
    await world.db.update(bookings).set({ importedFrom: sql`'acuity:' || ${bookings.id}` }).where(eq(bookings.customerEmail, JANE));
    expect((await loadLoyaltyPage(world.db, owner, evening(DAYS[1])))?.clients).toEqual([]);
    const deps = { now: evening(DAYS[1]), baseUrl: BASE_URL };
    expect(await adjustStamps(world.db, owner, { email: JANE, stamps: 1, reason: "From before" }, deps)).toMatchObject({ ok: false });

    expectOk(await enrollClient(world.db, owner, { email: JANE, program: "old" }, deps));
    const page = await loadLoyaltyPage(world.db, owner, deps.now);
    expect(page?.overview).toMatchObject({ enrolled: 1, old: 1 });
    expect(page?.clients[0].standing).toMatchObject({ program: "old", stamps: 0, needed: 5 });

    // Four stamps from the old program, added by hand: the fifth visit on the new site earns the hour.
    expect(expectOk(await adjustStamps(world.db, owner, { email: JANE, stamps: 4, reason: "Old program" }, deps)).sent).toBe(0);
    expect(expectOk(await adjustStamps(world.db, owner, { email: JANE, stamps: 1, reason: "Fifth visit" }, deps)).sent).toBe(1);
  });

  it("saves the old program's cutoff date, empty included", async () => {
    expect(await saveSetting(world.db, "loyaltyOldProgramBefore", "")).toBe(true);
    expect(await saveSetting(world.db, "loyaltyOldProgramBefore", "2027-01-31")).toBe(true);
    expect((await loadSettings(world.db)).loyaltyOldProgramBefore).toBe("2027-01-31");
    expect(await saveSetting(world.db, "loyaltyOldProgramBefore", "soon")).toBe(false);
  });

  it("changes a client's program only for those who may correct loyalty", async () => {
    const result = await enrollClient(world.db, attendant, { email: BOB, program: "new" }, { now: NOW, baseUrl: BASE_URL });
    expect(result).toEqual({ ok: false, message: "You cannot change stamps." });
    expect(await enrollClient(world.db, owner, { email: BOB, program: "gold" }, { now: NOW, baseUrl: BASE_URL })).toMatchObject({ ok: false });
  });
});
