import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bookings } from "@/db/schema";
import { setLabel } from "./appointments";
import type { AuthUser } from "./auth";
import { completeVisits } from "./tasks";
import { BASE_URL, createTestWorld, expectOk, hoursAfter, NEAR, NOW, type TestWorld } from "./testing";

/** The owners' Website Fixes of 2026-11-30, item 22: any status, at any time, past appointments included. */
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
  attendant = await world.addUser("ann@studio.test", "staff", "Ann");
});

const row = async (ref: string) => (await world.db.select().from(bookings).where(eq(bookings.ref, ref)))[0];

describe("a status set by an owner", () => {
  it("turns a past No Show into Reschedule Pending after an emergency, which the nightly task leaves as it is", async () => {
    const booked = expectOk(await world.book({ date: NEAR }));
    const after = hoursAfter((await row(booked.ref)).endAt, 3);
    expect(await setLabel(world.db, owner, booked.ref, "no_show", after)).toEqual({ ok: true, label: "no_show" });
    expect(await setLabel(world.db, owner, booked.ref, "reschedule_pending", hoursAfter(after, 48))).toEqual({ ok: true, label: "reschedule_pending" });
    expect(await row(booked.ref)).toMatchObject({ status: "confirmed", label: "reschedule_pending" });
    await completeVisits(world.db, hoursAfter(after, 50), BASE_URL);
    expect((await row(booked.ref)).status).toBe("confirmed");
    // Rescheduled, too, is not made Completed by the task: the visit did not happen at that time.
    expect(await setLabel(world.db, owner, booked.ref, "rescheduled", hoursAfter(after, 51))).toEqual({ ok: true, label: "rescheduled" });
    await completeVisits(world.db, hoursAfter(after, 52), BASE_URL);
    expect(await row(booked.ref)).toMatchObject({ status: "confirmed", label: "rescheduled" });
  });

  it("marks a visit Completed before it starts; an attendant still cannot", async () => {
    const booked = expectOk(await world.book({ date: NEAR }));
    expect(await setLabel(world.db, attendant, booked.ref, "completed", NOW)).toMatchObject({ ok: false });
    expect(await setLabel(world.db, owner, booked.ref, "completed", NOW)).toEqual({ ok: true, label: "completed" });
  });
});
