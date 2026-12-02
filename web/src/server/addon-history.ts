import { and, asc, eq, inArray, notInArray } from "drizzle-orm";
import type { DbLike } from "@/db/client";
import { bookingAddons, bookings, studioHolds, studios } from "@/db/schema";
import { labelOf, type LabelKey } from "@/lib/domain/labels";

/** One appointment an add-on was booked with (the owners' Website Fixes of 2026-12-01, item 3). */
export interface AddonUse {
  ref: string;
  customerName: string;
  customerEmail: string;
  startAt: string;
  endAt: string;
  durationMinutes: number;
  /** The studios it holds, in the site's order. */
  studios: string[];
  quantity: number;
  /** What the add-on cost in it: the quantity at the price it was booked at. */
  amountCents: number;
  label: LabelKey;
}

/**
 * Every appointment that has the add-on, past and to come, soonest first; a checkout given up on is left out. The
 * owners', as the Add-ons page is: the caller checks.
 */
export async function addonHistory(db: DbLike, addonId: string): Promise<AddonUse[]> {
  if (!/^[0-9a-f-]{36}$/i.test(addonId)) return [];
  const rows = await db
    .select({
      id: bookings.id,
      ref: bookings.ref,
      customerName: bookings.customerName,
      customerEmail: bookings.customerEmail,
      startAt: bookings.startAt,
      endAt: bookings.endAt,
      durationMinutes: bookings.durationMinutes,
      status: bookings.status,
      label: bookings.label,
      quantity: bookingAddons.quantity,
      unitCents: bookingAddons.unitCents,
    })
    .from(bookingAddons)
    .innerJoin(bookings, eq(bookings.id, bookingAddons.bookingId))
    .where(and(eq(bookingAddons.addonId, addonId), notInArray(bookings.status, ["expired", "pending_payment"])))
    .orderBy(asc(bookings.startAt));
  if (rows.length === 0) return [];
  const held = await db
    .select({ bookingId: studioHolds.bookingId, name: studios.name, order: studios.sortOrder })
    .from(studioHolds)
    .innerJoin(studios, eq(studios.id, studioHolds.studioId))
    .where(inArray(studioHolds.bookingId, rows.map((row) => row.id)))
    .orderBy(asc(studios.sortOrder));
  return rows.map((row) => ({
    ref: row.ref,
    customerName: row.customerName,
    customerEmail: row.customerEmail,
    startAt: row.startAt.toISOString(),
    endAt: row.endAt.toISOString(),
    durationMinutes: row.durationMinutes,
    studios: [...new Set(held.filter((hold) => hold.bookingId === row.id).map((hold) => hold.name))],
    quantity: row.quantity,
    amountCents: row.quantity * row.unitCents,
    label: labelOf(row),
  }));
}
