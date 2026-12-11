import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { addons, bookingAddons, bookings, studioHolds } from "@/db/schema";
import type { Db, DbLike } from "@/db/client";
import { formatCents } from "@/lib/domain/pricing";
import { specsOf, type EquipmentCategory } from "@/lib/equipment";
import { loadCatalog } from "./catalog";
import { isBookingRef } from "@/lib/booking-ref";
import { changeAddonsAs, type CardStep, type EditResult } from "./edit-booking";
import { ownerEquipmentChangedNotice, queueEmail } from "./email";
import { BY_CUSTOMER } from "./history";
import { mayAct, type Actor } from "./manage";
import type { Picture } from "./media";
import { chargesCentsByBooking, owedCents } from "./money";
import { propsFree } from "./props";
import { pendingRescheduleCodeOf } from "./promos";
import { RESERVE_HOURS } from "./payments";
import { takeReserved } from "./reserved";
import { withdrawClientLink, type PayLinkDeps } from "./pay-links";
import type { OwnerNotice } from "./refund-owed";
import { formatInstant } from "./tz";

/**
 * Equipment reserved by the client after booking, from their booking's page (the owners' request of 2026-12-03,
 * question 155, part 2: "Clients should be able to reserve additional equipment after completing their studio booking
 * through their appointment management page"). How, the builder's reading (ProjectLibrary.md, question 155's entry):
 *
 * - Until the appointment starts; after that the studio's team changes it (`changeAddons`). Not for a booking that
 *   cannot have its add-ons changed at all (a photography session, one paid with membership hours, one with extra
 *   charges, one whose cancellation waits for the card processor: `whyNotEditable` in edit-booking.ts).
 * - Only complimentary and premium equipment the booking's studios can have; its other add-ons stay as they are.
 * - Complimentary equipment is reserved at once. Premium equipment is reserved only once it is paid, by card, in the same
 *   step (question 171, the owners' answer of 2026-12-08: "Equipment should only be reserved once payment is received.
 *   Availability should be checked again before payment is completed."): the page first asks what the change costs,
 *   then the client pays that by card, and the server checks again that the equipment is free, and locks it, before the
 *   card is charged (`CardStep` in edit-booking.ts). What the booking owed before (a payment link, or at the studio)
 *   stays as it was: "Pay now" opens a payment link for it.
 * - Equipment that was paid for is not taken off online: that would be a refund, which the studio gives. Equipment
 *   still to be paid for, and complimentary equipment, can be.
 * - Each change is checked against what is free at the booking's time (with the turnaround, `props.ts`), written in
 *   the booking's history, emailed to the client as any change is, and told to the studio's team.
 */

export interface ClientEquipmentItem {
  id: string;
  name: string;
  category: Exclude<EquipmentCategory, "included">;
  priceCents: number;
  specs: string;
  description: string;
  picture: Picture | null;
  /** How many this booking holds now. */
  reserved: number;
  /** The most this booking can hold: what is free at its time, its own included, and what one booking may take. */
  most: number;
  /** Whether it holds some that were paid for, which only the studio takes off. */
  paidFor: boolean;
}

export interface ClientEquipment {
  items: ClientEquipmentItem[];
  /** Null when the client can change it now; otherwise why not, in a sentence. */
  blocked: string | null;
}

type BookingRow = typeof bookings.$inferSelect;

const RESERVABLE: ReadonlySet<string> = new Set(["complimentary", "premium"]);

/** Why the client cannot change this booking's equipment now, or null when they can. The edit checks again, in full. */
/**
 * Why the client cannot change the equipment now, or null. A booking with a reschedule code asked for is being moved:
 * equipment paid on it would be charged again on the new booking, which the code's link brings it to, and stay paid on
 * the one released (the tester's pass A of 2026-12-11, F2).
 */
async function blockedText(db: DbLike, booking: BookingRow, now: Date): Promise<string | null> {
  if (booking.status !== "confirmed") return "Only a confirmed booking's equipment can be changed.";
  if (await pendingRescheduleCodeOf(db, booking.id)) {
    return "You asked to reschedule this booking: choose its equipment when you book your new time, and the equipment reserved here goes with it.";
  }
  if (now.getTime() >= booking.startAt.getTime()) return "Your appointment has started: the studio's team can change its equipment for you.";
  if (booking.endRequest) return "Your cancellation is being finished, so the equipment cannot be changed.";
  if (booking.membershipMinutes > 0) return "This booking was paid with membership hours: please contact the studio to change its equipment.";
  return null;
}

async function bookingFor(db: DbLike, ref: string, actor: Actor): Promise<BookingRow | null> {
  if (!isBookingRef(ref)) return null;
  const [booking] = await db.select().from(bookings).where(eq(bookings.ref, ref)).limit(1);
  return booking && mayAct(booking, actor) ? booking : null;
}

/** The equipment a booking can reserve, with what it holds and how many more are free: for the client's booking page. */
/**
 * What a booking still owes of its price, its extra charges (a move's fee, overtime, damage) left out: what tells
 * whether its equipment is paid for. Money received pays the price first (question 48), so an extra charge owed leaves
 * equipment already paid for paid (the tester's pass B of 2026-12-11, D3, on the client's side; the owner, 2026-12-11:
 * "fix that as well").
 */
async function priceOwedCents(db: DbLike, booking: { id: string; totalCents: number; status: string }, now: Date): Promise<number> {
  const owed = await owedCents(db, booking, now);
  const charges = (await chargesCentsByBooking(db, [booking.id])).get(booking.id) ?? 0;
  return Math.max(0, owed - charges);
}

export async function getClientEquipment(db: DbLike, ref: string, actor: Actor, now: Date): Promise<ClientEquipment | null> {
  const booking = await bookingFor(db, ref, actor);
  if (!booking || booking.status !== "confirmed" || booking.photographerId !== null) return null;
  const [catalog, held, kept, free] = await Promise.all([
    loadCatalog(db),
    db.select({ studioId: studioHolds.studioId }).from(studioHolds).where(eq(studioHolds.bookingId, booking.id)),
    db.select().from(bookingAddons).where(eq(bookingAddons.bookingId, booking.id)),
    propsFree(db, booking.startAt, booking.endAt),
  ]);
  const studioIds = held.map((hold) => hold.studioId);
  const owed = await priceOwedCents(db, booking, now);
  const offered = catalog.addons.filter((addon) => addon.category && RESERVABLE.has(addon.category) && (addon.studioId === null || studioIds.includes(addon.studioId)));
  if (offered.length === 0) return null;
  const items = offered.map((addon): ClientEquipmentItem => {
    const own = kept.find((row) => row.addonId === addon.id);
    const reserved = own?.quantity ?? 0;
    const freeNow = (free.free[addon.id] ?? addon.maxQuantity) + reserved;
    return {
      id: addon.id,
      name: addon.name,
      category: addon.category as ClientEquipmentItem["category"],
      // What it holds costs what it was reserved at; more of it, today's price (as `changeAddons` prices it).
      priceCents: own ? own.unitCents : addon.priceCents,
      specs: specsOf(addon),
      description: addon.description,
      picture: addon.picture,
      reserved,
      most: Math.max(reserved, Math.min(addon.maxQuantity, freeNow)),
      paidFor: own !== undefined && own.unitCents > 0 && owed < own.unitCents,
    };
  });
  return { items, blocked: await blockedText(db, booking, now) };
}

export type ClientEquipmentResult =
  | { ok: true; message: string; owedCents: number }
  /** `payCents`: the change is paid by card first, that much; nothing was changed. */
  | { ok: false; message: string; payCents?: number };

/** The client's card, to pay a change with: its one-time token, and the amount they were shown. */
export interface EquipmentCard {
  token: string;
  expectCents: number;
}

/** The same card token makes the same request to the processor, so that a press sent again charges once. */
function idempotencyKeyOf(bookingId: string, token: string): string {
  return `eq-${createHash("sha256").update(`${bookingId}:${token}`).digest("hex").slice(0, 40)}`;
}

/** "Projector × 2 ($20)"; "none". */
function equipmentText(rows: { name: string; quantity: number; unitCents: number }[]): string {
  if (rows.length === 0) return "none";
  return rows.map((row) => `${row.name}${row.quantity > 1 ? ` × ${row.quantity}` : ""}${row.unitCents > 0 ? ` (${formatCents(row.unitCents * row.quantity)})` : ""}`).join(", ");
}

/**
 * Reserve what the client chose, in place of the equipment the booking holds (`wanted`: each item and how many, 0 to
 * take it off). The booking's other add-ons stay as they are. The studio's team is told.
 */
export async function reserveClientEquipment(
  db: Db,
  ref: string,
  actor: Actor,
  wanted: { addonId: string; quantity: number }[],
  deps: PayLinkDeps,
  /** The card that pays the change, once the client was shown what it costs. Without it, a change that costs more is not made. */
  card?: EquipmentCard,
): Promise<ClientEquipmentResult> {
  const now = deps.now;
  const notice: OwnerNotice = { ownerEmail: deps.ownerEmail ?? null, baseUrl: deps.baseUrl };
  const booking = await bookingFor(db, ref, actor);
  if (!booking) return { ok: false, message: "Booking not found." };
  const blocked = await blockedText(db, booking, now);
  if (blocked) return { ok: false, message: blocked };
  const choices = await getClientEquipment(db, ref, actor, now);
  if (!choices) return { ok: false, message: "This booking has no equipment to reserve." };

  const chosen = new Map<string, number>();
  for (const entry of wanted) {
    if (!Number.isInteger(entry.quantity) || entry.quantity < 0) return { ok: false, message: "Choose how many of each." };
    if (!choices.items.some((item) => item.id === entry.addonId)) return { ok: false, message: "That equipment is not offered with this booking." };
    chosen.set(entry.addonId, entry.quantity);
  }
  const after = choices.items.map((item) => ({ ...item, quantity: chosen.get(item.id) ?? item.reserved }));
  if (after.every((item) => item.quantity === item.reserved)) return { ok: false, message: "Nothing was changed." };
  const tooMany = after.find((item) => item.quantity > item.most);
  if (tooMany) {
    return {
      ok: false,
      message: tooMany.most === 0 ? `${tooMany.name} is already reserved at your time.` : `Only ${tooMany.most} ${tooMany.name} can be reserved at your time.`,
    };
  }
  // What was paid for stays: taking it off would be a refund, which the studio gives.
  const owed = await priceOwedCents(db, booking, now);
  const lessCents = after.reduce((sum, item) => sum + Math.max(0, item.reserved - item.quantity) * item.priceCents, 0);
  const moreCents = after.reduce((sum, item) => sum + Math.max(0, item.quantity - item.reserved) * item.priceCents, 0);
  if (lessCents > owed + moreCents) {
    return { ok: false, message: "Equipment you have paid for cannot be taken off here: please contact the studio, and we will see to it." };
  }

  // A link the client opened with "Pay now" asks for what the booking owed before: it is withdrawn before the price
  // goes down, so that it cannot take more than the booking owes (the tester's pass of 2026-12-05).
  if (lessCents > moreCents) {
    const earlier = await withdrawClientLink(db, booking.id, deps);
    if (earlier === "paid") return { ok: false, message: "Your payment was just received: please look at your booking again." };
    if (earlier === "unanswered") return { ok: false, message: "Your booking's payment link could not be checked just now. Please try again later, or contact the studio." };
  }

  // Its add-ons as they are, but the equipment as chosen.
  const kept = await db
    .select({ addonId: bookingAddons.addonId, quantity: bookingAddons.quantity, category: addons.category })
    .from(bookingAddons)
    .leftJoin(addons, eq(addons.id, bookingAddons.addonId))
    .where(eq(bookingAddons.bookingId, booking.id));
  const others = kept.filter((row) => !(row.category && RESERVABLE.has(row.category) && choices.items.some((item) => item.id === row.addonId)));
  const addonsNow = [
    ...others.map((row) => ({ addonId: row.addonId, quantity: row.quantity })),
    ...after.filter((item) => item.quantity > 0).map((item) => ({ addonId: item.id, quantity: item.quantity })),
  ];
  const editor = { email: BY_CUSTOMER, mode: "client" as const };
  if (!card) {
    // What the change costs by card: shown to the client first, and nothing is reserved until it is paid.
    const quoted = await changeAddonsAs(db, editor, ref, addonsNow, now, notice, { quoteOnly: true });
    if (!quoted.ok) return quoted;
    if (quoted.cardCents > 0) {
      return {
        ok: false,
        payCents: quoted.cardCents,
        message: `Premium equipment is reserved once it is paid: ${formatCents(quoted.cardCents)} by card. It is checked again that it is free just before your card is charged.`,
      };
    }
  }
  const provider = deps.payments;
  const step: CardStep = {
    expectCents: card?.expectCents ?? 0,
    async reserve(amountCents) {
      if (!card || !provider) return { ok: false, message: "Online payment is not available right now, so premium equipment cannot be reserved here. Please contact the studio." };
      const charge = await provider.charge({
        amountCents,
        token: card.token,
        customerInitiated: true,
        idempotencyKey: idempotencyKeyOf(booking.id, card.token),
        reference: booking.ref,
        note: `${booking.ref} equipment, ${booking.customerName}`,
        buyerEmail: booking.customerEmail,
        reserve: true,
      });
      if (charge.ok) return { ok: true, provider: provider.name, providerPaymentId: charge.paymentId };
      return {
        ok: false,
        message: charge.unknown
          ? `${charge.message} Nothing was reserved, and your card was not charged. If an amount appears as held on your card, it is released by itself within ${RESERVE_HOURS} hours.`
          : `Payment failed: ${charge.message} Nothing was reserved, and your card was not charged.`,
      };
    },
    giveBack: (providerPaymentId) => provider!.release(providerPaymentId),
  };
  const result: EditResult = await changeAddonsAs(db, editor, ref, addonsNow, now, notice, step);
  if (!result.ok) return result;
  // Paid: the amount reserved is taken now. Should that not go through, the scheduled task tries again while the booking stands.
  if (result.reserved && provider) {
    await takeReserved(
      db,
      { id: result.reserved.paymentId, providerPaymentId: result.reserved.providerPaymentId, amountCents: result.reserved.amountCents, error: null, ref: booking.ref, customer: booking.customerName, createdAt: now },
      { now, payments: provider, ownerEmail: notice.ownerEmail },
    );
  }

  const priceWords =
    result.nowCents === result.wasCents
      ? "The price is the same."
      : result.nowCents > result.wasCents
        ? `The price is ${formatCents(result.nowCents - result.wasCents)} more.`
        : `The price is ${formatCents(result.wasCents - result.nowCents)} less.`;
  const paidWords = result.cardCents > 0 ? ` ${formatCents(result.cardCents)} was paid by card.` : "";
  const owedWords = result.owedCents > 0 ? ` The booking owes ${formatCents(result.owedCents)}.` : "";
  if (notice.ownerEmail) {
    await queueEmail(
      db,
      ownerEquipmentChangedNotice({
        to: notice.ownerEmail,
        ref: booking.ref,
        customer: booking.customerName,
        when: formatInstant(booking.startAt),
        before: equipmentText(choices.items.filter((item) => item.reserved > 0).map((item) => ({ name: item.name, quantity: item.reserved, unitCents: item.priceCents }))),
        after: equipmentText(after.filter((item) => item.quantity > 0).map((item) => ({ name: item.name, quantity: item.quantity, unitCents: item.priceCents }))),
        money: `${priceWords}${paidWords}${owedWords}`,
        appointmentUrl: `${notice.baseUrl.replace(/\/$/, "")}/admin/appointments/${booking.ref}`,
      }),
    );
  }
  return {
    ok: true,
    owedCents: result.owedCents,
    message: `Your equipment is ${result.cardCents > 0 ? "paid for and reserved" : "saved"}. ${priceWords}${paidWords}${result.owedCents > 0 ? ` Your booking still owes ${formatCents(result.owedCents)}: pay it now below, or at the studio.` : ""}`,
  };
}
