import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bookingEvents, bookings, payments } from "@/db/schema";
import { saveAddon } from "./admin";
import { addCharge } from "./charges";
import { getAppointment } from "./appointments";
import { changeAddons } from "./edit-booking";
import type { AuthUser } from "./auth";
import { getClientEquipment, reserveClientEquipment } from "./client-equipment";
import { EQUIPMENT_RELEASED_TEXT, getManageChoices, requestRescheduleCode } from "./manage";
import { checkOpenPayLinks, clientPayLink, getPayPage, pretendToPay, sendPayLink, type PayLinkDeps } from "./pay-links";
import { MOCK_TOKEN_DECLINED, MOCK_TOKEN_OK } from "./payments";
import { BASE_URL, createTestWorld, expectOk, h, hoursAfter, NOW, OWNER_EMAIL, type TestWorld } from "./testing";

let world: TestWorld;
let owner: AuthUser;
beforeAll(async () => {
  world = await createTestWorld();
});
afterAll(() => world.close());
beforeEach(async () => {
  await world.reset();
  owner = await world.addUser(OWNER_EMAIL, "owner", "Olivia");
});

const payDeps = (now = NOW): PayLinkDeps => ({ now, baseUrl: BASE_URL, payments: world.provider, ownerEmail: OWNER_EMAIL });
const item = (name: string, category: "complimentary" | "premium", priceCents: number, stock: number, studioId: string | null = null) =>
  saveAddon(world.db, null, {
    name,
    description: "",
    priceCents,
    kind: "pet",
    studioId,
    stock,
    equipment: { category, brandModel: "", dimensions: "", groupName: "" },
  });
const bob = { name: "Bob Brown", email: "bob@example.com", phone: "407-555-0101" };

/** Equipment reserved by the client after booking, from their booking's page: question 155, part 2. */
describe("equipment reserved after booking", () => {
  it("reserves complimentary equipment at once, and premium equipment once it is paid by card, and tells the studio", async () => {
    const softbox = expectOk(await item("Octa softbox", "complimentary", 0, 2));
    const amaran = expectOk(await item("Amaran 150c", "premium", 1500, 1));
    const booked = expectOk(await world.book({ studioIds: [world.ids.blanche], startMinute: h(10), durationMinutes: 60 }));
    const client = { kind: "token", token: booked.manageToken } as const;
    const [row] = await world.db.select().from(bookings).where(eq(bookings.ref, booked.ref));
    // The booking's own payment.
    const before = world.charges.length;
    const capturedBefore = world.captures.length;

    const offered = (await getClientEquipment(world.db, booked.ref, client, NOW))!;
    expect(offered.blocked).toBeNull();
    expect(offered.items.map((entry) => [entry.name, entry.category, entry.reserved, entry.most])).toEqual([
      ["Octa softbox", "complimentary", 0, 2],
      ["Amaran 150c", "premium", 0, 1],
    ]);
    // Someone else's link is not this booking's.
    expect(await getClientEquipment(world.db, booked.ref, { kind: "token", token: "nope" }, NOW)).toBeNull();

    // Complimentary equipment alone: reserved at once.
    expectOk(await reserveClientEquipment(world.db, booked.ref, client, [{ addonId: softbox.id, quantity: 2 }], payDeps()));
    const chosen = [
      { addonId: softbox.id, quantity: 2 },
      { addonId: amaran.id, quantity: 1 },
    ];
    // Premium equipment: what it costs is said first, and nothing is reserved or charged.
    const asked = await reserveClientEquipment(world.db, booked.ref, client, chosen, payDeps());
    expect(asked).toMatchObject({ ok: false, message: expect.stringContaining("Premium equipment is reserved once it is paid") });
    const payCents = (asked as { payCents: number }).payCents;
    expect(payCents).toBeGreaterThanOrEqual(1500);
    expect((await getClientEquipment(world.db, booked.ref, client, NOW))!.items.find((entry) => entry.id === amaran.id)).toMatchObject({ reserved: 0 });
    expect(world.charges).toHaveLength(before);

    // A card that is refused: nothing reserved.
    expect(await reserveClientEquipment(world.db, booked.ref, client, chosen, payDeps(), { token: MOCK_TOKEN_DECLINED, expectCents: payCents })).toEqual({
      ok: false,
      message: "Payment failed: Card declined. Nothing was reserved, and your card was not charged.",
    });
    expect((await getAppointment(world.db, owner, booked.ref, NOW))!.equipment.reserved.map((entry) => entry.name)).toEqual(["Octa softbox"]);
    // Another amount than the client was shown: nothing charged.
    expect(await reserveClientEquipment(world.db, booked.ref, client, chosen, payDeps(), { token: MOCK_TOKEN_OK, expectCents: payCents - 1 })).toEqual({
      ok: false,
      message: "The price of this change is different now, so nothing was charged. Please look at it again.",
    });
    expect(world.charges).toHaveLength(before);

    const saved = expectOk(await reserveClientEquipment(world.db, booked.ref, client, chosen, payDeps(), { token: MOCK_TOKEN_OK, expectCents: payCents }));
    expect(saved.owedCents).toBe(0);
    expect(saved.message).toContain("Your equipment is paid for and reserved. The price is $15 more.");
    expect(world.charges.slice(before).map((charge) => [charge.amountCents, charge.reserve, charge.reference])).toEqual([[payCents, true, booked.ref]]);
    // Taken at once, and the booking's money says so.
    expect(world.captures).toHaveLength(capturedBefore + 1);
    expect((await world.db.select().from(payments).where(eq(payments.bookingId, row.id))).map((payment) => [payment.amountCents, payment.status])).toContainEqual([payCents, "succeeded"]);
    const appointment = (await getAppointment(world.db, owner, booked.ref, NOW))!;
    expect(appointment.equipment.reserved).toEqual([
      { name: "Amaran 150c", quantity: 1, category: "premium", totalCents: 1500 },
      { name: "Octa softbox", quantity: 2, category: "complimentary", totalCents: 0 },
    ]);
    const told = (await world.emails("owner_equipment_changed")).at(-1)!;
    expect(told.toEmail).toBe(OWNER_EMAIL);
    expect(told.body).toContain("Before: Octa softbox × 2");
    expect(told.body).toContain("Now: Octa softbox × 2, Amaran 150c ($15)");
    expect(told.body).toContain("was paid by card");
    expect(told.body).toContain(`/admin/appointments/${booked.ref}`);
    const events = await world.db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, row.id));
    expect(events.find((event) => event.note?.startsWith("Changed from"))).toMatchObject({ actor: "customer" });
    expect(await clientPayLink(world.db, booked.ref, client, payDeps())).toEqual({ ok: false, message: "Nothing is owed for this booking." });
    expect((await getAppointment(world.db, owner, booked.ref, NOW))!.equipment.paid).toBe(true);

    // What was paid for is not taken off online; complimentary equipment is.
    const after = (await getClientEquipment(world.db, booked.ref, client, NOW))!;
    expect(after.items.find((entry) => entry.id === amaran.id)).toMatchObject({ reserved: 1, paidFor: true });
    expect(await reserveClientEquipment(world.db, booked.ref, client, [{ addonId: amaran.id, quantity: 0 }], payDeps())).toEqual({
      ok: false,
      message: "Equipment you have paid for cannot be taken off here: please contact the studio, and we will see to it.",
    });
    expectOk(await reserveClientEquipment(world.db, booked.ref, client, [{ addonId: softbox.id, quantity: 0 }], payDeps()));
    expect((await getAppointment(world.db, owner, booked.ref, NOW))!.equipment.reserved.map((entry) => entry.name)).toEqual(["Amaran 150c"]);
    // An extra charge owed afterwards is not the equipment: it stays paid (the tester's pass B of 2026-12-11, D3).
    const during = hoursAfter(row.startAt, 0.5);
    expectOk(await addCharge(world.db, owner, booked.ref, { kind: "cleaning", amountCents: 2000, note: "Glitter on the floor" }, during));
    const charged = (await getAppointment(world.db, owner, booked.ref, during))!;
    expect(charged.money!.dueCents).toBe(2000);
    expect(charged.equipment.paid).toBe(true);
    // On the client's page too (the owner, 2026-12-11: "fix that as well").
    expect((await getClientEquipment(world.db, booked.ref, client, during))!.items.find((entry) => entry.id === amaran.id)).toMatchObject({ reserved: 1, paidFor: true });
  });

  it("checks again that premium equipment is free before the card is charged", async () => {
    const amaran = expectOk(await item("Amaran 150c", "premium", 1500, 1));
    const booked = expectOk(await world.book({ studioIds: [world.ids.blanche], startMinute: h(10), durationMinutes: 60 }));
    const client = { kind: "token", token: booked.manageToken } as const;
    const asked = await reserveClientEquipment(world.db, booked.ref, client, [{ addonId: amaran.id, quantity: 1 }], payDeps());
    const payCents = (asked as { payCents: number }).payCents;
    // Someone else books it while the client types their card.
    expectOk(await world.book({ studioIds: [world.ids.dayglow], startMinute: h(10), durationMinutes: 60, addons: [{ addonId: amaran.id, quantity: 1 }], customer: bob }));
    const chargedBefore = world.charges.length;
    expect(await reserveClientEquipment(world.db, booked.ref, client, [{ addonId: amaran.id, quantity: 1 }], payDeps(), { token: MOCK_TOKEN_OK, expectCents: payCents })).toEqual({
      ok: false,
      message: "Amaran 150c is already reserved at your time.",
    });
    expect(world.charges).toHaveLength(chargedBefore);
  });

  it("offers only what is free at the booking's time, and premium equipment not yet paid can be taken off", async () => {
    const amaran = expectOk(await item("Amaran 150c", "premium", 1500, 1));
    expectOk(await world.book({ studioIds: [world.ids.dayglow], startMinute: h(10), durationMinutes: 60, addons: [{ addonId: amaran.id, quantity: 1 }], customer: bob }));
    const booked = expectOk(await world.book({ studioIds: [world.ids.blanche], startMinute: h(10), durationMinutes: 60 }));
    const client = { kind: "token", token: booked.manageToken } as const;
    expect((await getClientEquipment(world.db, booked.ref, client, NOW))!.items[0]).toMatchObject({ name: "Amaran 150c", most: 0 });
    expect(await reserveClientEquipment(world.db, booked.ref, client, [{ addonId: amaran.id, quantity: 1 }], payDeps())).toEqual({
      ok: false,
      message: "Amaran 150c is already reserved at your time.",
    });

    // Added by the studio's team, and not paid yet: the client can take it off.
    const later = expectOk(await world.book({ studioIds: [world.ids.blanche], startMinute: h(14), durationMinutes: 60, customer: bob }));
    const bobs = { kind: "token", token: later.manageToken } as const;
    expectOk(await changeAddons(world.db, owner, later.ref, [{ addonId: amaran.id, quantity: 1 }], NOW));
    const taken = expectOk(await reserveClientEquipment(world.db, later.ref, bobs, [{ addonId: amaran.id, quantity: 0 }], payDeps()));
    expect(taken.message).toContain("The price is $15 less.");
    expect(taken.owedCents).toBe(0);
  });

  it("is not changed by the client once the appointment has started, and a release says the equipment goes with it", async () => {
    const softbox = expectOk(await item("Octa softbox", "complimentary", 0, 2));
    const booked = expectOk(
      await world.book({ studioIds: [world.ids.blanche], startMinute: h(10), durationMinutes: 60, addons: [{ addonId: softbox.id, quantity: 1 }] }),
    );
    const client = { kind: "token", token: booked.manageToken } as const;
    const [row] = await world.db.select().from(bookings).where(eq(bookings.ref, booked.ref));
    const during = hoursAfter(row.startAt, 0.5);
    expect((await getClientEquipment(world.db, booked.ref, client, during))!.blocked).toBe(
      "Your appointment has started: the studio's team can change its equipment for you.",
    );
    expect(await reserveClientEquipment(world.db, booked.ref, client, [{ addonId: softbox.id, quantity: 2 }], payDeps(during))).toMatchObject({ ok: false });

    const choices = (await getManageChoices(world.db, booked.ref, client, NOW))!;
    expect(choices.reschedule.allowed).toBe(true);
    expect(choices.reschedule.text).toContain(EQUIPMENT_RELEASED_TEXT);
    // Released as the client was told it, the equipment's sentence with the rest.
    expectOk(await requestRescheduleCode(world.db, booked.ref, client, world.manageDeps(), choices.reschedule.text));
    // Once the code is asked for, nothing more is reserved or paid here: the new booking would charge it again (tester, F2).
    const amaran = expectOk(await item("Amaran 150c", "premium", 1500, 1));
    const moving = "You asked to reschedule this booking: choose its equipment when you book your new time, and the equipment reserved here goes with it.";
    expect((await getClientEquipment(world.db, booked.ref, client, NOW))!.blocked).toBe(moving);
    const chargedBefore = world.charges.length;
    expect(await reserveClientEquipment(world.db, booked.ref, client, [{ addonId: amaran.id, quantity: 1 }], payDeps(), { token: MOCK_TOKEN_OK, expectCents: 1598 })).toEqual({
      ok: false,
      message: moving,
    });
    expect(world.charges).toHaveLength(chargedBefore);
  });
});

/**
 * A payment link asks for what the booking owed when it was made. The tester's pass of 2026-12-05: a client reserved
 * a light, pressed "Pay now", took the light off again, and the link's page still took its price, which the booking
 * no longer owed.
 */
describe("a payment link and a price that goes down", () => {
  const withLight = async () => {
    const amaran = expectOk(await item("Amaran 150c", "premium", 1500, 1));
    const booked = expectOk(await world.book({ studioIds: [world.ids.blanche], startMinute: h(10), durationMinutes: 60 }));
    const client = { kind: "token", token: booked.manageToken } as const;
    // Added by the studio's team: the booking owes it (a client's own choice is paid at once, question 171).
    const saved = expectOk(await changeAddons(world.db, owner, booked.ref, [{ addonId: amaran.id, quantity: 1 }], NOW));
    const [row] = await world.db.select().from(bookings).where(eq(bookings.ref, booked.ref));
    return { amaran, booked, client, owedCents: saved.owedCents, row };
  };
  const notesOf = async (bookingId: string) => (await world.db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, bookingId))).map((event) => event.note);

  it("withdraws the client's own link when they take the equipment off, and its page takes nothing afterwards", async () => {
    const { amaran, booked, client, owedCents, row } = await withLight();
    const link = expectOk(await clientPayLink(world.db, booked.ref, client, payDeps()));
    expect(await getPayPage(world.db, link.linkId, payDeps())).toMatchObject({ status: "open", amountCents: owedCents });

    const taken = expectOk(await reserveClientEquipment(world.db, booked.ref, client, [{ addonId: amaran.id, quantity: 0 }], payDeps()));
    expect(taken.owedCents).toBe(0);
    // Withdrawn at the processor too, where its page would otherwise still take the money.
    expect(world.links[0].state).toEqual({ state: "cancelled" });
    expect(await getPayPage(world.db, link.linkId, payDeps())).toMatchObject({ status: "cancelled", fakePayment: false, processorUrl: null, fromBookingPage: true, outdated: false });
    expect(await pretendToPay(world.db, link.linkId, NOW, world.provider)).toBe(false);
    expect(await notesOf(row.id)).toContain("Payment link for $15 cancelled");
    expect(await world.db.select().from(payments).where(eq(payments.bookingId, row.id))).toHaveLength(1);
    expect(await clientPayLink(world.db, booked.ref, client, payDeps())).toEqual({ ok: false, message: "Nothing is owed for this booking." });
  });

  it("keeps the equipment when the link turns out to be paid, or the processor cannot say", async () => {
    const { amaran, booked, client, owedCents } = await withLight();
    const link = expectOk(await clientPayLink(world.db, booked.ref, client, payDeps()));
    // The processor cannot say whether it was paid: nothing is changed until it can.
    world.links[0].state = { state: "unknown", message: "Square is not answering" };
    expect(await reserveClientEquipment(world.db, booked.ref, client, [{ addonId: amaran.id, quantity: 0 }], payDeps())).toEqual({
      ok: false,
      message: "Your booking's payment link could not be checked just now. Please try again later, or contact the studio.",
    });
    // Paid on the processor's page a moment before: the payment is recorded, and what was paid for stays.
    world.links[0].state = { state: "paid", paymentId: "mock_pay_light", amountCents: owedCents };
    expect(await reserveClientEquipment(world.db, booked.ref, client, [{ addonId: amaran.id, quantity: 0 }], payDeps())).toEqual({
      ok: false,
      message: "Your payment was just received: please look at your booking again.",
    });
    expect(await getPayPage(world.db, link.linkId, payDeps())).toMatchObject({ status: "paid" });
    expect((await getClientEquipment(world.db, booked.ref, client, NOW))!.items.find((entry) => entry.id === amaran.id)).toMatchObject({ reserved: 1, paidFor: true });
  });

  it("asks the team to cancel a link they emailed before they lower the price, and lets them raise it", async () => {
    const { amaran, booked, row } = await withLight();
    const softbox = expectOk(await item("Octa softbox", "premium", 500, 2));
    expectOk(await sendPayLink(world.db, owner, booked.ref, payDeps()));
    expect(await changeAddons(world.db, owner, booked.ref, [], NOW)).toEqual({
      ok: false,
      message: "A payment link for $15 is open for this booking. Cancel the link first, then change the booking.",
    });
    expect((await world.db.select().from(bookings).where(eq(bookings.id, row.id)))[0].totalCents).toBe(row.totalCents);
    // More is owed after this: the link takes a part of it, and no more than is owed.
    expectOk(
      await changeAddons(
        world.db,
        owner,
        booked.ref,
        [
          { addonId: amaran.id, quantity: 1 },
          { addonId: softbox.id, quantity: 1 },
        ],
        NOW,
      ),
    );
    expect(world.links[0].state).toEqual({ state: "open" });
  });

  it("takes nothing through a link that asks for more than the booking owes, however that came about", async () => {
    const { booked, client, row } = await withLight();
    const link = expectOk(await clientPayLink(world.db, booked.ref, client, payDeps()));
    // The price went down by a way that did not see the link.
    await world.db.update(bookings).set({ totalCents: row.totalCents - 1000, addonsCents: row.addonsCents - 1000 }).where(eq(bookings.id, row.id));
    expect(await pretendToPay(world.db, link.linkId, NOW, world.provider)).toBe(false);
    // The processor cannot be asked: the page offers nothing all the same, and the link waits for the scheduled look.
    world.failLinks = "Square is not answering";
    expect(await getPayPage(world.db, link.linkId, payDeps())).toMatchObject({ status: "cancelled", outdated: true, foreign: false, processorUrl: null });
    expect(world.links[0].state).toEqual({ state: "open" });
    world.failLinks = null;
    expect(await checkOpenPayLinks(world.db, payDeps())).toEqual({ paid: 0, closed: 1 });
    expect(world.links[0].state).toEqual({ state: "cancelled" });
    expect(await notesOf(row.id)).toContain("Payment link for $15 cancelled: the booking owes less now");
    // What it owes now is paid by a link of its own.
    expect(expectOk(await clientPayLink(world.db, booked.ref, client, payDeps())).linkId).not.toBe(link.linkId);
    expect(world.links[1].request.amountCents).toBe(500);
  });
});
