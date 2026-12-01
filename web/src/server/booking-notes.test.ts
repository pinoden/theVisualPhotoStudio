import { readFileSync } from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bookingNotes, bookings, staffShifts } from "@/db/schema";
import { createAdminBooking, getAppointment } from "./appointments";
import type { AuthUser } from "./auth";
import { addNote, deleteNote, editNote, notesOf } from "./booking-notes";
import { getBookingByToken } from "./bookings";
import { requestRescheduleCode } from "./manage";
import { getDaySheet } from "./staff";
import { BASE_URL, createTestWorld, expectOk, FAR, h, hoursAfter, NOW, type TestWorld } from "./testing";

/**
 * The team's internal notes on an appointment (the owners' Website Fixes of 2026-11-30, item 8): "Only authorized
 * admins and staff should be able to add, view, edit, and delete internal notes. Notes should never be visible to
 * customers ... Internal notes should remain attached to the corresponding appointment, even if it is rescheduled ...
 * Each note should display the name of the staff member who added it, along with the date and time."
 */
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

/** A booking's id, by its reference. */
const idOf = async (ref: string) => (await world.db.select({ id: bookings.id }).from(bookings).where(eq(bookings.ref, ref)))[0].id;

describe("an appointment's internal notes", () => {
  it("are added, changed and deleted by the team, each with who wrote it and when, and who changed it", async () => {
    const booked = expectOk(await world.book({ date: FAR, notes: "Bringing a ring light." }));
    expect(await addNote(world.db, owner, booked.ref, "  Regular client: give her the corner mirror.\r\nShe pays at the desk.  ", NOW)).toEqual({ ok: true });
    const [note] = await notesOf(world.db, (await idOf(booked.ref)));
    expect(note).toMatchObject({ body: "Regular client: give her the corner mirror.\nShe pays at the desk.", authorName: "Olivia (owner@studio.test)", createdAt: NOW.toISOString(), editedAt: null });

    const later = hoursAfter(NOW, 2);
    expect(await editNote(world.db, owner, booked.ref, note.id, "Regular client: corner mirror.", later)).toEqual({ ok: true });
    expect((await notesOf(world.db, (await idOf(booked.ref))))[0]).toMatchObject({ body: "Regular client: corner mirror.", authorName: "Olivia (owner@studio.test)", editedAt: later.toISOString(), editedBy: "Olivia (owner@studio.test)" });

    // The appointment shows the client's words and the team's apart.
    const appointment = (await getAppointment(world.db, owner, booked.ref, NOW))!;
    expect(appointment.notes).toBe("Bringing a ring light.");
    expect(appointment.internalNotes.map((entry) => entry.body)).toEqual(["Regular client: corner mirror."]);

    expect(await deleteNote(world.db, owner, booked.ref, note.id)).toEqual({ ok: true });
    expect(await notesOf(world.db, (await idOf(booked.ref)))).toEqual([]);
  });

  it("refuse an empty note, a long one, and a note of another appointment", async () => {
    const one = expectOk(await world.book({ date: FAR }));
    const other = expectOk(await world.book({ date: FAR, startMinute: h(15) }));
    expect(await addNote(world.db, owner, one.ref, "   ", NOW)).toMatchObject({ ok: false });
    expect(await addNote(world.db, owner, one.ref, "x".repeat(2001), NOW)).toMatchObject({ ok: false });
    expectOk(await addNote(world.db, owner, one.ref, "Mine.", NOW));
    const [note] = await notesOf(world.db, (await idOf(one.ref)));
    expect(await editNote(world.db, owner, other.ref, note.id, "Changed through another.", NOW)).toMatchObject({ ok: false });
    expect(await deleteNote(world.db, owner, other.ref, note.id)).toMatchObject({ ok: false });
    expect(await notesOf(world.db, (await idOf(one.ref)))).toHaveLength(1);
  });

  it("are for an attendant only on a day they may see", async () => {
    const booked = expectOk(await world.book({ date: FAR }));
    expect(await addNote(world.db, attendant, booked.ref, "Hers.", NOW)).toMatchObject({ ok: false });
    await world.db.insert(staffShifts).values({ userId: attendant.id, day: FAR });
    expect(await addNote(world.db, attendant, booked.ref, "Hers.", NOW)).toEqual({ ok: true });
    const sheet = await getDaySheet(world.db, attendant, FAR);
    expect(sheet.ok && sheet.entries[0].internalNotes.map((note) => `${note.authorName}: ${note.body}`)).toEqual(["Ann (ann@studio.test): Hers."]);
  });

  it("are never the client's: not on their booking's page, and not in their emails", async () => {
    const booked = expectOk(await world.book({ date: FAR }));
    expectOk(await addNote(world.db, owner, booked.ref, "PRIVATE: asked for a discount twice.", NOW));
    const view = await getBookingByToken(world.db, booked.ref, booked.manageToken);
    expect(JSON.stringify(view)).not.toContain("PRIVATE");
    expect((await world.emails()).some((mail) => mail.body.includes("PRIVATE"))).toBe(false);
  });

  it("stay with the appointment when the client moves it with its reschedule code", async () => {
    const first = expectOk(await world.book({ date: FAR }));
    expectOk(await addNote(world.db, owner, first.ref, "Needs the freight elevator.", NOW));
    const released = expectOk(await requestRescheduleCode(world.db, first.ref, { kind: "token", token: first.manageToken }, world.manageDeps()));
    const moved = expectOk(await world.book({ date: FAR, startMinute: h(16), promoCode: released.code, paymentToken: undefined }));
    expect((await notesOf(world.db, (await idOf(moved.ref)))).map((note) => [note.body, note.authorName, note.createdAt])).toEqual([
      [`From ${first.ref}: Needs the freight elevator.`, "Olivia (owner@studio.test)", NOW.toISOString()],
    ]);
  });

  it("are what a staff member writes when booking for a client, the client's own notes left empty", async () => {
    const made = expectOk(
      await createAdminBooking(
        world.db,
        owner,
        { studioIds: [world.ids.blanche], date: FAR, startMinute: h(10), durationMinutes: 60, customer: { name: "Dana Diaz", email: "dana@example.com", phone: "407-555-0142" }, notes: "Booked by phone." },
        { now: NOW, baseUrl: BASE_URL },
      ),
    );
    const [row] = await world.db.select().from(bookings).where(eq(bookings.ref, made.ref));
    expect(row.notes).toBe("");
    expect((await notesOf(world.db, row.id)).map((note) => `${note.authorName}: ${note.body}`)).toEqual(["Olivia (owner@studio.test): Booked by phone."]);
  });
});

describe("migration 0095", () => {
  const statements = readFileSync(path.join(process.cwd(), "drizzle", "0095_booking_notes.sql"), "utf8").split("--> statement-breakpoint").slice(-2);

  it("makes a staff member's notes on a booking they made an internal note, and leaves a client's notes as they are", async () => {
    const theirs = expectOk(await world.book({ date: FAR, notes: "Client's own words." }));
    const ours = expectOk(await world.book({ date: FAR, startMinute: h(15), notes: "Booked by phone." }));
    await world.db.update(bookings).set({ madeBy: "OWNER@studio.test" }).where(eq(bookings.id, (await idOf(ours.ref))));
    for (const statement of statements) await world.db.execute(sql.raw(statement));
    const rows = await world.db.select().from(bookings);
    expect(rows.find((row) => row.ref === theirs.ref)!.notes).toBe("Client's own words.");
    expect(rows.find((row) => row.ref === ours.ref)!.notes).toBe("");
    const moved = await world.db.select().from(bookingNotes);
    expect(moved).toHaveLength(1);
    expect(moved[0]).toMatchObject({ bookingId: (await idOf(ours.ref)), body: "Booked by phone.", authorId: owner.id, authorName: "Olivia (OWNER@studio.test)" });
  });
});
