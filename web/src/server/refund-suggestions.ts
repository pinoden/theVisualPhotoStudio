import { asc, eq, sql } from "drizzle-orm";
import { bookings } from "@/db/schema";
import type { DbLike } from "@/db/client";
import { ownerRefundReviewNotice, queueEmail } from "./email";

/**
 * Leave a refund the policies give for an owner to make (the owners' answers of 2026-12-08, 20: "all refunds manual";
 * question 178): added to what the booking already waits for, with why. Listed under Overview → Refunds → Action
 * required (`listRefundSuggestions` in admin.ts), and the owners are emailed.
 */
export async function suggestRefund(
  tx: DbLike,
  booking: { id: string; ref: string; customerName: string },
  cents: number,
  why: string,
  deps: { now: Date; ownerEmail?: string | null; baseUrl?: string },
): Promise<void> {
  if (cents <= 0) return;
  await tx
    .update(bookings)
    .set({
      refundSuggestedCents: sql`${bookings.refundSuggestedCents} + ${cents}`,
      refundSuggestedNote: sql`case when ${bookings.refundSuggestedNote} = '' then ${why} else ${bookings.refundSuggestedNote} || ' ' || ${why} end`,
      refundSuggestedAt: deps.now,
    })
    .where(eq(bookings.id, booking.id));
  if (deps.ownerEmail) {
    await queueEmail(
      tx,
      ownerRefundReviewNotice({ to: deps.ownerEmail, ref: booking.ref, customer: booking.customerName, cents, why, overviewUrl: `${(deps.baseUrl ?? "").replace(/\/$/, "")}/admin#refunds` }),
    );
  }
}


/** Take a booking's suggested refund away: an owner refunded it, refunded something else, or decided not to. */
export async function clearRefundSuggestion(tx: DbLike, bookingId: string): Promise<{ cents: number; note: string } | null> {
  const [before] = await tx
    .select({ cents: bookings.refundSuggestedCents, note: bookings.refundSuggestedNote })
    .from(bookings)
    .where(eq(bookings.id, bookingId))
    .limit(1);
  if (!before || before.cents <= 0) return null;
  await tx.update(bookings).set({ refundSuggestedCents: 0, refundSuggestedNote: "", refundSuggestedAt: null }).where(eq(bookings.id, bookingId));
  return before;
}

export interface RefundSuggestion {
  ref: string;
  customerName: string;
  startAt: Date;
  status: string;
  cents: number;
  note: string;
  suggestedAt: Date | null;
}

/** Every refund waiting for an owner, oldest first: Overview → Refunds → Action required. */
export async function listRefundSuggestions(db: DbLike): Promise<RefundSuggestion[]> {
  return db
    .select({
      ref: bookings.ref,
      customerName: bookings.customerName,
      startAt: bookings.startAt,
      status: bookings.status,
      cents: bookings.refundSuggestedCents,
      note: bookings.refundSuggestedNote,
      suggestedAt: bookings.refundSuggestedAt,
    })
    .from(bookings)
    .where(sql`${bookings.refundSuggestedCents} > 0`)
    .orderBy(asc(bookings.refundSuggestedAt));
}
