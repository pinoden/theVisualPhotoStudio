import { and, asc, eq, inArray } from "drizzle-orm";
import { bookingNotes, bookings } from "@/db/schema";
import type { DbLike } from "@/db/client";
import type { AuthUser } from "./auth";
import { canViewDay } from "./staff";
import { localDateOf } from "./tz";

/**
 * The team's internal notes on an appointment (the owners' Website Fixes of 2026-11-30, item 8): "Only authorized
 * admins and staff should be able to add, view, edit, and delete internal notes. Notes should never be visible to
 * customers ... Internal notes should remain attached to the corresponding appointment, even if it is rescheduled ...
 * Each note should display the name of the staff member who added it, along with the date and time."
 *
 * Whoever may open the appointment (an owner, a manager, an attendant on a day they see) may read, add, change and
 * delete them; a change says who made it and when. Nothing here is read by a client's page, an email or a receipt.
 * A move by the studio keeps the booking, so its notes stay; a booking made with the reschedule code of another gets
 * copies of that one's notes (`carryNotes`), each saying where it came from.
 */
export interface BookingNote {
  id: string;
  body: string;
  authorName: string;
  createdAt: string;
  editedAt: string | null;
  editedBy: string | null;
}

/** The longest note. */
export const NOTE_MAX = 2000;

export type NoteResult = { ok: true } | { ok: false; message: string };

const NOT_FOUND: NoteResult = { ok: false, message: "That appointment or note was not found." };

/** "Olivia (owner@studio.test)": how a note names its writer. */
export const writerName = (viewer: Pick<AuthUser, "name" | "email">) => (viewer.name.trim() ? `${viewer.name.trim()} (${viewer.email})` : viewer.email);

function cleanBody(body: string): string | NoteResult {
  const text = body.replace(/\r\n?/g, "\n").trim();
  if (!text) return { ok: false, message: "Write the note first." };
  if (text.length > NOTE_MAX) return { ok: false, message: `Please keep a note to ${NOTE_MAX.toLocaleString("en-US")} characters.` };
  return text;
}

/** The booking, when the viewer may open it. */
async function bookingFor(db: DbLike, viewer: AuthUser, ref: string): Promise<{ id: string } | null> {
  // As `isBookingRef` (bookings.ts, which imports this file).
  if (!/^VS-[0-9A-Z]{6}$/.test(ref)) return null;
  const [booking] = await db.select({ id: bookings.id, startAt: bookings.startAt }).from(bookings).where(eq(bookings.ref, ref)).limit(1);
  if (!booking || !(await canViewDay(db, viewer, localDateOf(booking.startAt)))) return null;
  return booking;
}

/** A booking's notes, oldest first. Only for a viewer who may open the appointment: the caller has checked. */
export async function notesOf(db: DbLike, bookingId: string): Promise<BookingNote[]> {
  const rows = await db.select().from(bookingNotes).where(eq(bookingNotes.bookingId, bookingId)).orderBy(asc(bookingNotes.createdAt), asc(bookingNotes.id));
  return rows.map((row) => ({
    id: row.id,
    body: row.body,
    authorName: row.authorName,
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt ? row.editedAt.toISOString() : null,
    editedBy: row.editedBy,
  }));
}

/** Each booking's notes: for the calendar's pop-up and the Day Sheet. */
export async function notesByBooking(db: DbLike, bookingIds: string[]): Promise<Map<string, BookingNote[]>> {
  const found = new Map<string, BookingNote[]>();
  if (bookingIds.length === 0) return found;
  const rows = await db.select().from(bookingNotes).where(inArray(bookingNotes.bookingId, bookingIds)).orderBy(asc(bookingNotes.createdAt), asc(bookingNotes.id));
  for (const row of rows) {
    const list = found.get(row.bookingId) ?? [];
    list.push({ id: row.id, body: row.body, authorName: row.authorName, createdAt: row.createdAt.toISOString(), editedAt: row.editedAt?.toISOString() ?? null, editedBy: row.editedBy });
    found.set(row.bookingId, list);
  }
  return found;
}

export async function addNote(db: DbLike, viewer: AuthUser, ref: string, body: string, now: Date): Promise<NoteResult> {
  const text = cleanBody(body);
  if (typeof text !== "string") return text;
  const booking = await bookingFor(db, viewer, ref);
  if (!booking) return NOT_FOUND;
  await db.insert(bookingNotes).values({ bookingId: booking.id, body: text, authorId: viewer.id, authorName: writerName(viewer), createdAt: now });
  return { ok: true };
}

export async function editNote(db: DbLike, viewer: AuthUser, ref: string, noteId: string, body: string, now: Date): Promise<NoteResult> {
  const text = cleanBody(body);
  if (typeof text !== "string") return text;
  const booking = await bookingFor(db, viewer, ref);
  if (!booking || !/^[0-9a-f-]{36}$/i.test(noteId)) return NOT_FOUND;
  const changed = await db
    .update(bookingNotes)
    .set({ body: text, editedAt: now, editedBy: writerName(viewer) })
    .where(and(eq(bookingNotes.id, noteId), eq(bookingNotes.bookingId, booking.id)))
    .returning({ id: bookingNotes.id });
  return changed.length > 0 ? { ok: true } : NOT_FOUND;
}

export async function deleteNote(db: DbLike, viewer: AuthUser, ref: string, noteId: string): Promise<NoteResult> {
  const booking = await bookingFor(db, viewer, ref);
  if (!booking || !/^[0-9a-f-]{36}$/i.test(noteId)) return NOT_FOUND;
  const gone = await db.delete(bookingNotes).where(and(eq(bookingNotes.id, noteId), eq(bookingNotes.bookingId, booking.id))).returning({ id: bookingNotes.id });
  return gone.length > 0 ? { ok: true } : NOT_FOUND;
}

/**
 * A booking made with the reschedule code of another (the client's own move) gets copies of that one's notes, with who
 * wrote each and when, and the old reference before each: the notes stay with the appointment "even if it is
 * rescheduled". Called in the transaction that writes the new booking.
 */
export async function carryNotes(tx: DbLike, fromBookingId: string, toBookingId: string): Promise<void> {
  const [from] = await tx.select({ ref: bookings.ref }).from(bookings).where(eq(bookings.id, fromBookingId)).limit(1);
  if (!from) return;
  const notes = await tx.select().from(bookingNotes).where(eq(bookingNotes.bookingId, fromBookingId)).orderBy(asc(bookingNotes.createdAt), asc(bookingNotes.id));
  if (notes.length === 0) return;
  await tx.insert(bookingNotes).values(
    notes.map((note) => ({
      bookingId: toBookingId,
      body: note.body.startsWith("From ") ? note.body : `From ${from.ref}: ${note.body}`,
      authorId: note.authorId,
      authorName: note.authorName,
      createdAt: note.createdAt,
      editedAt: note.editedAt,
      editedBy: note.editedBy,
    })),
  );
}
