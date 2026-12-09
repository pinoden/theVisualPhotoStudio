import { readFileSync } from "node:fs";
import path from "node:path";
import { inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { settings, users } from "@/db/schema";
import { createTestWorld, type TestWorld } from "./testing";

/** Migration 0111: who manages the Staff Schedule, person by person (the owners' answers of 2026-12-08, 19). */
describe("the Staff Schedule managed by chosen people", () => {
  let world: TestWorld;
  beforeAll(async () => {
    world = await createTestWorld();
  });
  afterAll(() => world.close());
  beforeEach(() => world.reset());

  const statements = readFileSync(path.join(process.cwd(), "drizzle", "0111_manages_schedule.sql"), "utf8").split("--> statement-breakpoint");
  /** The database as it stood before: no column, the two switches as settings. */
  const migrateFrom = async (switches: Record<string, boolean>) => {
    await world.db.execute(sql.raw(`ALTER TABLE "users" DROP COLUMN "manages_schedule"`));
    for (const [key, value] of Object.entries(switches)) await world.db.insert(settings).values({ key, value });
    for (const statement of statements) await world.db.execute(sql.raw(statement));
  };
  const manages = async () =>
    Object.fromEntries((await world.db.select({ email: users.email, manages: users.managesSchedule }).from(users)).map((row) => [row.email, row.manages]));

  it("keeps it for everyone a switch let manage it, and drops the switches", async () => {
    await world.addUser("amy@studio.test", "manager", "Amy");
    await world.addUser("pat@studio.test", "photographer", "Pat");
    await world.addUser("cleo@example.com", "customer", "Cleo");
    await migrateFrom({ managerSchedulesStaff: true, photographerSchedulesStaff: false });
    const after = await manages();
    expect(after["amy@studio.test"]).toBe(true);
    expect(after["pat@studio.test"]).toBe(false);
    expect(after["cleo@example.com"]).toBe(false);
    expect(await world.db.select().from(settings).where(inArray(settings.key, ["managerSchedulesStaff", "photographerSchedulesStaff"]))).toEqual([]);
  });

  it("gives it to no one where the switches were never set", async () => {
    await world.addUser("amy@studio.test", "manager", "Amy");
    await world.addUser("pat@studio.test", "photographer", "Pat");
    await migrateFrom({});
    expect(Object.values(await manages()).every((value) => value === false)).toBe(true);
  });
});
