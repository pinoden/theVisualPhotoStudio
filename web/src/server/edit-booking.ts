import { eq, sql } from "drizzle-orm";
import { worksInAdmin } from "@/lib/abilities";
import { bookingAddons, bookings, payments, promoCodes, studioHolds } from "@/db/schema";
import { PG_EXCLUSION_VIOLATION, pgErrorCode, together, type Db, type DbLike } from "@/db/client";
import { dayTypeFor, extraGuestsFor, studioCombinationError } from "@/lib/catalog-view";
import { isStartFree } from "@/lib/domain/availability";
import { formatCents, PricingError, PROMO_MISFIT_TEXT, quote, taxRuleOf, unpriced, type PromoDef, type Quote } from "@/lib/domain/pricing";
import { labelOf } from "@/lib/domain/labels";
import { durationLabel } from "@/lib/domain/time";
import type { AuthUser } from "./auth";
import { loadDayAvailability } from "./availability";
import { conflictsAt, loadOverrideDay, overlapping, overrideRefusal, type Conflict } from "./override";
import { isBookingRef } from "@/lib/booking-ref";
import { loadCatalog, type Catalog } from "./catalog";
import { bookingChangedEmail, queueEmail } from "./email";
import { recordEvent } from "./history";
import { hasVisitCharges } from "./charges";
import { creditLeftCentsByBooking, owedCents } from "./money";
import { addBackToCode, creditName, type PromoSource } from "./promos";
import { propsProblem } from "./props";
import { openLinkBlocks } from "./pay-links";
import { noticeRefundOwed, type OwnerNotice } from "./refund-owed";
import { totalBeforeCredit } from "./reprice";
import { formatInstant, localDateOf, localMinuteOn, localToUtc } from "./tz";

/**
 * A booking's studios, length, guests and add-ons changed by an owner (the owner's admin brief of 2026-11-22, item 5,
 * "Edit"; the owner's answer of 2026-11-23: "Editing price is for owner only"; question 75 in ProjectLibrary.md).
 *
 * The booking keeps its day and start, and is priced again as a move to a day of the other kind is (reprice.ts): today's
 * price list for its studios and length, the add-ons it kept at the prices they were booked at and new ones at today's,
 * a percent code taking its percentage again, credit paying what it paid up to the new price and what the new price no
 * longer needs going back on its code. What it owes then, or was paid beyond its new price, is settled as after a move:
 * a payment at the studio or a payment link, or a refund (the appointment's page). The time must be free in every studio
 * it holds now, inside their hours, with the gap after it, and its props free, unless the owner passes over what is in
 * the way, having read it in a pop-up (question 79; src/server/override.ts).
 */
export interface EditInput {
  studioIds: string[];
  durationMinutes: number;
  addons: { addonId: string; quantity: number }[];
  /** The owner's override (question 79): the keys of what the change passes over, read in the pop-up. Null: none. */
  override?: string[] | null;
}

export type EditResult =
  | {
      ok: true;
      /** The total before and after, as the client reads it: after discounts, before credit. */
      wasCents: number;
      nowCents: number;
      /** After the change: what the booking still owes, and what it was paid beyond its new price. */
      owedCents: number;
      creditLeftCents: number;
      codeBack: { code: string; cents: number } | null;
      /**
       * With a card (`CardStep`): what this change makes the booking owe, which the card pays. With `quoteOnly`, nothing
       * was changed and this is what it would be; otherwise it was reserved on the card (`reserved`), to be taken now.
       */
      cardCents: number;
      quoted?: true;
      reserved?: { paymentId: string; providerPaymentId: string; amountCents: number };
    }
  | { ok: false; message: string };

/**
 * A change paid by card in the same step (question 171, the owners' answer of 2026-12-08: "Equipment should only be
 * reserved once payment is received. Availability should be checked again before payment is completed."): what the
 * change makes the booking owe is reserved on the client's card inside the change's transaction, after what it takes
 * was checked free and locked, and the change is written only once the card has accepted it. The amount is taken right
 * after (`takeReserved`), as at checkout. Nothing the card refuses is reserved.
 */
export interface CardStep {
  /** Only work out what the change would cost by card: nothing is changed or charged. */
  quoteOnly?: boolean;
  /** What the client was shown they would pay: another amount refuses the change, and nothing is charged. */
  expectCents?: number;
  /** Reserve `amountCents` on the client's card. Not called when the change costs nothing more. */
  reserve?: (amountCents: number) => Promise<{ ok: true; provider: string; providerPaymentId: string } | { ok: false; message: string }>;
  /** Give back what `reserve` reserved, when the change could not be written after all. */
  giveBack?: (providerPaymentId: string) => Promise<unknown>;
}

type BookingRow = typeof bookings.$inferSelect;

const refuse = (message: string): EditResult => ({ ok: false, message });

/** "Studio Paris + Studio Dayglow, 2 hours, Extra guest × 2": what a booking holds, in the history and the email. */
function whatText(catalog: Catalog, studioIds: string[], minutes: number, addons: { name: string; quantity: number }[]): string {
  const names = catalog.studios.filter((studio) => studioIds.includes(studio.id)).map((studio) => studio.name);
  const extras = addons.map((addon) => (addon.quantity > 1 ? `${addon.name} × ${addon.quantity}` : addon.name));
  return [names.join(" + ") || "A studio taken off the site", durationLabel(minutes), ...extras].join(", ");
}

/**
 * Only a booking's add-ons and extra guests changed, at the prices offered (the owners' Website Fixes of 2026-12-01,
 * item 3: "add or remove add-ons directly from the appointment pop-up window, regardless of whether the appointment is
 * upcoming or already in progress"): by the owners and by staff, who run the bookings, before the appointment ends.
 * The studios and length stay, so does their price; the props are checked for the whole appointment, and what it then
 * owes is taken at the studio or by a payment link, as after any change.
 */
export async function changeAddons(db: Db, viewer: AuthUser, ref: string, addons: EditInput["addons"], now: Date, notice?: OwnerNotice): Promise<EditResult> {
  if (!worksInAdmin(viewer.role)) return refuse("Booking not found.");
  return changeAddonsAs(db, { email: viewer.email, mode: "addons" }, ref, addons, now, notice);
}

/**
 * Who changes a booking, and so what may be changed: an owner anything (`owner`), the owners and staff its add-ons until
 * it ends (`addons`), its client its add-ons until it starts (`client`; question 155, src/server/client-equipment.ts,
 * which checks the client and what they may change first).
 */
export interface Editor {
  /** Who it was, in the history: an address, or `customer` for the client. */
  email: string;
  mode: "owner" | "addons" | "client";
}

/** Only a booking's add-ons, by `editor`: its studios and length as they are. */
export async function changeAddonsAs(db: Db, editor: Editor, ref: string, addons: EditInput["addons"], now: Date, notice?: OwnerNotice, card?: CardStep): Promise<EditResult> {
  if (!isBookingRef(ref)) return refuse("Booking not found.");
  const [found] = await db.select().from(bookings).where(eq(bookings.ref, ref)).limit(1);
  if (!found) return refuse("Booking not found.");
  const held = await db.select({ studioId: studioHolds.studioId }).from(studioHolds).where(eq(studioHolds.bookingId, found.id));
  return applyEdit(db, editor, ref, { studioIds: [...new Set(held.map((hold) => hold.studioId))], durationMinutes: found.durationMinutes, addons }, now, notice, card);
}

export async function editBooking(db: Db, viewer: AuthUser, ref: string, input: EditInput, now: Date, notice?: OwnerNotice): Promise<EditResult> {
  if (viewer.role !== "owner") return refuse("Only an owner can change a booking's studios, length, guests or add-ons: it changes its price.");
  return applyEdit(db, { email: viewer.email, mode: "owner" }, ref, input, now, notice);
}

async function applyEdit(db: Db, editor: Editor, ref: string, input: EditInput, now: Date, notice?: OwnerNotice, card?: CardStep): Promise<EditResult> {
  const addonsOnly = editor.mode !== "owner";
  if (!isBookingRef(ref)) return refuse("Booking not found.");
  const [found] = await db.select().from(bookings).where(eq(bookings.ref, ref)).limit(1);
  if (!found) return refuse("Booking not found.");
  const problem = await whyNotEditable(db, found, now, editor.mode);
  if (problem) return refuse(problem);

  const catalog = await loadCatalog(db);
  const studioIds = [...new Set(input.studioIds)];
  if (studioIds.length === 0) return refuse("Choose at least one studio.");
  if (!studioIds.every((id) => catalog.studios.some((studio) => studio.id === id))) return refuse("Choose studios on the site.");
  const combination = studioCombinationError(catalog.studios, studioIds);
  if (combination) return refuse(combination);
  const minutes = input.durationMinutes;
  if (!Number.isInteger(minutes) || minutes <= 0 || minutes % catalog.settings.slotIncrementMinutes !== 0) return refuse("Choose a length.");

  const date = localDateOf(found.startAt);
  const startMinute = localMinuteOn(found.startAt, date);
  const endAt = localToUtc(date, startMinute + minutes);
  if (endAt.getTime() - found.startAt.getTime() !== minutes * 60_000) return refuse("That length would cross the hour the clocks change. Choose another, or move the booking first.");
  // The kind of day it is priced as, as a move compares it (reprice.ts).
  const dayType = found.pricedAs ?? dayTypeFor(catalog, date);
  const gap = unpriced(studioIds, dayType, minutes, catalog.rules, catalog.bundlePrices);
  if (gap) {
    const names = gap.studioIds.map((id) => catalog.studios.find((studio) => studio.id === id)!.name).join(" and ");
    return refuse(
      gap.together
        ? `${names} have no price together for ${durationLabel(minutes)} under Prices.`
        : `${names} ${gap.studioIds.length > 1 ? "have" : "has"} no ${dayType} price for ${durationLabel(minutes)} under Prices.`,
    );
  }

  // Free at its start in every studio, for the new length, its own time left out.
  // With the owner's override (question 79), what it passes over, each thing read in the pop-up.
  let passedOver: Conflict[] = [];
  if (addonsOnly) {
    // Its studios and its time stay as they are: there is nothing to look for.
  } else if (input.override) {
    passedOver = conflictsAt(await loadOverrideDay(db, catalog, { date, studioIds, excludeBookingId: found.id }), startMinute, minutes);
    const refusal = overrideRefusal(passedOver, input.override);
    if (refusal) return refuse(refusal);
  } else {
    const day = await loadDayAvailability(db, catalog, date, now, { asAdmin: true, excludeBookingId: found.id });
    const slot = { durationMinutes: minutes, incrementMinutes: 1, earliestStartMinute: 0 };
    const taken = studioIds.filter((id) => {
      const studioDay = day.days.find((studio) => studio.studioId === id);
      return !studioDay || !isStartFree(studioDay, startMinute, slot);
    });
    if (taken.length > 0) {
      const names = taken.map((id) => catalog.studios.find((studio) => studio.id === id)!.name).join(" and ");
      return refuse(
        `${names} ${taken.length > 1 ? "are" : "is"} not free for ${durationLabel(minutes)} from ${formatInstant(found.startAt)}, with the gap after it, inside the opening hours. Choose another studio or length, or move the booking first.`,
      );
    }
  }
  const overlaps = overlapping(passedOver);

  const [held, kept, code] = await together(db, [
    () => db.select({ studioId: studioHolds.studioId }).from(studioHolds).where(eq(studioHolds.bookingId, found.id)),
    () => db.select().from(bookingAddons).where(eq(bookingAddons.bookingId, found.id)),
    () => (found.promoCodeId ? db.select().from(promoCodes).where(eq(promoCodes.id, found.promoCodeId)).limit(1) : Promise.resolve([])),
  ]);
  const wanted = input.addons.filter((addon) => addon.quantity > 0);
  const sameStudios = [...held.map((hold) => hold.studioId)].sort().join(",") === [...studioIds].sort().join(",");
  const sameAddons =
    wanted.length === kept.length && wanted.every((addon) => kept.some((row) => row.addonId === addon.addonId && row.quantity === addon.quantity));
  if (sameStudios && minutes === found.durationMinutes && sameAddons) return refuse("Nothing was changed.");
  if (addonsOnly && !(sameStudios && minutes === found.durationMinutes)) return refuse("Only its add-ons can be changed here.");

  // An add-on it keeps costs what it was booked at; a new one, today's price.
  const addonCatalog = wanted.map((addon) => {
    const before = kept.find((row) => row.addonId === addon.addonId);
    const offered = catalog.addons.find((entry) => entry.id === addon.addonId);
    if (before) {
      return { id: before.addonId, name: before.name, priceCents: before.unitCents, studioId: offered?.studioId ?? null, maxQuantity: Math.max(before.quantity, offered?.maxQuantity ?? 0), kind: before.kind };
    }
    return offered ?? null;
  });
  if (addonCatalog.some((entry) => entry === null)) return refuse("An add-on chosen is no longer offered.");

  const credit = found.creditAppliedCents > 0;
  const [usedCode] = code;
  if (credit && !usedCode) return refuse("The code this booking was paid with no longer exists, so its price cannot be worked out again.");
  const promo: PromoDef | null =
    found.promoDiscountCents <= 0
      ? null
      : credit
        ? { kind: "amount", value: found.creditAppliedCents }
        : usedCode && usedCode.kind !== "amount"
          ? { kind: usedCode.kind, value: usedCode.value, photographyOnly: usedCode.photographyOnly }
          : { kind: "amount", value: found.promoDiscountCents, beforeTax: true };
  let priced: Quote;
  try {
    priced = quote({
      studioIds,
      dayType,
      durationMinutes: minutes,
      rules: catalog.rules,
      bundlePrices: catalog.bundlePrices,
      multiStudioPercent: catalog.settings.multiStudioPercent,
      addons: wanted,
      addonCatalog: addonCatalog as NonNullable<(typeof addonCatalog)[number]>[],
      extraGuestsAllowed: extraGuestsFor(catalog, studioIds),
      promo,
      // The tax rule it was made under: a booking from before tax stays without.
      tax: taxRuleOf(found),
      // And the sale: what the studio adds or takes away is priced as the booking was sold. Whether a code went with
      // the sale was settled when it was made (`quote`): a booking that has both keeps both.
      sale: found.sale && { ...found.sale, withCodes: true },
    });
  } catch (error) {
    if (error instanceof PricingError) return refuse(error.message);
    throw error;
  }
  if (priced.promoMisfit) return refuse(`${PROMO_MISFIT_TEXT[priced.promoMisfit]} It paid for this booking, so the booking cannot be changed so.`);
  // Its add-ons alone: the studios keep the price they were booked at. Should today's price list say otherwise (the
  // prices changed since), an owner changes the booking as a whole, on the appointment's page, and sees the new price.
  if (addonsOnly && (priced.studiosSubtotalCents !== found.studiosSubtotalCents || priced.multiStudioDiscountCents !== found.multiStudioDiscountCents)) {
    return refuse("The studios' prices have changed since this booking was made, so its add-ons cannot be changed here. An owner can change it on the appointment's page.");
  }
  const creditAppliedCents = credit ? priced.promoDiscountCents : 0;
  const back = found.creditAppliedCents - creditAppliedCents;
  const codeBack = back > 0 && usedCode ? { codeId: usedCode.id, code: usedCode.code, source: usedCode.source, cents: back } : null;

  const before = whatText(
    catalog,
    held.map((hold) => hold.studioId),
    found.durationMinutes,
    kept,
  );
  const after = whatText(catalog, studioIds, minutes, priced.addonLines);
  const wasCents = totalBeforeCredit(found);
  const nowCents = totalBeforeCredit({ totalCents: priced.totalCents, creditAppliedCents, membershipCents: 0 });
  /** What the change makes the booking owe beyond what it owed before: what a card pays. */
  const cardCentsOf = async (on: DbLike, booking: BookingRow) =>
    Math.max(0, (await owedCents(on, { id: booking.id, status: booking.status, totalCents: priced.totalCents }, now)) - (await owedCents(on, booking, now)));
  const codeBackOut = codeBack ? { code: codeBack.code, cents: codeBack.cents } : null;
  if (card?.quoteOnly) {
    const propProblem = await propsProblem(db, wanted, found.startAt, endAt, found.id);
    if (propProblem) return refuse(propProblem);
    const money = await moneyAfter(db, found, priced.totalCents, now);
    return { ok: true, wasCents, nowCents, ...money, codeBack: codeBackOut, cardCents: await cardCentsOf(db, found), quoted: true };
  }
  let cardCents = 0;
  let reserved: { paymentId: string; providerPaymentId: string; amountCents: number } | undefined;

  try {
    await db.transaction(async (tx) => {
      const [booking] = await tx.select().from(bookings).where(eq(bookings.id, found.id)).for("update").limit(1);
      const again = booking ? await whyNotEditable(tx, booking, now, editor.mode) : "Booking not found.";
      if (again) throw new EditRefused(again);
      const propProblem = await propsProblem(tx, wanted, booking.startAt, endAt, booking.id);
      if (propProblem) throw new EditRefused(propProblem);
      // A payment link asks for what the booking owed when it was made: the price does not go down under an open one,
      // which would then take more than the booking owes (the tester's pass of 2026-12-05). The client's own link is
      // withdrawn for them before this (client-equipment.ts): one met here was opened in the same moment.
      const linkOpen = priced.totalCents < booking.totalCents ? await openLinkBlocks(tx, booking.id, "change the booking") : null;
      if (linkOpen) throw new EditRefused(editor.mode === "client" ? "A payment for this booking was started a moment ago. Please look at your booking again." : linkOpen);
      const creditBeforeCents = (await creditLeftCentsByBooking(tx, [booking])).get(booking.id) ?? 0;
      // Paid by card: checked free and locked above, and what it costs reserved on the card before anything is written.
      if (card) {
        cardCents = await cardCentsOf(tx, booking);
        if (card.expectCents !== undefined && card.expectCents !== cardCents) {
          throw new EditRefused("The price of this change is different now, so nothing was charged. Please look at it again.");
        }
        if (cardCents > 0) {
          if (!card.reserve) throw new EditRefused("This change is paid by card.");
          const made = await card.reserve(cardCents);
          if (!made.ok) throw new EditRefused(made.message);
          reserved = { paymentId: "", providerPaymentId: made.providerPaymentId, amountCents: cardCents };
          const [payment] = await tx
            .insert(payments)
            .values({ bookingId: booking.id, provider: made.provider, providerPaymentId: made.providerPaymentId, amountCents: cardCents, status: "authorized", createdAt: now })
            .returning({ id: payments.id });
          reserved.paymentId = payment.id;
        }
      }

      await tx
        .update(bookings)
        .set({
          durationMinutes: minutes,
          endAt,
          studiosSubtotalCents: priced.studiosSubtotalCents,
          multiStudioDiscountCents: priced.multiStudioDiscountCents,
          addonsCents: priced.addonsCents,
          promoDiscountCents: priced.promoDiscountCents,
          creditAppliedCents,
          taxCents: priced.taxCents,
          totalCents: priced.totalCents,
          saleCents: priced.saleCents ?? 0,
        })
        .where(eq(bookings.id, booking.id));
      // Its studios, each with its own gap after the booking and its price now. The database refuses two bookings of
      // one studio at the same time, so a time taken meanwhile ends the change here.
      // Changing only its add-ons leaves its studios held as they are.
      // A booking moved with its reschedule code stays in its group (`hold_group`, bookings.ts).
      const [held] = await tx.select({ group: studioHolds.holdGroup }).from(studioHolds).where(eq(studioHolds.bookingId, booking.id)).limit(1);
      if (!addonsOnly) await tx.delete(studioHolds).where(eq(studioHolds.bookingId, booking.id));
      for (const line of addonsOnly ? [] : priced.studioLines) {
        const buffer = catalog.studios.find((studio) => studio.id === line.studioId)?.bufferMinutes ?? 0;
        const occupiedEnd = new Date(endAt.getTime() + buffer * 60_000);
        await tx.insert(studioHolds).values({
          studioId: line.studioId,
          bookingId: booking.id,
          priceCents: line.priceCents,
          occupied: sql`tstzrange(${booking.startAt.toISOString()}::timestamptz, ${occupiedEnd.toISOString()}::timestamptz, '[)')`,
          overlapAllowed: overlaps.has(line.studioId),
          holdGroup: held?.group ?? null,
        });
      }
      await tx.delete(bookingAddons).where(eq(bookingAddons.bookingId, booking.id));
      if (priced.addonLines.length > 0) {
        await tx.insert(bookingAddons).values(
          priced.addonLines.map((line) => ({
            bookingId: booking.id,
            addonId: line.addonId,
            name: line.name,
            quantity: line.quantity,
            unitCents: line.unitCents,
            kind: kept.find((row) => row.addonId === line.addonId)?.kind ?? catalog.addons.find((addon) => addon.id === line.addonId)?.kind ?? "other",
          })),
        );
      }
      if (codeBack) await addBackToCode(tx, codeBack.codeId, codeBack.cents);

      const label = labelOf(booking);
      await recordEvent(tx, {
        bookingId: booking.id,
        from: label,
        to: label,
        actor: editor.email,
        at: now,
        note: `Changed from ${before} to ${after}${nowCents === wasCents ? "; the price is the same" : `: ${formatCents(nowCents)} instead of ${formatCents(wasCents)}`}${
          codeBack ? `; ${formatCents(codeBack.cents)} went back on the code ${codeBack.code}` : ""
        }${passedOver.length > 0 ? `; over: ${passedOver.map((conflict) => conflict.text).join("; ")}` : ""}`,
      });
      const money = await moneyAfter(tx, booking, priced.totalCents, now);
      await queueEmail(
        tx,
        bookingChangedEmail({
          to: booking.customerEmail,
          name: booking.customerName,
          ref: booking.ref,
          studios: catalog.studios.filter((studio) => studioIds.includes(studio.id)).map((studio) => studio.name).join(" + "),
          when: formatInstant(booking.startAt),
          duration: durationLabel(minutes),
          addons: priced.addonLines.map((line) => (line.quantity > 1 ? `${line.name} × ${line.quantity}` : line.name)).join(", ") || "None",
          before,
          priceNote: changePriceText({ wasCents, nowCents, ...money, codeBack, byClient: editor.mode === "client" }),
        }),
      );
      await noticeRefundOwed(tx, booking, { beforeCents: creditBeforeCents, afterCents: money.creditLeftCents }, `${editor.mode === "client" ? "The client" : editor.email} changed booking ${booking.ref} from ${before} to ${after}.`, notice);
    });
  } catch (error) {
    // Reserved on the card, but the change was not written: what was reserved goes back (the processor would give it
    // back by itself in time).
    if (reserved) await Promise.resolve(card?.giveBack?.(reserved.providerPaymentId)).catch(() => undefined);
    if (error instanceof EditRefused) return refuse(error.message);
    if (pgErrorCode(error) === PG_EXCLUSION_VIOLATION) return refuse("That time was just taken in one of the studios. Look again.");
    throw error;
  }
  const money = await moneyAfter(db, found, priced.totalCents, now);
  return { ok: true, wasCents, nowCents, ...money, codeBack: codeBackOut, cardCents, ...(reserved ? { reserved } : {}) };
}

class EditRefused extends Error {}

/** Why this booking cannot be changed here, or null when it can. Its add-ons alone can be changed until it ends. */
async function whyNotEditable(db: DbLike, booking: BookingRow, now: Date, mode: Editor["mode"]): Promise<string | null> {
  if (booking.status !== "confirmed") return "Only a confirmed booking can be changed.";
  if (mode === "client") {
    if (now.getTime() >= booking.startAt.getTime()) return "Your appointment has started: the studio's team can change its equipment for you.";
  } else if (mode === "addons") {
    if (now.getTime() >= booking.endAt.getTime()) return "This appointment has ended: its add-ons can no longer be changed. Something used after it is an extra charge.";
  } else if (now.getTime() >= booking.startAt.getTime()) return "Only a booking that has not started can be changed. Time added during a visit is an extra charge.";
  if (booking.endRequest) return "The client has asked to cancel or release this booking, and that waits for the card processor: it cannot be changed meanwhile.";
  if (booking.photographerId !== null) return "A session's studio and length are those of the session sold: move it, or cancel it and book another.";
  if (booking.membershipMinutes > 0) return "This booking was paid with membership hours: cancel it and book again, so that the hours go back first.";
  if (await hasVisitCharges(db, booking.id)) return "This booking has extra charges, so it cannot be changed.";
  return null;
}

/** What the booking's money is after the change: what it owes, and what it was paid beyond its new price. */
async function moneyAfter(db: DbLike, booking: { id: string; status: string }, totalCents: number, now: Date): Promise<{ owedCents: number; creditLeftCents: number }> {
  const after = { id: booking.id, status: booking.status, totalCents };
  return { owedCents: await owedCents(db, after, now), creditLeftCents: (await creditLeftCentsByBooking(db, [after])).get(booking.id) ?? 0 };
}

/** The email's note of the new price: the new total, and what follows from it. */
function changePriceText(input: {
  wasCents: number;
  nowCents: number;
  owedCents: number;
  creditLeftCents: number;
  codeBack: { code: string; source: PromoSource; cents: number } | null;
  /** The client changed it themselves, from their booking's page, which offers "Pay now" by card: no link is emailed. */
  byClient: boolean;
}): string {
  if (input.wasCents === input.nowCents && !input.codeBack) return "Its price is the same.";
  return [
    `Its total is now ${formatCents(input.nowCents)} instead of ${formatCents(input.wasCents)}.`,
    ...(input.codeBack ? [`${formatCents(input.codeBack.cents)} of the ${creditName(input.codeBack.source)} it was paid with is back on that code: ${input.codeBack.code}.`] : []),
    ...(input.owedCents > 0
      ? [`Still to pay: ${formatCents(input.owedCents)}, ${input.byClient ? "by card from your booking's page, or at the studio" : "at the studio or with a payment link we email you"}.`]
      : []),
    ...(input.creditLeftCents > 0 ? [`You have paid ${formatCents(input.creditLeftCents)} more than that: we will refund it to you.`] : []),
  ].join("\n");
}

/** What the owner's form for changing a booking offers (question 75), or why it cannot be changed. */
export type EditOptions =
  | {
      editable: true;
      studios: { id: string; name: string; chosen: boolean }[];
      /** The lengths the price list has for the kind of day the booking is priced as, the booking's own among them. */
      lengths: number[];
      durationMinutes: number;
      addons: { id: string; name: string; priceCents: number; quantity: number; most: number; studioName: string | null }[];
    }
  | { editable: false; why: string };

export async function editOptions(db: DbLike, viewer: AuthUser, ref: string, now: Date): Promise<EditOptions | null> {
  if (viewer.role !== "owner" || !isBookingRef(ref)) return null;
  const [booking] = await db.select().from(bookings).where(eq(bookings.ref, ref)).limit(1);
  if (!booking) return null;
  const why = await whyNotEditable(db, booking, now, "owner");
  if (why) return { editable: false, why };
  const catalog = await loadCatalog(db);
  const [held, kept] = await together(db, [
    () => db.select({ studioId: studioHolds.studioId }).from(studioHolds).where(eq(studioHolds.bookingId, booking.id)),
    () => db.select().from(bookingAddons).where(eq(bookingAddons.bookingId, booking.id)),
  ]);
  const dayType = booking.pricedAs ?? dayTypeFor(catalog, localDateOf(booking.startAt));
  const lengths = [...new Set([...catalog.rules.filter((rule) => rule.dayType === dayType).map((rule) => rule.durationMinutes), ...catalog.bundlePrices.map((price) => price.durationMinutes), booking.durationMinutes])].sort((a, b) => a - b);
  const offered = catalog.addons.map((addon) => ({
    id: addon.id,
    name: addon.name,
    priceCents: kept.find((row) => row.addonId === addon.id)?.unitCents ?? addon.priceCents,
    quantity: kept.find((row) => row.addonId === addon.id)?.quantity ?? 0,
    most: Math.max(addon.maxQuantity, kept.find((row) => row.addonId === addon.id)?.quantity ?? 0),
    studioName: addon.studioId ? (catalog.studios.find((studio) => studio.id === addon.studioId)?.name ?? null) : null,
  }));
  // An add-on it has that the site no longer offers stays listed, so the form does not take it away unasked.
  const gone = kept
    .filter((row) => !catalog.addons.some((addon) => addon.id === row.addonId))
    .map((row) => ({ id: row.addonId, name: row.name, priceCents: row.unitCents, quantity: row.quantity, most: row.quantity, studioName: null }));
  return {
    editable: true,
    studios: catalog.studios.map((studio) => ({ id: studio.id, name: studio.name, chosen: held.some((hold) => hold.studioId === studio.id) })),
    lengths,
    durationMinutes: booking.durationMinutes,
    addons: [...offered, ...gone],
  };
}
