"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { isSettableLabel, LABEL_BLOCK_TEXT, LABEL_TEXT } from "@/lib/domain/labels";
import { formatCents } from "@/lib/domain/pricing";
import { isIsoDate } from "@/lib/domain/time";
import { dollarsToCents, formText, intInRange } from "@/lib/parse";
import { createAdminBooking, getAppointment, moveBooking, setLabel } from "@/server/appointments";
import { addCharge, OVERTIME_MAX_MINUTES, voidCharge, type AddChargeInput } from "@/server/charges";
import { changeAddons, editBooking } from "@/server/edit-booking";
import { changeConflicts, confirmedKeys, conflictsFor, moveConflicts } from "@/server/override";
import { cancelPayLink, checkBookingPayLink, closePayLinkByHand, sendPayLink } from "@/server/pay-links";
import { resolvePayments } from "@/server/payments";
import { givePetFeeCredit } from "@/server/pet-fee";
import { flushEmailsSoon, ownerNotifyEmail, payLinkDeps, siteUrl } from "@/server/runtime";
import { requireOwner, requireStaff } from "@/server/session";
import { recordHandRefund, recordStudioPayment, voidStudioPayment } from "@/server/studio-payments";
import { formatInstant } from "@/server/tz";
import { addNote, deleteNote, editNote } from "@/server/booking-notes";
import { startSigning } from "@/server/in-person";

/**
 * What both levels of the admin can do with one appointment. Every action
 * starts with `requireStaff`, and the service checks the viewer's abilities
 * and days again: a server action can be called directly.
 */

/** Where to go back to: the appointment itself, the day sheet or the calendar. Nothing else is followed. */
function backTo(formData: FormData, ref: string): string {
  const back = formText(formData.get("back"));
  if (/^\/(staff|admin\/calendar|admin\/bookings)(\?[A-Za-z0-9=&%_.:-]*)?$/.test(back)) return back;
  return /^VS-[0-9A-Z]{6}$/.test(ref) ? `/admin/appointments/${ref}` : "/staff";
}

const withMessage = (path: string, kind: "notice" | "error", text: string) =>
  `${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(text)}`;

export async function setLabelAction(formData: FormData): Promise<void> {
  const ref = formText(formData.get("ref"));
  const back = backTo(formData, ref);
  const viewer = await requireStaff(back);
  const label = formData.get("label");
  if (!isSettableLabel(label)) redirect(withMessage(back, "error", "Choose a label."));

  const result = await setLabel(await getDb(), viewer, ref, label, new Date());
  if (result.ok) redirect(withMessage(back, "notice", `Marked ${LABEL_TEXT[result.label]}.`));
  const why =
    result.reason === "forbidden"
      ? "You cannot change the label of that booking."
      : result.reason === "not_found"
        ? "Booking not found."
        : LABEL_BLOCK_TEXT[result.reason];
  redirect(withMessage(back, "error", why));
}

/** The calendar at `back` (an address `backTo` let through), on another day or with other fields: for the pop-up's move. */
function calendarAt(back: string, fields: Record<string, string | null>): string {
  const query = new URLSearchParams(back.slice(back.indexOf("?") + 1));
  for (const [name, value] of Object.entries(fields)) {
    if (value === null) query.delete(name);
    else query.set(name, value);
  }
  return `/admin/calendar?${query}`;
}

/**
 * Move a booking to a new time. `moveBooking` checks the viewer, the booking and the new time itself. From the
 * calendar's pop-up (`back` a calendar address), it comes back to the calendar on the new day, the appointment open.
 */
export async function moveBookingAction(formData: FormData): Promise<void> {
  const ref = formText(formData.get("ref"));
  const fromCalendar = backTo(formData, ref).startsWith("/admin/calendar?") ? backTo(formData, ref) : null;
  const page = /^VS-[0-9A-Z]{6}$/.test(ref) ? `/admin/appointments/${ref}` : "/admin/calendar";
  const viewer = await requireStaff(fromCalendar ?? page);
  const date = formText(formData.get("date"));
  // After a refusal the form comes back on the date that was being tried.
  const retry = !isIsoDate(date) ? (fromCalendar ?? page) : fromCalendar ? calendarAt(fromCalendar, { move: date }) : `${page}?move=${date}`;
  const startMinute = intInRange(formText(formData.get("startMinute")), 0, 1439);
  if (startMinute === null) redirect(withMessage(retry, "error", "Choose a start time."));

  const result = await moveBooking(
    await getDb(),
    viewer,
    ref,
    {
      date,
      startMinute,
      // A move counts as the client's unless it is let off ("Don't count this move": item 24 of the Website Fixes).
      countsAsClientMove: formData.get("dontCount") === null,
      waiveFee: formData.get("waiveFee") !== null,
      override: confirmedKeys(formData.get("overrideConfirmed")),
    },
    new Date(),
    { ownerEmail: ownerNotifyEmail(), baseUrl: await siteUrl() },
  );
  if (!result.ok) redirect(withMessage(retry, "error", result.message));
  flushEmailsSoon();
  const moved = fromCalendar ? calendarAt(fromCalendar, { date, move: null, notice: null, error: null }) : page;
  const fee = result.feeCents > 0 ? ` ${formatCents(result.feeCents)} was added for this move, to pay at the studio or through a payment link.` : "";
  redirect(withMessage(moved, "notice", `Moved to ${formatInstant(result.startAt)}. The client has been emailed.${fee}`));
}

/**
 * An owner changes a booking's studios, length, guests and add-ons (question 75): priced again, the client emailed. What
 * it owes then, or was paid beyond its new price, is said, and settled under Payment.
 */
export async function editBookingAction(formData: FormData): Promise<void> {
  const ref = formText(formData.get("ref"));
  const page = /^VS-[0-9A-Z]{6}$/.test(ref) ? `/admin/appointments/${ref}` : "/admin/calendar";
  const viewer = await requireOwner(page);
  const durationMinutes = intInRange(formText(formData.get("duration")), 15, 1440);
  if (durationMinutes === null) redirect(withMessage(`${page}`, "error", "Choose a length.") + "#change");
  const addons: { addonId: string; quantity: number }[] = [];
  for (const [name, value] of formData.entries()) {
    if (!name.startsWith("addon:") || typeof value !== "string") continue;
    const quantity = intInRange(value, 0, 1000);
    if (quantity === null) redirect(withMessage(page, "error", "Enter how many of each add-on, 0 for none.") + "#change");
    if (quantity > 0) addons.push({ addonId: name.slice("addon:".length), quantity });
  }
  const studioIds = formData.getAll("studio").filter((value): value is string => typeof value === "string");
  const result = await editBooking(await getDb(), viewer, ref, { studioIds, durationMinutes: durationMinutes!, addons, override: confirmedKeys(formData.get("overrideConfirmed")) }, new Date(), {
    ownerEmail: ownerNotifyEmail(),
    baseUrl: await siteUrl(),
  });
  if (!result.ok) redirect(withMessage(page, "error", result.message) + "#change");
  flushEmailsSoon();
  const words = [
    result.nowCents === result.wasCents ? "Booking changed: its price is the same." : `Booking changed: ${formatCents(result.nowCents)} instead of ${formatCents(result.wasCents)}.`,
    ...(result.codeBack ? [`${formatCents(result.codeBack.cents)} went back on the code ${result.codeBack.code}.`] : []),
    ...(result.owedCents > 0 ? [`Still to pay: ${formatCents(result.owedCents)}. Record it, or email a payment link, under Payment.`] : []),
    ...(result.creditLeftCents > 0 ? [`Paid ${formatCents(result.creditLeftCents)} more than its new price: refund it under Payment.`] : []),
    "The client has been emailed.",
  ];
  redirect(withMessage(page, "notice", words.join(" ")));
}

/**
 * Open the client's signing screen for this appointment on this device (the owners' Website Fixes of 2026-12-01, item
 * 5: "open the agreement with one click, hand the iPad to the client"). Staff who may see the appointment.
 */
export async function startSigningAction(formData: FormData): Promise<void> {
  const ref = formText(formData.get("ref"));
  const back = backTo(formData, ref);
  const viewer = await requireStaff(back);
  const db = await getDb();
  const now = new Date();
  if (!(await getAppointment(db, viewer, ref, now))) redirect(withMessage(back, "error", "Booking not found."));
  const result = await startSigning(db, viewer, ref, now);
  if (!result.ok) redirect(withMessage(back, "error", result.message));
  redirect(`/sign/${result.token}`);
}

/**
 * One add-on added to an appointment, or taken off it, from the calendar's pop-up (the owners' Website Fixes of
 * 2026-12-01, item 3): by the owners and by staff, before the appointment ends. `addonId` and `quantity` (0 takes it
 * off). The props are checked for the whole appointment; what it then owes is taken at the studio or by a payment link.
 */
export async function changeAddonAction(formData: FormData): Promise<void> {
  const ref = formText(formData.get("ref"));
  const back = backTo(formData, ref);
  const viewer = await requireStaff(back);
  const db = await getDb();
  const now = new Date();
  const appointment = await getAppointment(db, viewer, ref, now);
  if (!appointment?.addonChange) redirect(withMessage(back, "error", "The add-ons of this appointment cannot be changed now."));
  const addonId = formText(formData.get("addonId"));
  const quantity = intInRange(formText(formData.get("quantity")) || "1", 0, 1000);
  const offered = appointment.addonChange.offered.find((addon) => addon.id === addonId);
  const kept = appointment.addonChange.current.find((addon) => addon.addonId === addonId);
  if (quantity === null || (!offered && !kept)) redirect(withMessage(back, "error", "Choose an add-on."));
  const addons = appointment.addonChange.current.filter((addon) => addon.addonId !== addonId).map(({ addonId: id, quantity: count }) => ({ addonId: id, quantity: count }));
  if (quantity! > 0) addons.push({ addonId, quantity: quantity! });
  const result = await changeAddons(db, viewer, ref, addons, now, { ownerEmail: ownerNotifyEmail(), baseUrl: await siteUrl() });
  if (!result.ok) redirect(withMessage(back, "error", result.message));
  flushEmailsSoon();
  const name = offered?.name ?? kept?.name ?? "The add-on";
  // The amounts are for those who may see the appointment's money.
  const money = appointment.money !== null || appointment.payments !== null;
  const words = [
    quantity === 0 ? `${name} taken off.` : kept ? `${name}: ${quantity} now.` : `${name} added.`,
    ...(money && result.nowCents !== result.wasCents ? [`The total is ${formatCents(result.nowCents)} now.`] : []),
    ...(money && result.owedCents > 0 ? [`Still to pay: ${formatCents(result.owedCents)}. Take it at the studio, or email a payment link, on the appointment's page.`] : []),
    ...(money && result.creditLeftCents > 0 ? [`Paid ${formatCents(result.creditLeftCents)} more than its new price: an owner refunds it.`] : []),
    "The client has been emailed.",
  ];
  redirect(withMessage(back, "notice", words.join(" ")));
}

// ── An owner's override: what a time passes over, for the pop-up (question 79) ──
// Each answers an owner alone (anything else gets nothing listed, and the save checks the time as free), and changes
// nothing: the save checks it all again.

type ConflictList = { conflicts: { key: string; text: string }[] };
const listed = (conflicts: { key: string; text: string }[]): ConflictList => ({ conflicts: conflicts.map(({ key, text }) => ({ key, text })) });

export async function newBookingConflictsAction(formData: FormData): Promise<ConflictList> {
  const viewer = await requireStaff("/admin/calendar/new");
  const durationMinutes = intInRange(formText(formData.get("duration")), 15, 1440);
  const startMinute = intInRange(formText(formData.get("startMinute")), 0, 1439);
  if (durationMinutes === null || startMinute === null) return { conflicts: [] };
  const studioIds = formData.getAll("studio").filter((value): value is string => typeof value === "string");
  return listed(await conflictsFor(await getDb(), viewer, { studioIds, date: formText(formData.get("date")), startMinute, durationMinutes }));
}

export async function moveConflictsAction(formData: FormData): Promise<ConflictList> {
  const viewer = await requireStaff("/admin/calendar");
  const startMinute = intInRange(formText(formData.get("startMinute")), 0, 1439);
  if (startMinute === null) return { conflicts: [] };
  return listed(await moveConflicts(await getDb(), viewer, formText(formData.get("ref")), formText(formData.get("date")), startMinute));
}

export async function changeConflictsAction(formData: FormData): Promise<ConflictList> {
  const viewer = await requireStaff("/admin/calendar");
  const durationMinutes = intInRange(formText(formData.get("duration")), 15, 1440);
  if (durationMinutes === null) return { conflicts: [] };
  const studioIds = formData.getAll("studio").filter((value): value is string => typeof value === "string");
  return listed(await changeConflicts(await getDb(), viewer, formText(formData.get("ref")), { studioIds, durationMinutes }));
}

/** Make a booking for a client from the admin. Nothing is charged online. */
export async function createAdminBookingAction(formData: FormData): Promise<void> {
  const viewer = await requireStaff("/admin/calendar/new");
  const studioIds = formData.getAll("studio").filter((value): value is string => typeof value === "string");
  const date = formText(formData.get("date"));
  const durationMinutes = intInRange(formText(formData.get("duration")), 15, 1440);
  const startMinute = intInRange(formText(formData.get("startMinute")), 0, 1439);

  const again = new URLSearchParams();
  for (const id of studioIds) again.append("studio", id);
  again.set("date", date);
  if (durationMinutes !== null) again.set("duration", String(durationMinutes));
  // An owner's form with every start of the day (question 79) comes back so.
  if (formData.get("anyTime") === "1") again.set("anyTime", "1");
  const form = `/admin/calendar/new?${again}`;
  if (durationMinutes === null || startMinute === null) redirect(withMessage(form, "error", "Choose a length and a start time."));

  // How many of each add-on taken in a quantity. A number that is not one is refused, never read as none.
  const counted = [...formData.entries()]
    .filter(([key]) => key.startsWith("addonCount-"))
    .map(([key, value]) => ({ addonId: key.slice("addonCount-".length), quantity: intInRange(typeof value === "string" && value.trim() !== "" ? value : "0", 0, 100) }));
  if (counted.some((selection) => selection.quantity === null)) redirect(withMessage(form, "error", "Enter how many extra guests as a whole number, or 0."));
  const result = await createAdminBooking(
    await getDb(),
    viewer,
    {
      studioIds,
      date,
      startMinute,
      durationMinutes,
      customer: {
        name: formText(formData.get("name")),
        email: formText(formData.get("email")),
        phone: formText(formData.get("phone")),
      },
      notes: formText(formData.get("notes")),
      // Each ticked add-on once, and one taken in a quantity as many times as typed (an extra guest), as on the booking
      // screen. One that does not apply to the studios, or more guests than they take, is refused by the price.
      addons: [
        ...[...new Set(formData.getAll("addon").filter((value): value is string => typeof value === "string"))].map((addonId) => ({ addonId, quantity: 1 })),
        ...counted.flatMap((selection) => (selection.quantity ? [{ addonId: selection.addonId, quantity: selection.quantity }] : [])),
      ],
      // A reward or credit of the client's, used on their behalf: it is checked and spent as at checkout.
      promoCode: formText(formData.get("code")) || undefined,
    },
    // The processor set up now says what kind of money the booking is: test mode's, or real (src/server/test-mode.ts).
    { now: new Date(), baseUrl: await siteUrl(), processor: resolvePayments().provider?.name ?? null, override: confirmedKeys(formData.get("overrideConfirmed")) },
  );
  if (!result.ok) redirect(withMessage(form, "error", result.message));
  flushEmailsSoon();
  redirect(
    withMessage(
      `/admin/appointments/${result.ref}`,
      "notice",
      // A code or membership hours may have paid all of it (the tester's finding of 2026-11-18).
      result.totalCents > 0
        ? "Booked. The client has been emailed their confirmation. Nothing was charged: the price is paid at the studio."
        : "Booked. The client has been emailed their confirmation. Nothing was charged, and nothing is left to pay: their code or membership hours paid for it.",
    ),
  );
}

// ── Money taken at the studio ────────────────────────────────────────────────

/** The appointment's own page, for the actions that only make sense there. */
function appointmentPage(ref: string): string {
  return /^VS-[0-9A-Z]{6}$/.test(ref) ? `/admin/appointments/${ref}` : "/admin/calendar";
}

/** "Mark as paid": record a payment taken at the studio. The service checks who may, and how much is owed. */
export async function recordPaymentAction(formData: FormData): Promise<void> {
  const ref = formText(formData.get("ref"));
  const page = appointmentPage(ref);
  const viewer = await requireStaff(page);
  const amountCents = dollarsToCents(formText(formData.get("amount")));
  if (amountCents === null) redirect(withMessage(page, "error", "Enter the amount that was paid, for example 88 or 88.50."));

  const result = await recordStudioPayment(
    await getDb(),
    viewer,
    ref,
    { amountCents, method: formText(formData.get("method")), note: formText(formData.get("note")) },
    new Date(),
  );
  if (!result.ok) redirect(withMessage(page, "error", result.message));
  flushEmailsSoon();
  redirect(
    withMessage(
      page,
      "notice",
      `${formatCents(result.amountCents)} recorded. ${
        result.dueCents > 0 ? `${formatCents(result.dueCents)} is still to pay.` : "The booking is paid in full."
      } The client has been emailed a confirmation.`,
    ),
  );
}

/** Add overtime, or a cleaning or damage charge, to an appointment that has started (src/server/charges.ts). */
export async function addChargeAction(formData: FormData): Promise<void> {
  const ref = formText(formData.get("ref"));
  const page = appointmentPage(ref);
  const viewer = await requireStaff(page);
  const kind = formText(formData.get("kind"));
  const note = formText(formData.get("note"));
  let input: AddChargeInput;
  if (kind === "overtime") {
    const minutes = intInRange(formText(formData.get("minutes")), 1, OVERTIME_MAX_MINUTES);
    if (minutes === null) redirect(withMessage(page, "error", `Enter the minutes past the end, from 1 to ${OVERTIME_MAX_MINUTES}.`));
    input = { kind, minutes, note };
  } else if (kind === "cleaning" || kind === "damage") {
    const amountCents = dollarsToCents(formText(formData.get("amount")));
    if (amountCents === null) redirect(withMessage(page, "error", "Enter the amount of the charge, for example 50 or 50.50."));
    input = { kind, amountCents, note };
  } else {
    redirect(withMessage(page, "error", "Choose what the charge is for."));
  }
  const result = await addCharge(await getDb(), viewer, ref, input, new Date());
  if (!result.ok) redirect(withMessage(page, "error", result.message));
  redirect(
    withMessage(
      page,
      "notice",
      `${formatCents(result.amountCents)} added. The booking now has ${formatCents(result.dueCents)} to pay: mark it as paid, or email a payment link.`,
    ),
  );
}

/** Take back a charge added by mistake. Owners only. */
export async function voidChargeAction(formData: FormData): Promise<void> {
  const page = appointmentPage(formText(formData.get("ref")));
  const viewer = await requireOwner(page);
  const result = await voidCharge(await getDb(), viewer, formText(formData.get("chargeId")), formText(formData.get("reason")), new Date());
  if (!result.ok) redirect(withMessage(page, "error", result.message));
  redirect(withMessage(page, "notice", "The charge was taken back. It no longer counts."));
}

/** Take back a payment recorded by mistake. Owners only. */
export async function voidPaymentAction(formData: FormData): Promise<void> {
  const page = appointmentPage(formText(formData.get("ref")));
  const viewer = await requireOwner(page);
  const result = await voidStudioPayment(await getDb(), viewer, formText(formData.get("paymentId")), formText(formData.get("reason")), new Date());
  if (!result.ok) redirect(withMessage(page, "error", result.message));
  redirect(
    withMessage(
      page,
      "notice",
      result.owesAgain
        ? "The payment record was taken back. The booking owes that amount again."
        : "The payment record was taken back. The booking has ended, so it owes nothing.",
    ),
  );
}

/** Record a refund the studio gave by hand. Owners only. Nothing is sent anywhere. */
export async function handRefundAction(formData: FormData): Promise<void> {
  const page = appointmentPage(formText(formData.get("ref")));
  const viewer = await requireOwner(page);
  const amountCents = dollarsToCents(formText(formData.get("amount")));
  if (amountCents === null) redirect(withMessage(page, "error", "Enter the amount that was given back, for example 25 or 25.50."));
  const result = await recordHandRefund(
    await getDb(),
    viewer,
    formText(formData.get("paymentId")),
    { amountCents, note: formText(formData.get("note")) },
    new Date(),
  );
  if (!result.ok) redirect(withMessage(page, "error", result.message));
  redirect(withMessage(page, "notice", `Refund of ${formatCents(amountCents)} recorded. Nothing was sent: this records what you gave back by hand.`));
}

/** Manually issue booking-linked pet-fee credit from Codes. Owners only. */
export async function petCreditAction(formData: FormData): Promise<void> {
  const ref = formText(formData.get("ref")).toUpperCase();
  const page = appointmentPage(ref);
  const retry = /^VS-[0-9A-Z]{6}$/.test(ref) ? `/admin/codes?booking=${ref}` : "/admin/codes";
  const viewer = await requireOwner(retry);
  const result = await givePetFeeCredit(await getDb(), viewer, ref, { now: new Date(), baseUrl: await siteUrl() });
  if (!result.ok) redirect(withMessage(retry, "error", result.message));
  flushEmailsSoon();
  redirect(withMessage(page, "notice", `The pet fee of ${formatCents(result.cents)} is now studio credit. The client has been emailed the code ${result.code}.`));
}

// ── A payment link for what a booking still owes ─────────────────────────────

/** Email the client a link to pay by card. Pressed again while the link is open, it emails the same link again. */
export async function sendPayLinkAction(formData: FormData): Promise<void> {
  const ref = formText(formData.get("ref"));
  const page = appointmentPage(ref);
  const viewer = await requireStaff(page);
  const result = await sendPayLink(await getDb(), viewer, ref, await payLinkDeps());
  if (!result.ok) redirect(withMessage(page, "error", result.message));
  flushEmailsSoon();
  redirect(
    withMessage(
      page,
      "notice",
      result.again
        ? `The payment link for ${formatCents(result.amountCents)} was emailed to the client again.`
        : `A payment link for ${formatCents(result.amountCents)} was emailed to the client. When they have paid, the payment appears here by itself.`,
    ),
  );
}

/** An owner closes a link the card processor cannot say anything about, once they looked it up in Square. */
export async function closePayLinkByHandAction(formData: FormData): Promise<void> {
  const ref = formText(formData.get("ref"));
  const page = appointmentPage(ref);
  const owner = await requireOwner(page);
  const result = await closePayLinkByHand(await getDb(), owner, ref, await payLinkDeps());
  if (!result.ok) redirect(withMessage(page, "error", result.message));
  flushEmailsSoon();
  redirect(
    withMessage(
      page,
      "notice",
      `${
        result.outcome === "was_paid"
          ? result.late
            ? result.late.made
              ? "The card processor answered: the client had paid through the link. The booking had ended, so the payment is refunded to the card in full, and the client is told."
              : "The card processor answered: the client had paid through the link. The booking had ended, so the payment is due back to the card in full; the refund has not gone through yet, and is tried again by itself."
            : "The card processor answered: the client had paid through the link. The payment is recorded, and nothing was closed."
          : "The payment link was closed. The site no longer asks about it."
      }${finishedText(result.finished)}`,
    ),
  );
}

/** Said when what the client asked for waited for the link and is done now (`finishWaitingOf` in pay-links.ts). */
function finishedText(finished: "cancel" | "reschedule" | undefined): string {
  if (!finished) return "";
  return finished === "cancel"
    ? " The cancellation the client asked for, which waited for this, is done under the booking's terms as they stood then, and the client is emailed."
    : " The release for a reschedule code the client asked for, which waited for this, is done under the booking's terms as they stood then, and the client is emailed their code.";
}

/** Ask the card processor now whether the link was paid. */
export async function checkPayLinkAction(formData: FormData): Promise<void> {
  const ref = formText(formData.get("ref"));
  const page = appointmentPage(ref);
  const viewer = await requireStaff(page);
  const result = await checkBookingPayLink(await getDb(), viewer, ref, await payLinkDeps());
  if (!result.ok) redirect(withMessage(page, "error", result.message));
  flushEmailsSoon();
  redirect(
    withMessage(
      page,
      "notice",
      `${
        result.status === "paid"
          ? result.late
            ? result.late.made
              ? "The client's payment through the link was recorded after the booking ended: it is refunded to the card in full, and the client is told."
              : "The client's payment through the link was recorded after the booking ended. It is due back to the card in full, and the refund has not gone through yet: it is tried again by itself, and the client is told."
            : "The client has paid through the link. The payment is recorded."
          : result.status === "cancelled"
            ? "The link was cancelled at the card processor."
            : "The link has not been paid yet."
      }${finishedText(result.finished)}`,
    ),
  );
}

/** Withdraw the link, for example to record cash instead. A link that turns out to be paid is recorded as paid. */
export async function cancelPayLinkAction(formData: FormData): Promise<void> {
  const ref = formText(formData.get("ref"));
  const page = appointmentPage(ref);
  const viewer = await requireStaff(page);
  const result = await cancelPayLink(await getDb(), viewer, ref, await payLinkDeps());
  if (!result.ok) redirect(withMessage(page, "error", result.message));
  flushEmailsSoon();
  redirect(
    withMessage(
      page,
      "notice",
      result.outcome === "was_paid"
        ? "The client had already paid through the link: the payment is recorded, and nothing was cancelled."
        : "The payment link was cancelled. It can no longer be paid.",
    ),
  );
}

// ── The team's internal notes (the owners' Website Fixes of 2026-11-30, item 8) ──

/** Back to where the note was written, with the answer as the page's message, at the notes. */
const notesBack = (formData: FormData, ref: string) => backTo(formData, ref);
const toNotes = (back: string, ok: boolean, text: string) => `${withMessage(back, ok ? "notice" : "error", text)}#internal-notes`;

export async function addNoteAction(formData: FormData): Promise<void> {
  const ref = formText(formData.get("ref"));
  const back = notesBack(formData, ref);
  const viewer = await requireStaff(back);
  const result = await addNote(await getDb(), viewer, ref, formText(formData.get("body")), new Date());
  redirect(toNotes(back, result.ok, result.ok ? "Note added." : result.message));
}

export async function editNoteAction(formData: FormData): Promise<void> {
  const ref = formText(formData.get("ref"));
  const back = notesBack(formData, ref);
  const viewer = await requireStaff(back);
  const result = await editNote(await getDb(), viewer, ref, formText(formData.get("noteId")), formText(formData.get("body")), new Date());
  redirect(toNotes(back, result.ok, result.ok ? "Note saved." : result.message));
}

export async function deleteNoteAction(formData: FormData): Promise<void> {
  const ref = formText(formData.get("ref"));
  const back = notesBack(formData, ref);
  const viewer = await requireStaff(back);
  const result = await deleteNote(await getDb(), viewer, ref, formText(formData.get("noteId")));
  redirect(toNotes(back, result.ok, result.ok ? "Note deleted." : result.message));
}
