import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { bookingAddons, bookingEvents, bookings, payments, promoCodes, refunds, studioHolds } from "@/db/schema";
import { createManualCode, saveAddon } from "./admin";
import type { AuthUser } from "./auth";
import { loadCatalog } from "./catalog";
import { formatCents } from "@/lib/domain/pricing";
import { getAppointment, moveBooking } from "./appointments";
import { editBooking } from "./edit-booking";
import { cancelBooking } from "./manage";
import { BASE_URL, createTestWorld, expectOk, FAR, h, NEAR, NOW, OWNER_EMAIL, type TestWorld } from "./testing";

/**
 * A booking's studios, length, guests and add-ons changed by an owner (the owner's admin brief of 2026-11-22, item 5;
 * the owner's answer of 2026-11-23: "Editing price is for owner only"; question 75 in ProjectLibrary.md).
 */
let world: TestWorld;
let owner: AuthUser;
let manager: AuthUser;

beforeAll(async () => {
  world = await createTestWorld();
});
afterAll(() => world.close());
beforeEach(async () => {
  await world.reset();
  owner = await world.addUser("owner@studio.test", "owner", "Olivia");
  manager = await world.addUser("manager@studio.test", "manager", "Mona");
});

const bob = { name: "Bob Brown", email: "bob@example.com", phone: "407-555-0101" };
const rowOf = async (ref: string) => (await world.db.select().from(bookings).where(eq(bookings.ref, ref)))[0];
const heldBy = async (id: string) => (await world.db.select({ studioId: studioHolds.studioId, priceCents: studioHolds.priceCents }).from(studioHolds).where(eq(studioHolds.bookingId, id))).map((hold) => hold.studioId).sort();
const addonId = async (slug: string) => (await loadCatalog(world.db)).addons.find((addon) => addon.name === slug)!.id;

describe("an owner changes a booking", () => {
  it("to two studios and an add-on: priced again, its holds and add-ons changed, the client told what is still to pay", async () => {
    const booked = expectOk(await world.book({ date: FAR, studioIds: [world.ids.paris], durationMinutes: 60 }));
    const before = await rowOf(booked.ref);
    const pet = await addonId("Pet fee"); // Dayglow's

    const changed = await editBooking(world.db, owner, booked.ref, { studioIds: [world.ids.paris, world.ids.dayglow], durationMinutes: 120, addons: [{ addonId: pet, quantity: 1 }] }, NOW);
    expect(changed).toMatchObject({ ok: true, wasCents: before.totalCents, creditLeftCents: 0 });
    const after = await rowOf(booked.ref);
    if (!changed.ok) throw new Error("not changed");
    expect(changed.nowCents).toBe(after.totalCents);
    expect(changed.owedCents).toBe(after.totalCents - before.totalCents); // paid by card before: the rest is owed
    expect(after).toMatchObject({ durationMinutes: 120, endAt: new Date(before.startAt.getTime() + 120 * 60_000), addonsCents: 4000 });
    expect(after).toMatchObject({ studiosSubtotalCents: 23000, multiStudioDiscountCents: 0 }); // the bundle's own price for two hours
    expect(await heldBy(before.id)).toEqual([world.ids.dayglow, world.ids.paris].sort());
    expect(await world.db.select({ name: bookingAddons.name, quantity: bookingAddons.quantity, unitCents: bookingAddons.unitCents }).from(bookingAddons).where(eq(bookingAddons.bookingId, before.id))).toEqual([{ name: "Pet fee", quantity: 1, unitCents: 4000 }]);

    const [event] = await world.db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, before.id)).orderBy(bookingEvents.at);
    const events = await world.db.select({ note: bookingEvents.note, actor: bookingEvents.actor }).from(bookingEvents).where(eq(bookingEvents.bookingId, before.id));
    expect(event).toBeDefined();
    expect(events.at(-1)).toMatchObject({ actor: "owner@studio.test", note: expect.stringMatching(/^Changed from Studio Paris, 1 hour to Studio Dayglow \+ Studio Paris, 2 hours, Pet fee: \$[\d.,]+ instead of \$[\d.,]+$/) });
    const mail = (await world.emails("booking_changed")).at(-1)!;
    expect(mail.toEmail).toBe("jane@example.com");
    expect(mail.subject).toBe(`Your booking ${booked.ref} has been updated`);
    expect(mail.body).toContain("Add-ons and extra guests: Pet fee");
    expect(mail.body).toContain("Before: Studio Paris, 1 hour");
    expect(mail.body).toMatch(/Its total is now \$[\d.,]+ instead of \$[\d.,]+\.\nStill to pay: \$[\d.,]+, at the studio or with a payment link we email you\./);

    // And back to less than was paid: the difference is the client's, to refund.
    const shorter = await editBooking(world.db, owner, booked.ref, { studioIds: [world.ids.paris], durationMinutes: 60, addons: [] }, NOW);
    expect(shorter).toMatchObject({ ok: true, owedCents: 0, creditLeftCents: 0 }); // what was paid, again
    // A booking of two hours made one: paid for two, the difference is the client's, to refund.
    const longer = expectOk(await world.book({ date: FAR, studioIds: [world.ids.blanche], startMinute: h(14), durationMinutes: 120, customer: bob }));
    const paid = (await rowOf(longer.ref)).totalCents;
    expect(await world.emails("owner_refund_owed")).toHaveLength(0);
    const halved = await editBooking(world.db, owner, longer.ref, { studioIds: [world.ids.blanche], durationMinutes: 60, addons: [] }, NOW, { ownerEmail: OWNER_EMAIL, baseUrl: BASE_URL });
    if (!halved.ok) throw new Error(halved.message);
    expect(halved.creditLeftCents).toBe(paid - halved.nowCents);
    expect(halved.creditLeftCents).toBeGreaterThan(0);
    expect((await world.emails("booking_changed")).at(-1)!.body).toContain("more than that: we will refund it to you.");
    // The owners are told of the refund that promises (the owners' decision of 2026-11-27).
    const [notice] = await world.emails("owner_refund_owed");
    expect(notice).toMatchObject({ toEmail: OWNER_EMAIL, subject: `ACTION NEEDED: ${formatCents(halved.creditLeftCents)} to refund for ${longer.ref}` });
    expect(notice.body).toContain(`owner@studio.test changed booking ${longer.ref} from Studio Blanche, 2 hours to Studio Blanche, 1 hour.`);
    expect(notice.body).toContain(`${BASE_URL}/admin/appointments/${longer.ref}`);
  });

  it("can still change a booking that carries the fee for a move, which is no charge of its visit", async () => {
    const booked = expectOk(await world.book({ date: FAR, studioIds: [world.ids.blanche], durationMinutes: 60 }));
    // The client's free move, then one more made for them: $20.
    expectOk(await moveBooking(world.db, owner, booked.ref, { date: FAR, startMinute: h(12), countsAsClientMove: true }, NOW));
    expect(await moveBooking(world.db, owner, booked.ref, { date: FAR, startMinute: h(14), countsAsClientMove: true }, NOW)).toMatchObject({ ok: true, feeCents: 2000 });
    const before = (await rowOf(booked.ref)).totalCents;
    const longer = await editBooking(world.db, owner, booked.ref, { studioIds: [world.ids.blanche], durationMinutes: 120, addons: [] }, NOW);
    if (!longer.ok) throw new Error(longer.message);
    // What it owes is the longer booking's difference and the fee together.
    expect(longer.owedCents).toBe(longer.nowCents - before + 2000);
    expect((await getAppointment(world.db, owner, booked.ref, NOW))!.payments).toMatchObject({ chargesCents: 2000, dueCents: longer.owedCents });
  });

  it("gives back on its code the credit the new price no longer needs", async () => {
    const credit = expectOk(await createManualCode(world.db, { kind: "amount", value: 30000, email: "jane@example.com", validDays: 30, maxUses: 1, note: "" }, NOW));
    const booked = expectOk(await world.book({ date: FAR, studioIds: [world.ids.paris], durationMinutes: 120, promoCode: credit.code, paymentToken: undefined }));
    const before = await rowOf(booked.ref);
    expect(before.totalCents).toBe(0);
    const [left] = await world.db.select({ value: promoCodes.value }).from(promoCodes).where(eq(promoCodes.code, credit.code));
    const changed = await editBooking(world.db, owner, booked.ref, { studioIds: [world.ids.paris], durationMinutes: 60, addons: [] }, NOW);
    if (!changed.ok) throw new Error(changed.message);
    expect(changed.codeBack).toEqual({ code: credit.code, cents: before.creditAppliedCents - (await rowOf(booked.ref)).creditAppliedCents });
    const [now] = await world.db.select({ value: promoCodes.value }).from(promoCodes).where(eq(promoCodes.code, credit.code));
    expect(now.value).toBe(left.value + changed.codeBack!.cents);
    expect((await rowOf(booked.ref)).totalCents).toBe(0); // the credit still pays all of it
  });

  it("refuses anyone but an owner, a time not free, a session, a mix the studios refuse, and no change", async () => {
    const booked = expectOk(await world.book({ date: FAR, studioIds: [world.ids.paris], startMinute: h(10), durationMinutes: 60 }));
    expectOk(await world.book({ date: FAR, studioIds: [world.ids.dayglow], startMinute: h(10) + 30, durationMinutes: 60, customer: bob }));
    expect(await editBooking(world.db, manager, booked.ref, { studioIds: [world.ids.paris], durationMinutes: 120, addons: [] }, NOW)).toEqual({
      ok: false,
      message: "Only an owner can change a booking's studios, length, guests or add-ons: it changes its price.",
    });
    expect(await editBooking(world.db, owner, booked.ref, { studioIds: [world.ids.paris, world.ids.dayglow], durationMinutes: 60, addons: [] }, NOW)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/^Studio Dayglow is not free for 1 hour from /),
    });
    expect(await editBooking(world.db, owner, booked.ref, { studioIds: [world.ids.blanche, world.ids.dayglow], durationMinutes: 60, addons: [] }, NOW)).toMatchObject({ ok: false });
    expect(await editBooking(world.db, owner, booked.ref, { studioIds: [world.ids.paris], durationMinutes: 60, addons: [] }, NOW)).toEqual({ ok: false, message: "Nothing was changed." });
    const guest = await addonId("Extra guest");
    expect(await editBooking(world.db, owner, booked.ref, { studioIds: [world.ids.paris], durationMinutes: 60, addons: [{ addonId: guest, quantity: 99 }] }, NOW)).toMatchObject({ ok: false });
    expect(await editBooking(world.db, owner, booked.ref, { studioIds: [world.ids.paris], durationMinutes: 50, addons: [] }, NOW)).toEqual({ ok: false, message: "Choose a length." });
    // Nothing of it changed on the way.
    expect(await heldBy((await rowOf(booked.ref)).id)).toEqual([world.ids.paris]);

    const session = expectOk(await world.book({ photography: true, date: "2026-12-02", durationMinutes: 60 }));
    expect(await editBooking(world.db, owner, session.ref, { studioIds: [world.ids.paris], durationMinutes: 60, addons: [] }, NOW)).toMatchObject({ ok: false, message: expect.stringMatching(/^A session's studio and length/) });
    // Started already: time added is an extra charge.
    expect(await editBooking(world.db, owner, booked.ref, { studioIds: [world.ids.paris], durationMinutes: 120, addons: [] }, new Date(`${FAR}T15:30:00Z`))).toMatchObject({ ok: false, message: expect.stringMatching(/^Only a booking that has not started/) });
  });

  it("keeps the props a booking reserves to what there are", async () => {
    const wings = expectOk(await saveAddon(world.db, null, { name: "Angel wings", description: "", priceCents: 4000, kind: "other", studioId: null, stock: 1 })).id;
    expectOk(await world.book({ date: FAR, studioIds: [world.ids.blanche], startMinute: h(10), durationMinutes: 60, addons: [{ addonId: wings, quantity: 1 }], customer: bob }));
    const booked = expectOk(await world.book({ date: FAR, studioIds: [world.ids.paris], startMinute: h(10), durationMinutes: 60 }));
    expect(await editBooking(world.db, owner, booked.ref, { studioIds: [world.ids.paris], durationMinutes: 60, addons: [{ addonId: wings, quantity: 1 }] }, NOW)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/^Angel wings/),
    });
  });
});

/**
 * The tester's pass of 2026-12-05: a booking was paid for more than it costs, its client was told "we will refund it to
 * you", and a cancellation then kept the fee of that money too, or all of it (question 164).
 */
describe("a booking paid for more than it costs is cancelled", () => {
  /** A booking of two hours that an owner made one: paid for two. */
  const halved = async (date: string) => {
    const booked = expectOk(await world.book({ date, studioIds: [world.ids.blanche], startMinute: h(14), durationMinutes: 120, customer: bob }));
    const changed = await editBooking(world.db, owner, booked.ref, { studioIds: [world.ids.blanche], durationMinutes: 60, addons: [] }, NOW);
    if (!changed.ok) throw new Error(changed.message);
    expect(changed.creditLeftCents).toBeGreaterThan(0);
    return { booked, client: { kind: "token", token: booked.manageToken } as const, priceCents: changed.nowCents, beyondCents: changed.creditLeftCents };
  };
  const refundsOf = async (ref: string) =>
    world.db
      .select({ amountCents: refunds.amountCents, creditCents: refunds.creditCents })
      .from(refunds)
      .innerJoin(payments, eq(payments.id, refunds.paymentId))
      .where(eq(payments.bookingId, (await rowOf(ref)).id));

  it("in time: what was paid beyond the price comes back whole, and the fee is kept of the price alone", async () => {
    const { booked, client, priceCents, beyondCents } = await halved(FAR);
    const result = await cancelBooking(world.db, booked.ref, client, world.manageDeps());
    if (!result.ok) throw new Error(result.message);
    const feeCents = Math.round((priceCents * 5) / 100);
    const refundCents = beyondCents + priceCents - feeCents;
    expect(result).toMatchObject({ refundCents, feeCents });
    expect(result.message).toBe(
      `A refund of ${formatCents(refundCents)} to your card is due: the studio sends it, and lets you know when it is on its way. The 5% processing fee (${formatCents(feeCents)}) is not refundable. Of the refund to your card, ${formatCents(beyondCents)} is what you paid beyond the booking's price: that part comes back in full.`,
    );
    expectOk(await world.makeSuggestedRefund(booked.ref));
    expect(await refundsOf(booked.ref)).toMatchObject([{ amountCents: refundCents }]);
    const notes = (await world.db.select({ note: bookingEvents.note }).from(bookingEvents).where(eq(bookingEvents.bookingId, (await rowOf(booked.ref)).id))).map((event) => event.note);
    expect(notes.at(-2)).toBe(`Refund ${formatCents(refundCents)} suggested; of it ${formatCents(beyondCents)} paid beyond the booking's price, given back in full`);
  });

  it("too late for a refund: the code is for the price, or the price is kept, and what was paid beyond it still comes back whole", async () => {
    // Four days ahead: the price as a credit code, and the rest to the card.
    const coded = await halved(NEAR);
    const result = await cancelBooking(world.db, coded.booked.ref, coded.client, world.manageDeps());
    if (!result.ok) throw new Error(result.message);
    expect(result).toMatchObject({ refundCents: coded.beyondCents, feeCents: 0 });
    expect(result.message).toContain(`What you paid, ${formatCents(coded.priceCents)}, is given to you as a credit code for a new booking`);
    expect(result.message).toContain(`That is for the booking's own price: the ${formatCents(coded.beyondCents)} you paid beyond it is refunded to your card in full.`);
    expectOk(await world.makeSuggestedRefund(coded.booked.ref));
    expect(await refundsOf(coded.booked.ref)).toMatchObject([{ amountCents: coded.beyondCents }]);
    expect((await world.emails("booking_cancelled")).at(-1)?.body).toContain(`the ${formatCents(coded.beyondCents)} you paid beyond it is refunded to your card in full`);
    // The terms speak of the price only, since the card does get the part beyond it (the test session of 2026-12-05).
    expect(result.message).toContain("Nothing of the booking's price is refunded to your card, because the booking starts in less than 7 days.");
    expect(result.message).not.toContain("Nothing is refunded to your card");
    expect((await world.emails("booking_cancelled")).at(-1)?.body).not.toContain("Nothing is refunded to your card");

    // Ten hours ahead: nothing of the price, and the rest to the card all the same.
    const late = await halved(NEAR);
    const soon = world.manageDeps({ now: new Date((await rowOf(late.booked.ref)).startAt.getTime() - 10 * 3_600_000) });
    const kept = await cancelBooking(world.db, late.booked.ref, late.client, soon);
    if (!kept.ok) throw new Error(kept.message);
    expect(kept).toMatchObject({ refundCents: late.beyondCents, feeCents: 0 });
    expect(kept.message).toBe(
      `No refund or credit is due, because the booking starts in less than 2 days. If you have a real emergency, please contact the studio. That is for the booking's own price: the ${formatCents(late.beyondCents)} you paid beyond it is refunded to your card in full.`,
    );
    expectOk(await world.makeSuggestedRefund(late.booked.ref));
    expect(await refundsOf(late.booked.ref)).toMatchObject([{ amountCents: late.beyondCents }]);
  });
});
