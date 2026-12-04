import { and, asc, eq, gt, inArray, isNotNull, lt } from "drizzle-orm";
import type { Db, DbLike } from "@/db/client";
import { addons, bookingAddons, bookings, studioHolds, studios } from "@/db/schema";
import type { IsoDate } from "@/lib/domain/time";
import type { EquipmentCategory } from "@/lib/equipment";
import type { AuthUser } from "./auth";
import { loadSettings } from "./settings";
import { dayBoundsUtc } from "./tz";

/**
 * The equipment inventory (the owners' request of 2026-12-03, questions 155 and 156). Equipment is an add-on with a
 * category (`addons.category`), so it is chosen, priced, held and refunded as the add-ons are: a booking's add-ons hold
 * what it reserved, `src/server/props.ts` keeps overlapping bookings of every studio from holding more than there are
 * (with the turnaround between them), and the booking's total includes it. Here: copying an item, and the equipment
 * calendar.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type DuplicateResult = { ok: true; id: string; slug: string; name: string } | { ok: false; message: string };

/**
 * Copy an item, as "<name> (copy)", with everything but its picture and days away. The copy is not offered until an
 * owner offers it, so a client never sees two of the same while it is being changed.
 */
export async function duplicateEquipment(db: Db, viewer: AuthUser, addonId: string): Promise<DuplicateResult> {
  if (viewer.role !== "owner") return { ok: false, message: "Only an owner can change the equipment." };
  if (!UUID.test(addonId)) return { ok: false, message: "That item was not found." };
  return db.transaction(async (tx): Promise<DuplicateResult> => {
    const [item] = await tx.select().from(addons).where(eq(addons.id, addonId)).limit(1);
    if (!item) return { ok: false, message: "That item was not found." };
    const existing = await tx.select({ slug: addons.slug, sortOrder: addons.sortOrder }).from(addons);
    const name = `${item.name} (copy)`.slice(0, 80);
    let slug = `${item.slug}-copy`;
    for (let n = 2; existing.some((row) => row.slug === slug); n++) slug = `${item.slug}-copy-${n}`;
    const [row] = await tx
      .insert(addons)
      .values({
        slug,
        name,
        description: item.description,
        priceCents: item.priceCents,
        studioId: item.studioId,
        maxQuantity: item.maxQuantity,
        stock: item.stock,
        kind: item.kind,
        sortOrder: Math.max(...existing.map((entry) => entry.sortOrder)) + 1,
        active: false,
        category: item.category,
        brandModel: item.brandModel,
        dimensions: item.dimensions,
        groupName: item.groupName,
      })
      .returning({ id: addons.id });
    return { ok: true, id: row.id, slug, name };
  });
}

export interface EquipmentReservation {
  ref: string;
  customerName: string;
  /** The booking's studios, by name. */
  studios: string[];
  startAt: string;
  endAt: string;
  quantity: number;
  status: string;
}

export interface EquipmentDayItem {
  id: string;
  name: string;
  category: EquipmentCategory | null;
  stock: number;
  active: boolean;
  /** Away that day (at the repairer's, lent out). */
  away: boolean;
  reservations: EquipmentReservation[];
  /** The most held at one moment of the day, the turnaround counted. */
  busiest: number;
}

/** The bookings that hold what they reserved: those confirmed, and those being paid for (as props.ts). */
const HOLDING = ["confirmed", "pending_payment"] as const;

/**
 * The equipment calendar's day (question 155, item 7): every piece of equipment and every prop that is counted (has a
 * number), with the bookings that hold it that day, their studios and times, and how many are left at the busiest
 * moment. Included equipment is not counted, so it is not here.
 */
export async function equipmentDay(db: DbLike, day: IsoDate): Promise<EquipmentDayItem[]> {
  const items = await db
    .select({ id: addons.id, name: addons.name, category: addons.category, stock: addons.stock, active: addons.active, awayFrom: addons.awayFrom, awayTo: addons.awayTo })
    .from(addons)
    .where(isNotNull(addons.stock))
    .orderBy(asc(addons.sortOrder), asc(addons.name));
  if (items.length === 0) return [];
  const { start: from, end: to } = dayBoundsUtc(day);
  const rows = await db
    .select({
      addonId: bookingAddons.addonId,
      bookingId: bookings.id,
      ref: bookings.ref,
      customerName: bookings.customerName,
      startAt: bookings.startAt,
      endAt: bookings.endAt,
      quantity: bookingAddons.quantity,
      status: bookings.status,
    })
    .from(bookingAddons)
    .innerJoin(bookings, eq(bookings.id, bookingAddons.bookingId))
    .where(
      and(
        inArray(
          bookingAddons.addonId,
          items.map((item) => item.id),
        ),
        inArray(bookings.status, [...HOLDING]),
        lt(bookings.startAt, to),
        gt(bookings.endAt, from),
      ),
    )
    .orderBy(asc(bookings.startAt));
  const bookingIds = [...new Set(rows.map((row) => row.bookingId))];
  const held =
    bookingIds.length === 0
      ? []
      : await db
          .select({ bookingId: studioHolds.bookingId, name: studios.name })
          .from(studioHolds)
          .innerJoin(studios, eq(studios.id, studioHolds.studioId))
          .where(inArray(studioHolds.bookingId, bookingIds))
          .orderBy(asc(studios.sortOrder));
  const turnaroundMs = (await loadSettings(db)).equipmentTurnaroundMinutes * 60_000;

  return items.map((item) => {
    const mine = rows.filter((row) => row.addonId === item.id);
    // The busiest moment: at each start, what the bookings around it hold, the turnaround counted on both sides
    // (equipment only: props keep none, as props.ts).
    const turnaround = item.category ? turnaroundMs : 0;
    let busiest = 0;
    for (const row of mine) {
      const at = row.startAt.getTime();
      const together = mine
        .filter((other) => other.startAt.getTime() - turnaround <= at && other.endAt.getTime() + turnaround > at)
        .reduce((sum, other) => sum + other.quantity, 0);
      busiest = Math.max(busiest, together);
    }
    return {
      id: item.id,
      name: item.name,
      category: item.category,
      stock: item.stock!,
      active: item.active,
      away: item.awayFrom !== null && item.awayTo !== null && item.awayFrom <= day && item.awayTo >= day,
      busiest,
      reservations: mine.map((row) => ({
        ref: row.ref,
        customerName: row.customerName,
        studios: [...new Set(held.filter((hold) => hold.bookingId === row.bookingId).map((hold) => hold.name))],
        startAt: row.startAt.toISOString(),
        endAt: row.endAt.toISOString(),
        quantity: row.quantity,
        status: row.status,
      })),
    };
  });
}
