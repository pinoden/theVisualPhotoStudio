import { and, asc, eq, isNull } from "drizzle-orm";
import type { DbLike } from "@/db/client";
import { bookingAnswers, bookings } from "@/db/schema";
import { durationLabel } from "@/lib/domain/time";
import { acceptancesOf, acceptedText, initialedOf, type AcceptedText, type InitialedItem } from "./booking-forms";
import { formatRange } from "./tz";

/**
 * Everything a booking's client signed and answered at checkout, together (the owners' Website Fixes of 2026-11-30,
 * item 9: "the original agreement as presented to the customer during booking; the customer's initials next to each
 * applicable policy; all signed acknowledgments and intake form responses; customer's name and email address; date and
 * time of acceptance"). The words are the ones kept with the booking when it was made, so a later change of the
 * policies changes nothing here; nothing is kept apart for a cancelled, moved or refunded booking, so it stays readable.
 * For a caller that has made sure the booking is the viewer's to see.
 */
export interface SignedRecord {
  ref: string;
  customerName: string;
  customerEmail: string;
  /** "Studio Paris, 2 hours". */
  what: string;
  /** "Saturday, December 12, 2026, 10:00 AM - 12:00 PM". */
  when: string;
  /** When the client accepted, online; null for a booking the studio made. */
  acceptedAt: string | null;
  initialed: InitialedItem[];
  /** The answers to the questions (not the initialed statements). */
  answers: { label: string; answer: string }[];
  /** Each agreement and the policies, in the words read. One whose words are gone is left out. */
  documents: AcceptedText[];
}

export async function signedRecordOf(db: DbLike, ref: string, studios: string[], now: Date): Promise<SignedRecord | null> {
  const [booking] = await db.select().from(bookings).where(eq(bookings.ref, ref)).limit(1);
  if (!booking) return null;
  const [initialed, accepted, answers] = await Promise.all([
    initialedOf(db, [booking.id]),
    acceptancesOf(db, [booking.id]),
    db
      .select({ label: bookingAnswers.label, answer: bookingAnswers.answer })
      .from(bookingAnswers)
      .where(and(eq(bookingAnswers.bookingId, booking.id), isNull(bookingAnswers.initials)))
      .orderBy(asc(bookingAnswers.sortOrder)),
  ]);
  const documents: AcceptedText[] = [];
  for (const item of accepted.get(booking.id) ?? []) {
    const text = await acceptedText(db, booking.id, item.id, now);
    if (text) documents.push(text);
  }
  const range = formatRange(booking.startAt, booking.endAt);
  return {
    ref: booking.ref,
    customerName: booking.customerName,
    customerEmail: booking.customerEmail,
    what: `${studios.join(" + ")}, ${durationLabel(booking.durationMinutes)}`,
    when: `${range.day}, ${range.time}`,
    acceptedAt: booking.termsAcceptedAt ? booking.termsAcceptedAt.toISOString() : null,
    initialed: initialed.get(booking.id) ?? [],
    answers,
    documents,
  };
}
