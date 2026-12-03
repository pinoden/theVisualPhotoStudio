import { createHmac } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { emailOutbox } from "@/db/schema";
import { deliverPendingEmails, queueEmail, type EmailTransport } from "./email";
import { emailsOfBooking, recordEmailEvent, verifyEmailEvent } from "./email-events";
import { createTestWorld, expectOk, FAR, NOW, type TestWorld } from "./testing";

/** The owners, 2026-12-03: "Show All Emails Sent" in the appointment's pop-up, with each email's delivery. */
let world: TestWorld;
beforeAll(async () => {
  world = await createTestWorld();
});
afterAll(() => world.close());
beforeEach(() => world.reset());

const SECRET = `whsec_${Buffer.from("a test secret of the webhook").toString("base64")}`;
const sign = (id: string, timestamp: string, body: string) =>
  `v1,${createHmac("sha256", Buffer.from(SECRET.slice(6), "base64")).update(`${id}.${timestamp}.${body}`).digest("base64")}`;

describe("an event from the email service", () => {
  const body = JSON.stringify({ type: "email.delivered", data: { email_id: "re_1" } });
  const seconds = String(Math.floor(NOW.getTime() / 1000));

  it("is taken only with the webhook's signature, made at most five minutes before or after", () => {
    const headers = { id: "msg_1", timestamp: seconds, signature: `v1,bm9wZQ== ${sign("msg_1", seconds, body)}` };
    expect(verifyEmailEvent(SECRET, headers, body, NOW)).toBe(true);
    expect(verifyEmailEvent(SECRET, headers, body.replace("re_1", "re_2"), NOW)).toBe(false);
    expect(verifyEmailEvent(SECRET, { ...headers, id: "msg_2" }, body, NOW)).toBe(false);
    expect(verifyEmailEvent(SECRET, { ...headers, signature: null }, body, NOW)).toBe(false);
    expect(verifyEmailEvent(SECRET, headers, body, new Date(NOW.getTime() + 6 * 60_000))).toBe(false);
    expect(verifyEmailEvent(`whsec_${Buffer.from("another").toString("base64")}`, headers, body, NOW)).toBe(false);
  });
});

describe("the emails of a booking", () => {
  it("are those that name it, each with what became of it: sent, delivered, opened, bounced, or waiting", async () => {
    const booked = expectOk(await world.book({ date: FAR }));
    await queueEmail(world.db, { to: "other@example.com", subject: "Code VS-AB12-CD34", body: "Not about a booking.", kind: "test" });
    let id = 0;
    const transport: EmailTransport = { name: "test", send: async () => ({ ok: true, id: `re_${++id}` }) };
    await deliverPendingEmails(world.db, transport, NOW);

    const sent = await emailsOfBooking(world.db, booked.ref);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent[0]).toMatchObject({ kind: "booking_confirmation", sentAt: NOW, deliveredAt: null, openedAt: null, failed: null, waiting: false });
    const [unrelated] = await world.db.select().from(emailOutbox).where(eq(emailOutbox.kind, "test"));
    expect(unrelated.bookingRef).toBeNull();

    const [row] = await world.db.select().from(emailOutbox).where(eq(emailOutbox.id, sent[0].id));
    const later = new Date(NOW.getTime() + 60_000);
    expect(await recordEmailEvent(world.db, { type: "email.delivered", data: { email_id: row.providerId } }, later)).toBe(true);
    expect(await recordEmailEvent(world.db, { type: "email.opened", created_at: later.toISOString(), data: { email_id: row.providerId } }, later)).toBe(true);
    // A second opening, an event of no interest, and one about an email not sent from here change nothing.
    expect(await recordEmailEvent(world.db, { type: "email.opened", data: { email_id: row.providerId } }, NOW)).toBe(false);
    expect(await recordEmailEvent(world.db, { type: "email.clicked", data: { email_id: row.providerId } }, NOW)).toBe(false);
    expect(await recordEmailEvent(world.db, { type: "email.bounced", data: { email_id: "re_unknown" } }, NOW)).toBe(false);
    expect((await emailsOfBooking(world.db, booked.ref))[0]).toMatchObject({ deliveredAt: later, openedAt: later });

    expect(await recordEmailEvent(world.db, { type: "email.bounced", data: { email_id: row.providerId } }, later)).toBe(true);
    expect((await emailsOfBooking(world.db, booked.ref))[0].failed).toBe("Bounced: the recipient's mail server refused it.");

    await queueEmail(world.db, { to: "jane@example.com", subject: `About ${booked.ref}`, body: "x", kind: "test_later" });
    expect((await emailsOfBooking(world.db, booked.ref)).at(-1)).toMatchObject({ kind: "test_later", waiting: true, sentAt: null });
  });
});
