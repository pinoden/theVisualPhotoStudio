import { and, eq } from "drizzle-orm";
import type { DbLike } from "@/db/client";
import { bookings, promoCodes } from "@/db/schema";
import { labelOf } from "@/lib/domain/labels";
import { releaseHolds } from "./holds";
import { BY_CUSTOMER, recordEvent } from "./history";

/**
 * A client's reschedule, the new time chosen first (the owners' answers of 2026-12-08, 15; question 175): the booking
 * they asked to move keeps its time until a booking paid with its reschedule code is confirmed, and is released then,
 * in the same transaction. Answers the id of the booking released, whose open payment link the caller withdraws, or
 * null when the code moves no booking that still stands (an ordinary code, or one whose booking was released already).
 */
export async function releaseOriginOf(
  tx: DbLike,
  promo: { id: string; releasesOrigin?: boolean; originBookingId?: string | null },
  moved: { id: string; ref: string },
  now: Date,
): Promise<string | null> {
  if (!promo.releasesOrigin || !promo.originBookingId) return null;
  // Once only: the first booking confirmed with the code releases the old one.
  const [code] = await tx
    .update(promoCodes)
    .set({ releasesOrigin: false })
    .where(and(eq(promoCodes.id, promo.id), eq(promoCodes.releasesOrigin, true)))
    .returning({ code: promoCodes.code });
  if (!code) return null;
  const [origin] = await tx.select().from(bookings).where(eq(bookings.id, promo.originBookingId)).for("update").limit(1);
  // Cancelled or ended meanwhile: there is nothing left to release.
  if (!origin || origin.status !== "confirmed") return null;
  await tx
    .update(bookings)
    .set({ status: "cancelled", cancelledAt: now, cancelReason: "rescheduled", endRequest: null, endRequestedAt: null })
    .where(eq(bookings.id, origin.id));
  await releaseHolds(tx, origin.id);
  await recordEvent(tx, {
    bookingId: origin.id,
    from: labelOf(origin),
    to: "cancelled",
    actor: BY_CUSTOMER,
    at: now,
    note: `Rescheduled to ${moved.ref}, booked with its reschedule code ${code.code}: released now that the new booking is confirmed`,
  });
  return origin.id;
}
