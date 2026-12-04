import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bookingEvents, bookings } from "@/db/schema";
import { saveAddon } from "./admin";
import { getAppointment } from "./appointments";
import type { AuthUser } from "./auth";
import { getClientEquipment, reserveClientEquipment } from "./client-equipment";
import { EQUIPMENT_RELEASED_TEXT, getManageChoices, requestRescheduleCode } from "./manage";
import { checkPayLink, clientPayLink, type PayLinkDeps } from "./pay-links";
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

const notice = { ownerEmail: OWNER_EMAIL, baseUrl: BASE_URL };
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
  it("reserves complimentary equipment at once and premium equipment for its price, tells the studio, and the client pays it by card", async () => {
    const softbox = expectOk(await item("Octa softbox", "complimentary", 0, 2));
    const amaran = expectOk(await item("Amaran 150c", "premium", 1500, 1));
    const booked = expectOk(await world.book({ studioIds: [world.ids.blanche], startMinute: h(10), durationMinutes: 60 }));
    const client = { kind: "token", token: booked.manageToken } as const;

    const offered = (await getClientEquipment(world.db, booked.ref, client, NOW))!;
    expect(offered.blocked).toBeNull();
    expect(offered.items.map((entry) => [entry.name, entry.category, entry.reserved, entry.most])).toEqual([
      ["Octa softbox", "complimentary", 0, 2],
      ["Amaran 150c", "premium", 0, 1],
    ]);
    // Someone else's link is not this booking's.
    expect(await getClientEquipment(world.db, booked.ref, { kind: "token", token: "nope" }, NOW)).toBeNull();

    const saved = expectOk(
      await reserveClientEquipment(
        world.db,
        booked.ref,
        client,
        [
          { addonId: softbox.id, quantity: 2 },
          { addonId: amaran.id, quantity: 1 },
        ],
        NOW,
        notice,
      ),
    );
    expect(saved.owedCents).toBeGreaterThanOrEqual(1500);
    expect(saved.message).toContain("The price is $15 more.");
    const appointment = (await getAppointment(world.db, owner, booked.ref, NOW))!;
    expect(appointment.equipment.reserved).toEqual([
      { name: "Amaran 150c", quantity: 1, category: "premium", totalCents: 1500 },
      { name: "Octa softbox", quantity: 2, category: "complimentary", totalCents: 0 },
    ]);
    const [told] = await world.emails("owner_equipment_changed");
    expect(told.toEmail).toBe(OWNER_EMAIL);
    expect(told.body).toContain("Before: none");
    expect(told.body).toContain("Now: Octa softbox × 2, Amaran 150c ($15)");
    expect(told.body).toContain(`/admin/appointments/${booked.ref}`);
    const events = await world.db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, (await world.db.select().from(bookings).where(eq(bookings.ref, booked.ref)))[0].id));
    expect(events.find((event) => event.note?.startsWith("Changed from"))).toMatchObject({ actor: "customer" });

    // Paid by card on the processor's page, through a link of the client's own.
    const link = expectOk(await clientPayLink(world.db, booked.ref, client, payDeps()));
    expect(world.links).toHaveLength(1);
    expect(world.links[0].request.amountCents).toBe(saved.owedCents);
    // Asked again, the same link.
    expect(expectOk(await clientPayLink(world.db, booked.ref, client, payDeps())).linkId).toBe(link.linkId);
    world.links[0].state = { state: "paid", paymentId: "mock_pay_equipment", amountCents: saved.owedCents };
    expect(await checkPayLink(world.db, link.linkId, payDeps())).toBe("paid");
    expect(await clientPayLink(world.db, booked.ref, client, payDeps())).toEqual({ ok: false, message: "Nothing is owed for this booking." });

    // What was paid for is not taken off online; complimentary equipment is.
    const after = (await getClientEquipment(world.db, booked.ref, client, NOW))!;
    expect(after.items.find((entry) => entry.id === amaran.id)).toMatchObject({ reserved: 1, paidFor: true });
    expect(await reserveClientEquipment(world.db, booked.ref, client, [{ addonId: amaran.id, quantity: 0 }], NOW, notice)).toEqual({
      ok: false,
      message: "Equipment you have paid for cannot be taken off here: please contact the studio, and we will see to it.",
    });
    expectOk(await reserveClientEquipment(world.db, booked.ref, client, [{ addonId: softbox.id, quantity: 0 }], NOW, notice));
    expect((await getAppointment(world.db, owner, booked.ref, NOW))!.equipment.reserved.map((entry) => entry.name)).toEqual(["Amaran 150c"]);
  });

  it("offers only what is free at the booking's time, and premium equipment not yet paid can be taken off", async () => {
    const amaran = expectOk(await item("Amaran 150c", "premium", 1500, 1));
    expectOk(await world.book({ studioIds: [world.ids.dayglow], startMinute: h(10), durationMinutes: 60, addons: [{ addonId: amaran.id, quantity: 1 }], customer: bob }));
    const booked = expectOk(await world.book({ studioIds: [world.ids.blanche], startMinute: h(10), durationMinutes: 60 }));
    const client = { kind: "token", token: booked.manageToken } as const;
    expect((await getClientEquipment(world.db, booked.ref, client, NOW))!.items[0]).toMatchObject({ name: "Amaran 150c", most: 0 });
    expect(await reserveClientEquipment(world.db, booked.ref, client, [{ addonId: amaran.id, quantity: 1 }], NOW, notice)).toEqual({
      ok: false,
      message: "Amaran 150c is already reserved at your time.",
    });

    const later = expectOk(await world.book({ studioIds: [world.ids.blanche], startMinute: h(14), durationMinutes: 60, customer: bob }));
    const bobs = { kind: "token", token: later.manageToken } as const;
    expectOk(await reserveClientEquipment(world.db, later.ref, bobs, [{ addonId: amaran.id, quantity: 1 }], NOW, notice));
    const taken = expectOk(await reserveClientEquipment(world.db, later.ref, bobs, [{ addonId: amaran.id, quantity: 0 }], NOW, notice));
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
    expect(await reserveClientEquipment(world.db, booked.ref, client, [{ addonId: softbox.id, quantity: 2 }], during, notice)).toMatchObject({ ok: false });

    const choices = (await getManageChoices(world.db, booked.ref, client, NOW))!;
    expect(choices.reschedule.allowed).toBe(true);
    expect(choices.reschedule.text).toContain(EQUIPMENT_RELEASED_TEXT);
    // Released as the client was told it, the equipment's sentence with the rest.
    expectOk(await requestRescheduleCode(world.db, booked.ref, client, world.manageDeps(), choices.reschedule.text));
  });
});
