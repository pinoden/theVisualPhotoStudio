import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SWITCHABLE_EMAILS } from "@/lib/email-templates";
import { loginCodeEmail, ownerRefundOwedNotice, queueEmail, refundNotYetEmail } from "./email";
import { loadEmailsOff, saveEmailSwitch } from "./settings";
import { createTestWorld, type TestWorld } from "./testing";

/** The owners' Website Fixes of 2026-11-30, item 17: "allow the owner to enable or disable nonessential automated emails". */
let world: TestWorld;
beforeAll(async () => {
  world = await createTestWorld();
});
afterAll(() => world.close());
beforeEach(() => world.reset());

describe("an email switched off", () => {
  it("is not written at all, until it is switched on again", async () => {
    const notice = () => ownerRefundOwedNotice({ to: "owner@studio.test", ref: "VS-ABC234", customer: "Jane", cents: 700, change: "C", appointmentUrl: "U" });
    await saveEmailSwitch(world.db, "owner_refund_owed", false);
    expect(await loadEmailsOff(world.db)).toEqual(["owner_refund_owed"]);
    expect(await queueEmail(world.db, notice())).toBe("");
    expect(await world.emails("owner_refund_owed")).toEqual([]);
    // The others still go.
    expect(await queueEmail(world.db, refundNotYetEmail({ to: "a@example.com", name: "Jane", ref: "VS-ABC234", cents: 100, feeCents: 0 }))).not.toBe("");
    await saveEmailSwitch(world.db, "owner_refund_owed", true);
    expect(await loadEmailsOff(world.db)).toEqual([]);
    expect(await queueEmail(world.db, notice())).not.toBe("");
    expect(await world.emails("owner_refund_owed")).toHaveLength(1);
  });

  it("is never one a client needs: a booking's confirmation, a sign-in code, a cancellation, a code", () => {
    for (const key of ["booking_confirmation", "booking_reminder", "review_request", "booking_cancelled", "reschedule_code", "login_code", "payment_link", "loyalty_code", "waitlist_opening", "contact_message"] as const) {
      expect(SWITCHABLE_EMAILS.has(key), key).toBe(false);
    }
  });

  it("is let through when it cannot be switched off, even if its key was stored", async () => {
    await saveEmailSwitch(world.db, "login_code", false);
    expect(await queueEmail(world.db, loginCodeEmail("a@example.com", "123456", 10))).not.toBe("");
  });
});
