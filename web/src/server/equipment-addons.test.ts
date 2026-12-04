import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bookings, media, settings } from "@/db/schema";
import { listAddons, saveAddon } from "./admin";
import { addonHistory } from "./addon-history";
import { getAppointment } from "./appointments";
import type { AuthUser } from "./auth";
import { loadCatalog } from "./catalog";
import { changeAddons } from "./edit-booking";
import { duplicateEquipment, equipmentDay } from "./equipment";
import { setPropPicture } from "./props";
import { deleteMedia, listMedia } from "./media";
import { createTestWorld, expectOk, hoursAfter, NEAR, NOW, type TestWorld } from "./testing";
import { localToUtc } from "./tz";

const h = (hours: number) => hours * 60;

let world: TestWorld;
let owner: AuthUser;
let ann: AuthUser; // Studio Attendant
let jane: AuthUser; // a customer
beforeAll(async () => {
  world = await createTestWorld();
});
afterAll(() => world.close());
beforeEach(async () => {
  await world.reset();
  owner = await world.addUser("owner@studio.test", "owner", "Olivia");
  ann = await world.addUser("ann@studio.test", "manager", "Ann");
  jane = await world.addUser("jane@example.com", "customer", "Jane");
});

const addPicture = async (alt: string) =>
  (
    await world.db
      .insert(media)
      .values({ fileKey: "test/light.jpg", filename: "light.jpg", contentType: "image/jpeg", size: 1000, width: 800, height: 600, alt, uploadedBy: "owner@studio.test" })
      .returning({ id: media.id })
  )[0].id;

/** The equipment inventory: the owners' request of 2026-12-03, questions 155 and 156. */
describe("the equipment inventory", () => {
  const gear = (category: "included" | "complimentary" | "premium", details: Partial<{ brandModel: string; dimensions: string; groupName: string }> = {}) => ({
    category,
    brandModel: "",
    dimensions: "",
    groupName: "",
    ...details,
  });
  const item = (name: string, category: "included" | "complimentary" | "premium", priceCents: number, stock: number | null, studioId: string | null = null) =>
    saveAddon(world.db, null, { name, description: "", priceCents, kind: "pet", studioId, stock, equipment: gear(category, { brandModel: "Brand X", dimensions: "35″" }) });

  it("keeps included, complimentary and premium equipment with their details; included is never priced, counted or chosen", async () => {
    const light = expectOk(await item("Studio light", "included", 999, 4));
    const softbox = expectOk(await item("Octa softbox", "complimentary", 1500, 2));
    const amaran = expectOk(await item("Amaran 150c", "premium", 1500, 1));
    expect(await item("Projector", "premium", 0, 1)).toEqual({ ok: false, message: "Give premium equipment its price per appointment, or choose Complimentary." });
    expect(await item("Reflector", "complimentary", 0, null)).toEqual({ ok: false, message: "Give how many you have: clients reserve from that number." });

    const rows = await listAddons(world.db);
    const of = (id: string) => rows.find((row) => row.id === id)!;
    // Included: free and not counted. Complimentary: free whatever was typed. Equipment is never "for" a pet or people.
    expect([of(light.id).priceCents, of(light.id).stock, of(light.id).kind, of(light.id).category]).toEqual([0, null, "other", "included"]);
    expect([of(softbox.id).priceCents, of(softbox.id).stock, of(softbox.id).brandModel, of(softbox.id).dimensions]).toEqual([0, 2, "Brand X", "35″"]);
    expect(of(amaran.id).priceCents).toBe(1500);

    const catalog = await loadCatalog(world.db);
    // Chosen from: the reserved ones, a booking may take all there are. Shown: all three.
    expect(catalog.addons.filter((addon) => addon.category !== null).map((addon) => [addon.name, addon.maxQuantity])).toEqual([
      ["Octa softbox", 2],
      ["Amaran 150c", 1],
    ]);
    expect(catalog.equipment!.map((addon) => addon.name)).toEqual(["Studio light", "Octa softbox", "Amaran 150c"]);
    expect(await world.book({ studioIds: [world.ids.blanche], startMinute: h(10), durationMinutes: 60, addons: [{ addonId: light.id, quantity: 1 }] })).toMatchObject({ ok: false });
  });

  it("is copied as a hidden item, with a picture the media library keeps, by an owner", async () => {
    const amaran = expectOk(await item("Amaran 150c", "premium", 1500, 1));
    const picture = await addPicture("An Amaran 150c light");
    expectOk(await setPropPicture(world.db, owner, amaran.id, picture));
    expect((await listMedia(world.db, owner))!.find((entry) => entry.id === picture)!.uses).toEqual([{ where: "equipment", name: "Amaran 150c" }]);
    expect(await deleteMedia(world.db, owner, picture)).toMatchObject({ ok: false });

    expect(await duplicateEquipment(world.db, ann, amaran.id)).toEqual({ ok: false, message: "Only an owner can change the equipment." });
    const copy = await duplicateEquipment(world.db, owner, amaran.id);
    expect(copy).toMatchObject({ ok: true, name: "Amaran 150c (copy)", slug: "amaran-150c-copy" });
    const copied = (await listAddons(world.db)).find((row) => row.name === "Amaran 150c (copy)")!;
    expect([copied.active, copied.category, copied.priceCents, copied.stock, copied.brandModel, copied.mediaId]).toEqual([false, "premium", 1500, 1, "Brand X", null]);
  });

  it("is shared by every studio's bookings at the same time, with the turnaround between them, and shows in the appointment", async () => {
    const amaran = expectOk(await item("Amaran 150c", "premium", 1500, 1));
    const light = expectOk(await item("Studio light", "included", 0, null, world.ids.dayglow));
    const bob = { name: "Bob Brown", email: "bob@example.com", phone: "407-555-0101" };
    const first = expectOk(await world.book({ studioIds: [world.ids.dayglow], startMinute: h(10), durationMinutes: 120, addons: [{ addonId: amaran.id, quantity: 1 }] }));
    // Blanche at noon: the 5 minutes to carry it over are not there.
    expect(await world.book({ studioIds: [world.ids.blanche], startMinute: h(12), durationMinutes: 60, addons: [{ addonId: amaran.id, quantity: 1 }], customer: bob })).toMatchObject({
      ok: false,
    });
    await world.db.insert(settings).values({ key: "equipmentTurnaroundMinutes", value: 0 });
    expectOk(await world.book({ studioIds: [world.ids.blanche], startMinute: h(12), durationMinutes: 60, addons: [{ addonId: amaran.id, quantity: 1 }], customer: bob }));

    const appointment = (await getAppointment(world.db, owner, first.ref, NOW))!;
    expect(appointment.equipment.included).toEqual(["Studio light"]);
    expect(appointment.equipment.reserved).toEqual([{ name: "Amaran 150c", quantity: 1, category: "premium", totalCents: 1500 }]);
    expect(appointment.addons).toEqual([]);
    void light;

    // The equipment calendar's day: both bookings, their studios, and none left at the busiest time.
    const day = await equipmentDay(world.db, NEAR);
    const row = day.find((entry) => entry.name === "Amaran 150c")!;
    expect(row.reservations.map((reservation) => [reservation.customerName, reservation.studios])).toEqual([
      ["Jane Smith", ["Studio Dayglow"]],
      ["Bob Brown", ["Studio Blanche"]],
    ]);
    expect([row.stock, row.busiest]).toEqual([1, 1]);
    expect(day.some((entry) => entry.name === "Studio light")).toBe(false);
  });
});

/** The owners' Website Fixes of 2026-12-01, item 3. */
describe("an add-on's appointments, and changing an appointment's add-ons", () => {
  const wings = async (stock: number | null = 1) =>
    expectOk(await saveAddon(world.db, null, { name: "Angel wings", description: "", priceCents: 4000, kind: "other", studioId: null, stock })).id;
  const bob = { name: "Bob Brown", email: "bob@example.com", phone: "407-555-0101" };

  it("lists every appointment with the add-on, past and to come, with its client, studio, length, number, amount and status", async () => {
    const id = await wings(2);
    const first = expectOk(await world.book({ studioIds: [world.ids.blanche], startMinute: h(10), durationMinutes: 60, addons: [{ addonId: id, quantity: 1 }] }));
    const second = expectOk(await world.book({ studioIds: [world.ids.paris], startMinute: h(14), durationMinutes: 120, addons: [{ addonId: id, quantity: 1 }], customer: bob }));
    await world.db.update(bookings).set({ status: "cancelled" }).where(eq(bookings.ref, second.ref));
    expect(await addonHistory(world.db, id)).toEqual([
      expect.objectContaining({ ref: first.ref, customerName: "Jane Smith", studios: ["Studio Blanche"], durationMinutes: 60, quantity: 1, amountCents: 4000, label: "confirmed" }),
      expect.objectContaining({ ref: second.ref, customerName: "Bob Brown", customerEmail: "bob@example.com", studios: ["Studio Paris"], durationMinutes: 120, quantity: 1, amountCents: 4000, label: "cancelled" }),
    ]);
    expect(await addonHistory(world.db, "not-an-id")).toEqual([]);
  });

  it("adds and takes off an add-on, before and during the appointment, by staff too, and updates the total and what is owed", async () => {
    const id = await wings();
    const booked = expectOk(await world.book({ studioIds: [world.ids.blanche], startMinute: h(10), durationMinutes: 60 }));
    const before = (await world.db.select().from(bookings).where(eq(bookings.ref, booked.ref)))[0];

    // The pop-up offers it, with what the appointment has.
    const offered = (await getAppointment(world.db, ann, booked.ref, NOW))!.addonChange!;
    expect(offered.current).toEqual([]);
    expect(offered.offered.map((addon) => addon.name)).toContain("Angel wings");

    // During the visit: the client arrives and decides to rent the wings.
    const during = hoursAfter(localToUtc(NEAR, h(10)), 0.25);
    const added = await changeAddons(world.db, ann, booked.ref, [{ addonId: id, quantity: 1 }], during);
    expect(added).toMatchObject({ ok: true });
    if (!added.ok) return;
    expect(added.nowCents - added.wasCents).toBeGreaterThanOrEqual(4000);
    expect(added.owedCents).toBe(added.nowCents - added.wasCents);
    const after = (await world.db.select().from(bookings).where(eq(bookings.ref, booked.ref)))[0];
    expect(after.studiosSubtotalCents).toBe(before.studiosSubtotalCents);
    expect(after.startAt).toEqual(before.startAt);
    expect(after.endAt).toEqual(before.endAt);
    expect((await addonHistory(world.db, id)).map((use) => use.ref)).toEqual([booked.ref]);

    // Taken off again: nothing is owed.
    const off = await changeAddons(world.db, owner, booked.ref, [], during);
    expect(off).toMatchObject({ ok: true, owedCents: 0 });

    // Not by a customer, and not once the appointment has ended.
    expect(await changeAddons(world.db, jane, booked.ref, [{ addonId: id, quantity: 1 }], during)).toEqual({ ok: false, message: "Booking not found." });
    expect(await changeAddons(world.db, ann, booked.ref, [{ addonId: id, quantity: 1 }], hoursAfter(localToUtc(NEAR, h(11)), 0.1))).toMatchObject({
      ok: false,
      message: expect.stringContaining("has ended"),
    });
    expect((await getAppointment(world.db, ann, booked.ref, hoursAfter(localToUtc(NEAR, h(11)), 0.1)))!.addonChange).toBeNull();
  });

  it("refuses a prop all reserved at any moment of the appointment, and one its studios do not offer", async () => {
    const id = await wings(1);
    expectOk(await world.book({ studioIds: [world.ids.paris], startMinute: h(10.5), durationMinutes: 60, addons: [{ addonId: id, quantity: 1 }], customer: bob }));
    const booked = expectOk(await world.book({ studioIds: [world.ids.blanche], startMinute: h(10), durationMinutes: 60 }));
    expect(await changeAddons(world.db, ann, booked.ref, [{ addonId: id, quantity: 1 }], NOW)).toEqual({
      ok: false,
      message: "Angel wings: already reserved at that time. Please choose another time, or leave it out.",
    });
    const parisOnly = expectOk(await saveAddon(world.db, null, { name: "Fireplace logs", description: "", priceCents: 1500, kind: "other", studioId: world.ids.paris, stock: null })).id;
    expect(await changeAddons(world.db, ann, booked.ref, [{ addonId: parisOnly, quantity: 1 }], NOW)).toEqual({ ok: false, message: "Fireplace logs is not available for the selected studios." });
    expect((await getAppointment(world.db, ann, booked.ref, NOW))!.addonChange!.offered.map((addon) => addon.name)).not.toContain("Fireplace logs");
  });
});
