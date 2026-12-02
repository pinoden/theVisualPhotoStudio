import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bookings, media } from "@/db/schema";
import { saveAddon } from "./admin";
import { addonHistory } from "./addon-history";
import { getAppointment } from "./appointments";
import type { AuthUser } from "./auth";
import { loadCatalog } from "./catalog";
import { changeAddons } from "./edit-booking";
import { listEquipment, moveEquipment, removeEquipment, saveEquipment, setEquipmentPicture } from "./equipment";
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

/** The owners' Website Fixes of 2026-12-01, item 1. */
describe("the equipment that comes with every rental", () => {
  it("is the owners' to add, change, order and remove, and the catalog lists it in their order with its picture", async () => {
    const light = expectOk(await saveEquipment(world.db, owner, null, { name: "  Softbox  ", description: "Two 90 cm softboxes.\r\nWith stands." }));
    const stand = expectOk(await saveEquipment(world.db, owner, null, { name: "C-stand", description: "" }));
    expect(await saveEquipment(world.db, ann, null, { name: "Fan", description: "" })).toEqual({ ok: false, message: "Only an owner can change the equipment." });
    expect(await saveEquipment(world.db, owner, null, { name: " ", description: "" })).toEqual({ ok: false, message: "Give the item a name." });
    expect(await saveEquipment(world.db, owner, null, { name: "x".repeat(81), description: "" })).toMatchObject({ ok: false });
    expect((await listEquipment(world.db)).map((item) => [item.name, item.description])).toEqual([
      ["Softbox", "Two 90 cm softboxes.\nWith stands."],
      ["C-stand", ""],
    ]);

    expectOk(await moveEquipment(world.db, owner, stand.id, -1));
    expect((await listEquipment(world.db)).map((item) => item.name)).toEqual(["C-stand", "Softbox"]);
    expectOk(await saveEquipment(world.db, owner, light.id, { name: "Softboxes", description: "Two." }));

    expect(await setEquipmentPicture(world.db, owner, light.id, await addPicture(""))).toEqual({
      ok: false,
      message: "Say what the picture light.jpg shows first, in the media library. Then choose it here.",
    });
    const picture = await addPicture("Two softboxes on stands");
    expectOk(await setEquipmentPicture(world.db, owner, light.id, picture));
    const listed = (await loadCatalog(world.db)).equipment!;
    expect(listed.map((item) => [item.name, item.picture?.alt ?? null])).toEqual([
      ["C-stand", null],
      ["Softboxes", "Two softboxes on stands"],
    ]);
    // The library keeps a picture the list shows.
    expect((await listMedia(world.db, owner))!.find((item) => item.id === picture)!.uses).toEqual([{ where: "equipment", name: "Softboxes" }]);
    expect(await deleteMedia(world.db, owner, picture)).toMatchObject({ ok: false });

    expectOk(await removeEquipment(world.db, owner, light.id));
    expect((await listEquipment(world.db)).map((item) => item.name)).toEqual(["C-stand"]);
    expect(await removeEquipment(world.db, owner, light.id)).toEqual({ ok: false, message: "That item was not found." });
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
