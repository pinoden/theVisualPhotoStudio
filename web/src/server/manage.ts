import { and, asc, eq, inArray, isNotNull, isNull, max, ne, sql } from "drizzle-orm";
import { SERVICE_WORDS, type BookPath } from "@/lib/domain/services";
import { addons, bookingAddons, bookingEvents, bookings, membershipMinutes, payments, promoCodes, refunds, studioHolds, studios } from "@/db/schema";
import type { Db, DbLike } from "@/db/client";
import { labelOf } from "@/lib/domain/labels";
import { formatCents } from "@/lib/domain/pricing";
import { MANUAL_PROVIDER } from "@/lib/payment-methods";
import { durationLabel } from "@/lib/domain/time";
import { count, hoursInWords } from "@/lib/words";
import {
  afterFee,
  cancellationOutcome,
  codeComesBack,
  rescheduleOutcome,
  savingWords,
  WEEKDAYS_ONLY_TEXT,
  type BookingFacts,
  type CancelBlock,
  type CancelOutcome,
  type RescheduleBlock,
  type RescheduleOutcome,
} from "@/lib/domain/policy";
import { WEEKDAYS_ONLY } from "@/lib/domain/promo-days";
import type { AuthUser } from "./auth";
import { isBookingRef } from "@/lib/booking-ref";
import { tokenMatches } from "./bookings";
import { clearRefundSuggestion, suggestRefund } from "./refund-suggestions";
import {
  cancellationEmail,
  codeRefundEmail,
  ownerHandRefundNotice,
  ownerRefundNotice,
  ownerRefundWaitingNotice,
  ownerUnseenLinkNotice,
  queueEmail,
  refundNotYetEmail,
  suggestedRefundSentEmail,
  replaceQueuedEmail,
  rescheduleCodeEmail,
  type RefundState,
} from "./email";
import { BY_CUSTOMER, BY_STUDIO, BY_SYSTEM, recordEvent } from "./history";
import { releaseHolds } from "./holds";
import { creditLeftCentsByBooking, handPaidPlaceOf, heldCentsByBooking, netCardPaidCents, paidAtStudioCents } from "./money";
import {
  closePayLinkOf,
  lookAtPayLink,
  openPayLinkOf,
  PAGE_WAIT_SECONDS,
  withinSeconds,
  type LinkLook,
  type PayLinkDeps,
  type PayLinkView,
  type UnseenLink,
} from "./pay-links";
import type { PaymentProvider } from "./payments";
import { issuePetCredit, petCreditOf, petFeeCentsOf, petFeeReturnedCents, studioRefundableCents } from "./pet-fee";
import { issuePromo, pendingRescheduleCodeOf, rescheduleCodeOf, restorePromo, spendable, takeOffRescheduleCode, takeOffPendingRescheduleCode, voidPendingRescheduleCode, type RescheduleCode } from "./promos";
import { loadSettings, type Settings } from "./settings";
import { termsFor } from "./terms";
import { formatInstant } from "./tz";
import { sessionServiceOf } from "./availability";

/**
 * Changing a booking after it was made: cancelling (with the refund the
 * policy allows, sent automatically), turning it into a reschedule code, and
 * the owner's manual refunds.
 */
type BookingRow = typeof bookings.$inferSelect;

/** Who is asking. Every function here checks it against the booking. */
export type Actor =
  | { kind: "token"; token: string } // the secret link from the confirmation email
  | { kind: "customer"; email: string } // a signed-in customer
  | { kind: "owner" };

export interface ManageDeps {
  now: Date;
  /** null when no processor is configured: refunds wait as pending. */
  payments: PaymentProvider | null;
  /** Where refund notices go. */
  ownerEmail: string | null;
  baseUrl: string;
}

/** Whether `actor` may act on `booking`: its client, by its link or signed in, or an owner. */
export function mayAct(booking: BookingRow, actor: Actor): boolean {
  switch (actor.kind) {
    case "owner":
      return true;
    case "customer":
      return booking.customerEmail === actor.email.trim().toLowerCase();
    case "token":
      return tokenMatches(booking, actor.token);
  }
}

export { netCardPaidCents } from "./money";

/** A discount off the studio price, with the sales tax it saved, when the booking's studio price is taxed. */
function withTaxOn(discountCents: number, booking: Pick<BookingRow, "taxBasisPoints" | "taxStudio">): number {
  return booking.taxStudio ? discountCents + Math.round((discountCents * booking.taxBasisPoints) / 10_000) : discountCents;
}

async function factsFor(db: DbLike, booking: BookingRow): Promise<BookingFacts> {
  const petFeeCents = await petFeeCentsOf(db, booking.id);
  const [code] = booking.promoCodeId
    ? await db.select({ source: promoCodes.source }).from(promoCodes).where(eq(promoCodes.id, booking.promoCodeId)).limit(1)
    : [];
  // What the card and the studio hold for it. A charge never travels into a refund or a reschedule code (question 36): it
  // is added once the visit has started, when a client can neither cancel for a refund nor move it, and a booking with
  // charges is not moved by the studio either (`moveBooking`, the tester's fourth pass of 2026-11-18).
  return {
    status: booking.status,
    startAt: booking.startAt,
    rescheduledCount: booking.rescheduledCount,
    madeWithRescheduleCode: code?.source === "reschedule",
    cardPaidCents: await netCardPaidCents(db, booking.id),
    creditAppliedCents: booking.creditAppliedCents,
    // promoDiscountCents holds whatever the code took off: for a credit code that is the credit itself. A discount came
    // off the studio price before sales tax, so it saved its tax too: a reschedule code carries both, or the same
    // booking at a new time, taxed on its whole price and paid with the code, would owe the tax on the discount.
    discountCents: withTaxOn(booking.promoDiscountCents - booking.creditAppliedCents, booking),
    // And so did a sale: it lowered the studio price before the tax.
    saleCents: withTaxOn(booking.saleCents, booking),
    petFeeCents,
    petCreditGiven: petFeeCents > 0 && (await petCreditOf(db, booking.id)) !== null,
    paidAtStudioCents: await paidAtStudioCents(db, booking.id),
    membershipMinutes: booking.membershipMinutes,
    // A rental booked for a weekday: its code is for weekdays, while the booking's terms say so (`rescheduleOutcome`).
    weekdayRental: booking.photographerId === null && booking.pricedAs === "weekday",
    // What it was paid beyond its price, which a cancellation gives back whole (question 164).
    beyondPriceCents: (await creditLeftCentsByBooking(db, [booking])).get(booking.id) ?? 0,
  };
}

export interface ManageOptions {
  cancel: CancelOutcome;
  reschedule: RescheduleOutcome;
}

// ── Membership minutes on a cancellation (follow-up 3) ───────────────────────

/**
 * Whether cancelling now gives a booking's membership minutes back: by the client, at least `memberReturnHours` before
 * the start, as the booking's own terms say (the owner's answer of 2026-11-18); by the studio, whenever the visit has
 * not started, as the studio's cancellation gives a code back then.
 */
function minutesComeBack(booking: Pick<BookingRow, "membershipMinutes" | "startAt">, terms: Pick<Settings, "memberReturnHours">, now: Date, byStudio: boolean): boolean {
  if (booking.membershipMinutes <= 0) return false;
  const ahead = booking.startAt.getTime() - now.getTime();
  return byStudio ? ahead > 0 : ahead >= terms.memberReturnHours * 3_600_000;
}

/** What cancelling now does with the booking's membership minutes, in a sentence. "" for a booking without any. */
function minutesOnCancelText(booking: Pick<BookingRow, "membershipMinutes" | "startAt">, terms: Pick<Settings, "memberReturnHours">, now: Date, byStudio: boolean): string {
  if (booking.membershipMinutes <= 0) return "";
  const used = `The membership time it used (${durationLabel(booking.membershipMinutes)})`;
  if (minutesComeBack(booking, terms, now, byStudio)) return `${used} goes back to your membership.`;
  return byStudio ? "" : `${used} is not given back, as the booking is cancelled less than ${hoursInWords(terms.memberReturnHours)} before it starts.`;
}

/**
 * What a cancellation by the client does with the code or studio credit the booking was made with, when it uses it up
 * (`codeComesBack` in src/lib/domain/policy.ts): said before they cancel, as part of what they agree to, and in the
 * email. "" when no code was used, when it comes back (said once it has, `CODE_BACK`), when the studio cancels, and for
 * a reschedule code, whose booking the terms already say is not refunded.
 */
/** Issue the credit code a late cancellation gives (`CancelOutcome.why` "code"): the client's own, for what was paid. */
async function issueLateCancelCode(
  tx: DbLike,
  booking: BookingRow,
  decision: Extract<CancelOutcome, { allowed: true }>,
  terms: Settings,
  deps: ManageDeps,
): Promise<{ code: string; expiresAt: Date; bookUrl: string }> {
  const expiresAt = new Date(deps.now.getTime() + terms.creditValidDays * 86_400_000);
  // A session's credit is for sessions of either kind, as a reschedule code's is; its link leads to its own booking page.
  const service = await sessionServiceOf(tx, booking.photographerId);
  const bookPath: BookPath = service ? SERVICE_WORDS[service].bookPath : "/book";
  const issued = await issuePromo(tx, {
    kind: "amount",
    value: decision.codeCents!,
    source: "cancel",
    photographyOnly: booking.photographerId !== null,
    email: booking.customerEmail,
    holderName: booking.customerName,
    expiresAt,
    maxUses: 1_000_000, // limited by the money left on it, not by a count
    originBookingId: booking.id,
    note: `Credit from ${booking.ref}, cancelled too late for a refund`,
    issuedAt: deps.now,
    bookingDays: decision.weekdaysOnly ? WEEKDAYS_ONLY : null,
  });
  if (!issued) throw new Error(`A late cancellation's code already exists for ${booking.ref}.`);
  return { code: issued.code, expiresAt, bookUrl: `${deps.baseUrl.replace(/\/$/, "")}${bookPath}` };
}

/** The code a late cancellation gave, for the page and the email: the code, until when, and where to book with it. */
function lateCodeLines(code: { code: string; expiresAt: Date; bookUrl: string }): string[] {
  return [`Your code is ${code.code}, valid until ${formatInstant(code.expiresAt)}. Book at ${code.bookUrl} and enter it at checkout, with this email address.`];
}

/** What a client is asked to do about studio credit a cancellation does not give back. */
const CREDIT_ASK_STUDIO = "Please contact the studio about it: we look at each case.";

function codeOnCancelText(
  booking: Pick<BookingRow, "promoCodeId" | "promoDiscountCents" | "creditAppliedCents">,
  facts: Pick<BookingFacts, "startAt" | "rescheduledCount" | "madeWithRescheduleCode">,
  terms: Pick<Settings, "refundWindowHours" | "lateCancelKeepsCode">,
  now: Date,
  byStudio: boolean,
  /** The cancellation gives a credit code for what was paid (`why` "code"): studio credit paid toward it is in the code. */
  intoCode = false,
): string {
  if (byStudio || !booking.promoCodeId || booking.promoDiscountCents <= 0 || facts.madeWithRescheduleCode) return "";
  if (codeComesBack(facts, now, terms)) return "";
  if (intoCode && booking.creditAppliedCents > 0) return "";
  const why = facts.rescheduledCount > 0 ? "as the booking was moved" : `as the booking is cancelled less than ${hoursInWords(terms.refundWindowHours)} before it starts`;
  // Studio credit is not given back by itself then, but it is not lost either: the studio decides each case (the owner,
  // 2026-11-28: "we should not issue them studio credit right away. We will decide it on case to case basics, so they
  // should receive an email to contact the studio"; question 89). The owners give it back under Admin → Codes.
  if (booking.creditAppliedCents > 0) {
    return `The ${formatCents(booking.creditAppliedCents)} of studio credit this booking was paid with is not given back automatically, ${why}. ${CREDIT_ASK_STUDIO}`;
  }
  return `The code you used for this booking is not given back, ${why}.`;
}

/** Give a cancelled booking's membership minutes back: a line of `membership_minutes`, which adds them to what is left. */
async function giveMinutesBack(tx: DbLike, booking: BookingRow, actor: string): Promise<void> {
  await tx.insert(membershipMinutes).values({
    membershipId: booking.membershipId!,
    minutes: booking.membershipMinutes,
    kind: "returned",
    bookingId: booking.id,
    note: `Booking ${booking.ref} cancelled`,
    actor,
  });
}

async function manageContext(
  db: DbLike,
  ref: string,
  actor: Actor,
  now: Date,
): Promise<{ options: ManageOptions; terms: Settings; heldCents: number; booking: BookingRow; facts: BookingFacts } | null> {
  if (!isBookingRef(ref)) return null;
  const [booking] = await db.select().from(bookings).where(eq(bookings.ref, ref)).limit(1);
  if (!booking || !mayAct(booking, actor)) return null;
  const settings = await loadSettings(db);
  const terms = termsFor(booking, settings);
  const facts = await factsFor(db, booking);
  return {
    options: { cancel: cancellationOutcome(facts, now, terms), reschedule: rescheduleOutcome(facts, now, terms, settings) },
    terms,
    heldCents: await heldCentsOf(db, booking.id, now),
    booking,
    facts,
  };
}

/** What the booking's card holds reserved, not taken yet (`heldCentsByBooking`): it is not money paid. */
async function heldCentsOf(db: DbLike, bookingId: string, now: Date): Promise<number> {
  return (await heldCentsByBooking(db, [bookingId], now)).get(bookingId) ?? 0;
}

/** What would happen if the customer cancelled or moved this booking right now. */
export async function getManageOptions(db: DbLike, ref: string, actor: Actor, now: Date): Promise<ManageOptions | null> {
  return (await manageContext(db, ref, actor, now))?.options ?? null;
}

/** The same options in words, ready to show next to the buttons. */
export interface ManageChoices {
  cancel: { allowed: boolean; text: string };
  /**
   * `offered` is false when the owner has switched moving off: there is then no Reschedule button. `contact` is true
   * when it cannot be moved online but the studio can move it: the client is asked to call, text or write (the owners'
   * Website Fixes of 2026-11-30, item 18, in place of a request sent through the website).
   */
  reschedule: { allowed: boolean; text: string; offered: boolean; contact: boolean };
}

/** The reasons a booking is not moved online that the studio can still move it for: the client is asked to contact it. */
const ASK_THE_STUDIO: ReadonlySet<RescheduleBlock> = new Set(["not_offered", "too_late", "limit_reached", "membership"]);

/** `heldCents`: what the booking's card holds, not taken yet, which the words say what becomes of. */
function describeManageOptions(options: ManageOptions, settings: Settings, heldCents = 0, place = "at the studio"): ManageChoices {
  return {
    cancel: options.cancel.allowed
      ? { allowed: true, text: cancelOutcomeText(options.cancel, settings, {}, heldCents, place) }
      : { allowed: false, text: cancelBlockText(options.cancel.reason) },
    reschedule: options.reschedule.allowed
      ? { allowed: true, offered: true, contact: false, text: rescheduleOfferText(options.reschedule, settings) }
      : {
          allowed: false,
          offered: options.reschedule.reason !== "not_offered",
          contact: ASK_THE_STUDIO.has(options.reschedule.reason),
          text: rescheduleBlockText(options.reschedule.reason, settings, heldCents),
        },
  };
}

/** What moving a booking gives the customer, said before they confirm. */
function rescheduleOfferText(
  outcome: Extract<RescheduleOutcome, { allowed: true }>,
  settings: Pick<Settings, "creditValidDays">,
): string {
  const discount = outcome.discountCents > 0 ? ` That is what you paid plus the ${formatCents(outcome.discountCents)} ${savingWords(outcome)} took off.` : "";
  // The client is told, before they use it, that the new booking cannot be moved online, and what the studio's move costs.
  const next = outcome.nextMovable
    ? ""
    : outcome.nextFeeCents > 0
      ? ` The new booking cannot be moved online again: the studio moves it for you, for ${formatCents(outcome.nextFeeCents)} each time.`
      : " The new booking cannot be moved online again.";
  const days = outcome.weekdaysOnly ? ` ${WEEKDAYS_ONLY_TEXT}` : "";
  // The new time is chosen first (question 175): the booking keeps its time until the new one is confirmed.
  return `You will get a code worth ${formatCents(outcome.creditCents)}, valid for ${count(settings.creditValidDays, "day")}, to book your new time with. This booking keeps its time until the new booking is confirmed; then it is released.${discount}${days} A booking made with the code cannot be refunded.${next}`;
}

/** What cancelling or moving would do, in words. A page asks `noticeBookingPayments` first, so that this counts a link just paid. */
export async function getManageChoices(db: DbLike, ref: string, actor: Actor, now: Date): Promise<ManageChoices | null> {
  const context = await manageContext(db, ref, actor, now);
  if (!context) return null;
  // Where the money to be given back by hand was paid: the same words as the cancellation itself uses (`cancelBooking`).
  const place = context.options.cancel.allowed && context.options.cancel.byHandCents > 0 ? await handPaidPlaceOf(db, context.booking.id) : undefined;
  const choices = describeManageOptions(context.options, context.terms, context.heldCents, place);
  // What becomes of membership minutes, and of a code or credit that is used up, is part of what the client is told,
  // and agrees to, before cancelling.
  const byStudio = actor.kind === "owner";
  const more = choices.cancel.allowed
    ? [minutesOnCancelText(context.booking, context.terms, now, byStudio), codeOnCancelText(context.booking, context.facts, context.terms, now, byStudio, context.options.cancel.allowed && context.options.cancel.why === "code")].filter(Boolean)
    : [];
  // Equipment it reserved is released with it (question 155): the client is told before they confirm, and reserves it
  // again with the new booking, where what is free at the new time is shown.
  const equipment = choices.reschedule.allowed && (await holdsEquipment(db, context.booking.id));
  // A code asked for already (question 175): the same one is shown again, and the booking keeps its time.
  const pending = choices.reschedule.allowed ? await pendingRescheduleCodeOf(db, context.booking.id) : null;
  if (pending) {
    return {
      ...choices,
      cancel: choices.cancel.allowed ? { ...choices.cancel, text: [choices.cancel.text, ...more, PENDING_CODE_ON_CANCEL].filter(Boolean).join(" ") } : choices.cancel,
      reschedule: {
        ...choices.reschedule,
        text: `You asked to reschedule this booking: your code ${pending.code} is worth ${formatCents(pending.value)}. Book your new time with it; this booking keeps its time until the new one is confirmed.`,
      },
    };
  }
  return {
    ...choices,
    cancel: more.length > 0 ? { ...choices.cancel, text: [choices.cancel.text, ...more].filter(Boolean).join(" ") } : choices.cancel,
    reschedule: equipment ? { ...choices.reschedule, text: `${choices.reschedule.text} ${EQUIPMENT_RELEASED_TEXT}` } : choices.reschedule,
  };
}

/**
 * Where a client books the new time of a reschedule (questions 175 and 168): the booking screen with the booking's
 * studios, length and add-ons chosen, and its code filled in. The screen shows what of them is not free at the new time.
 */
async function rescheduleLink(db: DbLike, bookingId: string, bookPath: BookPath, code: string): Promise<string> {
  const held = await db
    .selectDistinct({ slug: studios.slug })
    .from(studioHolds)
    .innerJoin(studios, eq(studios.id, studioHolds.studioId))
    .where(eq(studioHolds.bookingId, bookingId));
  const [booking] = await db.select({ minutes: bookings.durationMinutes }).from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  const taken = await db.select({ id: bookingAddons.addonId, quantity: bookingAddons.quantity }).from(bookingAddons).where(eq(bookingAddons.bookingId, bookingId));
  const query = new URLSearchParams();
  if (held.length > 0) query.set("studio", held.map((row) => row.slug).sort().join(","));
  if (booking) query.set("duration", String(booking.minutes));
  if (taken.length > 0) query.set("addons", taken.map((row) => `${row.id}:${row.quantity}`).join(","));
  query.set("code", code);
  return `${bookPath}?${query.toString()}`;
}

/** Said before a client cancels a booking whose reschedule code was asked for and not used yet. */
const PENDING_CODE_ON_CANCEL = "Its reschedule code is cancelled with it.";

/** Said before a client moves a booking with reserved equipment (question 168): it is chosen again for the new time. */
export const EQUIPMENT_RELEASED_TEXT =
  "The equipment you reserved is chosen again for your new time; if an item is not free then, you are told before you book.";

/** Whether a booking holds complimentary or premium equipment, which a release lets go (`EQUIPMENT_RELEASED_TEXT`). */
async function holdsEquipment(db: DbLike, bookingId: string): Promise<boolean> {
  const rows = await db
    .select({ id: bookingAddons.addonId })
    .from(bookingAddons)
    .innerJoin(addons, eq(addons.id, bookingAddons.addonId))
    .where(and(eq(bookingAddons.bookingId, bookingId), inArray(addons.category, ["complimentary", "premium"])))
    .limit(1);
  return rows.length > 0;
}

const NOT_CHANGEABLE = "This booking can no longer be changed.";

/**
 * A booking that stopped being confirmed while the client's page was open,
 * said as what became of it: their own request did nothing.
 */
function endedText(booking: { status: string; cancelReason: string | null }): string {
  const look = " Reload the page to see it as it is now.";
  switch (booking.status) {
    case "cancelled":
      return booking.cancelReason === "rescheduled"
        ? `This booking was released for a reschedule code meanwhile, so nothing more was done.${look}`
        : `This booking was cancelled meanwhile, so nothing more was done.${look}`;
    case "completed":
      return "This visit has taken place, so the booking can no longer be changed online.";
    case "no_show":
      return "This booking was marked as missed, so it can no longer be changed online. Please call the studio.";
    default:
      return `${NOT_CHANGEABLE}${look}`;
  }
}

function cancelBlockText(reason: CancelBlock): string {
  return reason === "already_started" ? "This booking has already started." : NOT_CHANGEABLE;
}

function rescheduleBlockText(
  reason: RescheduleBlock,
  settings: Pick<Settings, "rescheduleCutoffHours" | "rescheduleFeeCents" | "memberReturnHours">,
  heldCents = 0,
): string {
  switch (reason) {
    case "membership":
      return `A booking made with membership hours is moved by cancelling it and booking the new time: its hours go back to your membership when it is cancelled at least ${hoursInWords(settings.memberReturnHours)} before it starts.`;
    case "already_started":
      return "This booking has already started.";
    case "not_confirmed":
      return NOT_CHANGEABLE;
    case "not_offered":
      return "Bookings cannot be moved online.";
    case "too_late":
      return `Bookings can be moved online until ${hoursInWords(settings.rescheduleCutoffHours)} before they start.`;
    case "limit_reached":
      // The owners' decision of 2026-11-20: a client moves a booking online once, and the studio makes any later move.
      return settings.rescheduleFeeCents > 0
        ? `This booking was already moved, so it cannot be moved again online. The studio can move it for you: each further move costs ${formatCents(settings.rescheduleFeeCents)}.`
        : "This booking was already moved, so it cannot be moved again online.";
    case "nothing_paid":
      // The card holds the amount, and taking it did not go through yet: it is not money paid.
      return heldCents > 0
        ? `Nothing was charged for this booking yet: the ${formatCents(heldCents)} your card holds for it has not been taken, so there is no credit to move. You can cancel it, which releases that amount, and book again.`
        : "Nothing was paid for this booking, so there is no credit to move. You can cancel it and book again.";
  }
}

/**
 * What a cancellation leaves to the studio to refund by hand, of what was
 * paid at the studio, or through Acuity for an imported appointment (`place`,
 * `handPaidPlaceOf`): the amount after the fee. A fee of 100% keeps it all,
 * and then there is nothing to ask the studio for.
 */
function handRefundSentence(byHandCents: number, settings: Pick<Settings, "refundFeePercent">, place: string): string {
  const back = afterFee(byHandCents, settings.refundFeePercent);
  if (back <= 0) {
    return `Of what you paid ${place} (${formatCents(byHandCents)}), nothing is refunded: the ${settings.refundFeePercent}% processing fee is not refundable.`;
  }
  const fee = back < byHandCents ? ` (${formatCents(byHandCents)}, less the ${settings.refundFeePercent}% processing fee)` : "";
  return `Of what you paid ${place}, ${formatCents(back)} is refunded${fee}: that cannot be sent back online, so please contact the studio about it.`;
}

/**
 * The pet fee coming back as credit: the whole fee, or part of it, when part
 * was refunded to the card already or only part of it was paid. A booking
 * with no card payment is not told about a card.
 */
function petCreditSentence(outcome: Extract<CancelOutcome, { allowed: true }>): string {
  const card = outcome.why === "paid_at_studio" ? "" : " to your card";
  return outcome.petFeeCents === undefined || outcome.creditCents === outcome.petFeeCents
    ? `The pet fee (${formatCents(outcome.creditCents)}) is not refunded${card}: it is returned as studio credit, and we email you the code.`
    : `Of the pet fee, ${formatCents(outcome.creditCents)} is returned to you as studio credit, not${card || " refunded"}, and we email you the code.`;
}

/**
 * Plain words for why a cancellation refunds what it does. `without` leaves
 * out what an email says in words of its own: the card refund, which it says
 * once it knows whether the refund went through, and the pet fee's credit,
 * which it gives with its code.
 */
export function cancelOutcomeText(
  outcome: Extract<CancelOutcome, { allowed: true }>,
  settings: Settings,
  without: { card?: boolean; pet?: boolean } = {},
  /** What the booking's card holds, not taken yet: released by a cancellation, which says so. */
  heldCents = 0,
  /** Where the money recorded by hand was paid (`handPaidPlaceOf`). */
  place = "at the studio",
): string {
  const onCard = outcome.beyondCents ?? 0;
  const byHand = outcome.beyondByHandCents ?? 0;
  if (onCard + byHand <= 0) return termsText(outcome, settings, without, heldCents, place);
  // What was paid beyond the booking's price comes back whole, whatever the terms say of the price (question 164): said
  // after the terms' own words, which are for what was paid for the booking.
  const forPrice = { ...outcome, refundCents: outcome.refundCents - onCard };
  const givesToCard = outcome.why === "refund" && forPrice.refundCents > 0;
  const card =
    onCard <= 0
      ? ""
      : givesToCard
        ? `Of the refund to your card, ${formatCents(onCard)} is what you paid beyond the booking's price: that part comes back in full.`
        : outcome.why === "nothing_paid"
          ? `The ${formatCents(onCard)} you paid beyond the booking's price is refunded to your card in full.`
          : `That is for the booking's own price: the ${formatCents(onCard)} you paid beyond it is refunded to your card in full.`;
  const hand = byHand > 0 ? `The ${formatCents(byHand)} you paid ${place} beyond the booking's price is yours in full: that cannot be sent back online, so please contact the studio about it.` : "";
  // The terms' sentence says the whole refund to the card where they give one, and nothing about a card they give nothing to.
  const said = outcome.why === "nothing_paid" ? "" : termsText(givesToCard ? outcome : forPrice, settings, without, heldCents, place);
  // Where the terms give the card nothing, they say so of the price only: the card does get the part beyond it (the test
  // session of 2026-12-05 read "A refund of $10.65 is on its way to your card." and then "Nothing is refunded to your card").
  const terms = onCard > 0 && !givesToCard ? said.replace(/^Nothing is refunded to your card/, "Nothing of the booking's price is refunded to your card") : said;
  return [terms, card, hand].filter(Boolean).join(" ");
}

/** The terms' own words (`cancelOutcomeText`). */
function termsText(outcome: Extract<CancelOutcome, { allowed: true }>, settings: Settings, without: { card?: boolean; pet?: boolean }, heldCents: number, place: string): string {
  const pet = without.pet || outcome.creditCents <= 0 ? "" : petCreditSentence(outcome);
  const byHand = outcome.byHandCents > 0 ? handRefundSentence(outcome.byHandCents, settings, place) : "";
  switch (outcome.why) {
    case "refund": {
      // Only the pet fee was on the card, and an administrator has already returned it as credit.
      if (outcome.refundCents <= 0 && outcome.feeCents <= 0 && outcome.creditCents <= 0 && outcome.byHandCents <= 0) {
        return "Nothing is refunded to your card: what it paid was the pet fee, which was already returned to you as studio credit.";
      }
      const fee = `The ${settings.refundFeePercent}% processing fee (${formatCents(outcome.feeCents)}) is not refundable.`;
      // Every refund is made by a person (question 178): the client is told it is due, not that it is on its way (the
      // tester's pass A of 2026-12-11, F6), as the cancellation email says.
      const card =
        without.card || (outcome.refundCents <= 0 && outcome.feeCents <= 0)
          ? ""
          : outcome.refundCents <= 0
            ? // A fee of 100%: the card keeps nothing to give back.
              `Nothing is refunded to your card. ${fee}`
            : outcome.feeCents > 0
              ? `A refund of ${formatCents(outcome.refundCents)} to your card is due: the studio sends it, and lets you know when it is on its way. ${fee}`
              : `A refund of ${formatCents(outcome.refundCents)} to your card is due: the studio sends it, and lets you know when it is on its way.`;
      // The owner's rule: the pet fee is not refunded; when the pet does not come it becomes studio credit.
      return [card, pet, byHand].filter(Boolean).join(" ");
    }
    case "paid_at_studio": {
      if (outcome.creditCents <= 0 && outcome.byHandCents <= 0) {
        return "Nothing is to be refunded: what was paid was the pet fee, which was already returned to you as studio credit.";
      }
      return [byHand, pet].filter(Boolean).join(" ");
    }
    case "inside_window": {
      // With the credit code for a late cancellation on, the band after it: nothing, and an emergency is the owner's to
      // look at (the owner, 2026-11-28: "we can refund them everything if they have real emergency, but it is only a
      // real personal decision by the owner").
      const codeBand = settings.cancelCodeEnabled && settings.cancelCodeUntilHours < settings.refundWindowHours;
      return codeBand
        ? `No refund or credit is due, because the booking starts in less than ${hoursInWords(settings.cancelCodeUntilHours)}. If you have a real emergency, please contact the studio.`
        : `No refund is due, because the booking starts in less than ${hoursInWords(settings.refundWindowHours)}.`;
    }
    case "code":
      return `Nothing is refunded to your card, because the booking starts in less than ${hoursInWords(settings.refundWindowHours)}. What you paid, ${formatCents(outcome.codeCents ?? 0)}, is given to you as a credit code for a new booking, valid for ${count(settings.creditValidDays, "day")}.${outcome.weekdaysOnly ? ` ${WEEKDAYS_ONLY_TEXT}` : ""}`;
    case "rescheduled":
      return "No refund is due, because this booking was made with a reschedule code.";
    case "moved":
      return "No refund is due, because this booking was moved at your request: a moved booking is not refunded.";
    case "nothing_paid":
      return heldCents > 0
        ? `Nothing was charged to your card for this booking, so there is nothing to refund: the ${formatCents(heldCents)} it holds for it is released.`
        : "Nothing was charged to a card for this booking, so there is nothing to refund.";
  }
}

// ── Refund execution ─────────────────────────────────────────────────────────

/** The processor's own words, as a sentence of their own: with one full stop at the end, not two. */
function asSentence(words: string): string {
  const text = words.trim() || "No reason was given.";
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/**
 * Send one recorded refund to the processor. Safe to repeat: the refund's id
 * is the idempotency key, so the money moves at most once.
 */
export async function processRefund(db: Db, refundId: string, deps: ManageDeps): Promise<"succeeded" | "failed" | "waiting"> {
  const [row] = await db
    .select({
      refund: refunds,
      providerPaymentId: payments.providerPaymentId,
      provider: payments.provider,
      paymentId: payments.id,
      ref: bookings.ref,
      customer: bookings.customerName,
      bookingId: bookings.id,
      bookingStatus: bookings.status,
      bookingLabel: bookings.label,
    })
    .from(refunds)
    .innerJoin(payments, eq(payments.id, refunds.paymentId))
    .innerJoin(bookings, eq(bookings.id, payments.bookingId))
    .where(eq(refunds.id, refundId))
    .limit(1);
  if (!row) return "failed";
  if (row.refund.status === "succeeded") return "succeeded";
  if (!deps.payments) return waitForProcessor(db, row, "No card processor is set up now, so the refund waits: it is sent once one is.", deps);

  // A payment taken through another processor than the one set up now is unknown to this one, which is never asked
  // about it: its refund waits, untouched, for that processor to be set up again. (A database never holds test mode's
  // payments beside the live account's: src/server/test-mode.ts.) Not failed: an owner told to refund it by hand could
  // see it refunded a second time once the right processor is back.
  if (row.provider !== deps.payments.name) {
    return waitForProcessor(
      db,
      row,
      "Its payment was taken through another card processor, or Square account, than the one set up now, so the refund waits: it is sent once that one is set up again.",
      deps,
    );
  }
  const result = row.providerPaymentId
    ? await deps.payments.refund({
        paymentId: row.providerPaymentId,
        amountCents: row.refund.amountCents,
        idempotencyKey: row.refund.id,
        reason: row.refund.reason || `Refund for ${row.ref}`,
      })
    : ({ ok: false, message: "The payment has no processor id." } as const);

  const label = labelOf({ status: row.bookingStatus, label: row.bookingLabel });
  if (result.ok) {
    await db.transaction(async (tx) => {
      // Dated when the processor took it: a refund that went through when it was tried again belongs to that day. Made
      // from failed (it was told as not gone through, perhaps by an attempt beside this one) or from waiting, as it
      // stands now, not as it was read.
      const made = { status: "succeeded" as const, providerRefundId: result.refundId, error: null, settledAt: result.settled ? deps.now : null, createdAt: deps.now };
      const fromFailed = await tx
        .update(refunds)
        .set(made)
        .where(and(eq(refunds.id, refundId), eq(refunds.status, "failed")))
        .returning({ id: refunds.id });
      const fromWaiting =
        fromFailed.length > 0
          ? []
          : await tx
              .update(refunds)
              .set(made)
              .where(and(eq(refunds.id, refundId), eq(refunds.status, "pending")))
              .returning({ id: refunds.id });
      if (fromFailed.length + fromWaiting.length === 0) return; // another worker finished it first
      await tx
        .update(payments)
        .set({ refundedCents: sql`${payments.refundedCents} + ${row.refund.amountCents}` })
        .where(eq(payments.id, row.paymentId));
      // Its history said it did not go through: it says now that it did, after that line, whatever clock the attempt
      // that wrote it had (the scheduled task's and a request's are not the same).
      if (fromFailed.length > 0) {
        const [last] = await tx.select({ at: max(bookingEvents.at) }).from(bookingEvents).where(eq(bookingEvents.bookingId, row.bookingId));
        await recordEvent(tx, {
          bookingId: row.bookingId,
          from: label,
          to: label,
          actor: BY_SYSTEM,
          at: last?.at && last.at.getTime() >= deps.now.getTime() ? new Date(last.at.getTime() + 1) : deps.now,
          note: `The refund of ${formatCents(row.refund.amountCents)} went through when it was tried again`,
        });
      }
      if (deps.ownerEmail) {
        await queueEmail(
          tx,
          ownerRefundNotice({
            to: deps.ownerEmail,
            ref: row.ref,
            customer: row.customer,
            amountCents: row.refund.amountCents,
            automatic: row.refund.automatic,
            reason: row.refund.reason,
          }),
        );
      }
    });
    return "succeeded";
  }

  // Tell the owner the first time a refund fails, not on every retry: only the attempt that turns it from waiting to
  // failed does, so two attempts at once (the scheduled task beside the cancellation) tell once. Only a refund still
  // open becomes failed: one an owner recorded as made in Square while the processor was answering stays made. One
  // transaction: an attempt that goes through meanwhile waits for it, and its own line then comes after this one.
  return db.transaction(async (tx): Promise<"succeeded" | "failed"> => {
    const marked = await tx
      .update(refunds)
      .set({ status: "failed", error: result.message })
      .where(and(eq(refunds.id, refundId), eq(refunds.status, "pending")))
      .returning({ id: refunds.id });
    if (marked.length === 0) {
      const still = await tx
        .update(refunds)
        .set({ error: result.message })
        .where(and(eq(refunds.id, refundId), eq(refunds.status, "failed")))
        .returning({ id: refunds.id });
      // Made meanwhile, by another attempt or by hand in Square: it is not a failure.
      if (still.length === 0) {
        const [now] = await tx.select({ status: refunds.status }).from(refunds).where(eq(refunds.id, refundId)).limit(1);
        if (now?.status === "succeeded") return "succeeded";
      }
      return "failed";
    }
    // The booking's history says so, the first time: whatever happens to the refund later then reads in order.
    await recordEvent(tx, {
      bookingId: row.bookingId,
      from: label,
      to: label,
      actor: BY_SYSTEM,
      at: deps.now,
      note: `The refund of ${formatCents(row.refund.amountCents)} did not go through, and is tried again. The processor's answer: ${asSentence(result.message)}`,
    });
    if (deps.ownerEmail) {
      await queueEmail(
        tx,
        ownerRefundNotice({
          to: deps.ownerEmail,
          ref: row.ref,
          customer: row.customer,
          amountCents: row.refund.amountCents,
          automatic: row.refund.automatic,
          failedReason: result.message,
        }),
      );
    }
    return "failed";
  });
}

/**
 * A refund that cannot be sent with the processor set up now waits for the
 * right one, untouched (`processRefund`). It says why, where the owner sees
 * refunds that have not gone through, and the owner is emailed, once: the
 * client is told the studio knows.
 */
async function waitForProcessor(
  db: Db,
  row: { refund: { id: string; amountCents: number; error: string | null }; ref: string; customer: string },
  reason: string,
  deps: ManageDeps,
): Promise<"waiting"> {
  if (row.refund.error === reason) return "waiting";
  await db.transaction(async (tx) => {
    const marked = await tx
      .update(refunds)
      .set({ error: reason })
      .where(and(eq(refunds.id, row.refund.id), eq(refunds.status, "pending")))
      .returning({ id: refunds.id });
    if (marked.length > 0 && deps.ownerEmail) {
      await queueEmail(tx, ownerRefundWaitingNotice({ to: deps.ownerEmail, ref: row.ref, customer: row.customer, amountCents: row.refund.amountCents, reason }));
    }
  });
  return "waiting";
}

/**
 * Where the card refunds of one change stand together: `sent` when the
 * processor accepted each, `pending` when one did not go through (it is tried
 * again by the scheduled task), `waiting` when one waits for the card
 * processor its payment was taken through (it is sent once that one is set
 * up), `none` when nothing was due to a card.
 */
export type RefundsState = "sent" | "pending" | "waiting" | "none";

/** Send the refunds recorded for one change (`processRefund`), and say where they stand together. */
async function sendRefunds(db: Db, refundIds: string[], deps: ManageDeps): Promise<RefundsState> {
  if (refundIds.length === 0) return "none";
  let state: RefundsState = "sent";
  for (const id of refundIds) {
    const status = await processRefund(db, id, deps);
    if (status === "failed") state = "pending";
    else if (status === "waiting" && state === "sent") state = "waiting";
  }
  return state;
}

/**
 * Retry refunds that have not gone through. Run from the scheduled task. Only
 * refunds of payments the processor set up now took, and that stand: one of
 * another processor's waits for it, and keeps none of the others waiting.
 */
export async function retryOpenRefunds(db: Db, deps: ManageDeps): Promise<{ succeeded: number; failed: number }> {
  if (!deps.payments) return { succeeded: 0, failed: 0 };
  const open = await db
    .select({ id: refunds.id })
    .from(refunds)
    .innerJoin(payments, eq(payments.id, refunds.paymentId))
    .where(and(inArray(refunds.status, ["pending", "failed"]), eq(payments.provider, deps.payments.name), eq(payments.status, "succeeded")))
    .limit(50);
  let succeeded = 0;
  let failed = 0;
  for (const { id } of open) {
    const status = await processRefund(db, id, deps);
    if (status === "succeeded") succeeded++;
    else if (status === "failed") failed++;
  }
  return { succeeded, failed };
}

/**
 * Ask the processor about the refunds it accepted without completing them.
 * One that completed is marked so. One it rejected after all becomes failed:
 * the money did not go back, so the payment's refunded amount is taken down
 * again and the owner is told, as when a refund fails at once; it is then
 * retried with the others (`retryOpenRefunds`). Run from the scheduled task.
 */
export async function checkUnsettledRefunds(db: Db, deps: ManageDeps): Promise<{ settled: number; rejected: number }> {
  if (!deps.payments) return { settled: 0, rejected: 0 };
  const open = await db
    .select({
      refund: refunds,
      paymentId: payments.id,
      ref: bookings.ref,
      customer: bookings.customerName,
      bookingId: bookings.id,
      bookingStatus: bookings.status,
      bookingLabel: bookings.label,
    })
    .from(refunds)
    .innerJoin(payments, eq(payments.id, refunds.paymentId))
    .innerJoin(bookings, eq(bookings.id, payments.bookingId))
    // Only the processor set up now is asked, about its own refunds: another's would not know them.
    .where(
      and(eq(refunds.status, "succeeded"), isNull(refunds.settledAt), isNotNull(refunds.providerRefundId), eq(payments.provider, deps.payments.name)),
    )
    .limit(50);
  let settled = 0;
  let rejected = 0;
  for (const row of open) {
    const answer = await deps.payments.refundState(row.refund.providerRefundId!);
    if (answer.state === "completed") {
      await db.update(refunds).set({ settledAt: deps.now }).where(and(eq(refunds.id, row.refund.id), isNull(refunds.settledAt)));
      settled++;
    } else if (answer.state === "rejected") {
      const done = await db.transaction(async (tx) => {
        const updated = await tx
          .update(refunds)
          .set({ status: "failed", error: answer.message })
          .where(and(eq(refunds.id, row.refund.id), eq(refunds.status, "succeeded")))
          .returning({ id: refunds.id });
        if (updated.length === 0) return false; // another worker got there first
        await tx
          .update(payments)
          .set({ refundedCents: sql`${payments.refundedCents} - ${row.refund.amountCents}` })
          .where(eq(payments.id, row.paymentId));
        const label = labelOf({ status: row.bookingStatus, label: row.bookingLabel });
        await recordEvent(tx, {
          bookingId: row.bookingId,
          from: label,
          to: label,
          actor: BY_SYSTEM,
          at: deps.now,
          note: `Square accepted the refund of ${formatCents(row.refund.amountCents)}, then did not make it, and it is tried again. Its answer: ${asSentence(answer.message)}`,
        });
        if (deps.ownerEmail) {
          await queueEmail(
            tx,
            ownerRefundNotice({
              to: deps.ownerEmail,
              ref: row.ref,
              customer: row.customer,
              amountCents: row.refund.amountCents,
              automatic: row.refund.automatic,
              failedReason: `Square accepted the refund, then did not make it. Its answer: ${asSentence(answer.message)}`,
            }),
          );
        }
        return true;
      });
      if (done) rejected++;
    }
  }
  return { settled, rejected };
}

export type HandRefundResult = { ok: true } | { ok: false; reason: "forbidden" | "not_found" | "not_failed"; message: string };

/**
 * An owner refunded a payment by hand in Square after the site could not:
 * Square answers a refund it rejected the same way each time it is tried
 * again. The refund the site recorded then counts as made. It is no longer
 * tried again or listed as a problem, the payment's refunded amount includes
 * it, receipts show it, and the booking's history says who recorded it.
 *
 * Only for a refund that failed. One still waiting may yet be sent by the
 * site, and the money would then go back twice.
 */
export async function recordRefundMadeInSquare(db: Db, viewer: AuthUser, refundId: string, now: Date): Promise<HandRefundResult> {
  if (viewer.role !== "owner") return { ok: false, reason: "forbidden", message: "Only an owner can record a refund made in Square." };
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(refundId)) {
    return { ok: false, reason: "not_found", message: "That refund was not found." };
  }
  return db.transaction(async (tx): Promise<HandRefundResult> => {
    // Locked, so the scheduled task cannot send it while it is recorded as made.
    const [refund] = await tx.select().from(refunds).where(eq(refunds.id, refundId)).for("update").limit(1);
    if (!refund) return { ok: false, reason: "not_found", message: "That refund was not found." };
    if (refund.status !== "failed") {
      return {
        ok: false,
        reason: "not_failed",
        message: refund.status === "succeeded" ? "That refund is made already." : "That refund has not failed: the site may still send it. Only a refund that failed can be recorded as made in Square.",
      };
    }
    const [payment] = await tx.select().from(payments).where(eq(payments.id, refund.paymentId)).for("update").limit(1);
    if (!payment || payment.refundedCents + refund.amountCents > payment.amountCents) {
      return { ok: false, reason: "not_failed", message: "That is more than the payment still holds: it cannot be recorded as made." };
    }
    // Made now, by hand: its date on receipts and in the year's statement is today's.
    await tx.update(refunds).set({ status: "succeeded", settledAt: now, createdAt: now, error: null }).where(eq(refunds.id, refund.id));
    await tx
      .update(payments)
      .set({ refundedCents: sql`${payments.refundedCents} + ${refund.amountCents}` })
      .where(eq(payments.id, refund.paymentId));
    const [booking] = await tx
      .select()
      .from(bookings)
      .innerJoin(payments, eq(payments.bookingId, bookings.id))
      .where(eq(payments.id, refund.paymentId))
      .limit(1);
    if (booking) {
      const label = labelOf(booking.bookings);
      await recordEvent(tx, {
        bookingId: booking.bookings.id,
        from: label,
        to: label,
        actor: viewer.email,
        at: now,
        note: `A refund of ${formatCents(refund.amountCents)} that the site could not make was made by hand in Square`,
      });
    }
    return { ok: true };
  });
}

/**
 * An owner decides not to make the refund the site suggested (question 178): it is taken off the list, and the
 * booking's history says so. Answers false when there was none.
 */
export async function declineRefundSuggestion(db: Db, ref: string, actor: string, now: Date): Promise<boolean> {
  if (!isBookingRef(ref)) return false;
  return db.transaction(async (tx) => {
    const [booking] = await tx.select().from(bookings).where(eq(bookings.ref, ref)).for("update").limit(1);
    if (!booking) return false;
    const was = await clearRefundSuggestion(tx, booking.id);
    if (!was) return false;
    const label = labelOf(booking);
    await recordEvent(tx, { bookingId: booking.id, from: label, to: label, actor, at: now, note: `Suggested refund of ${formatCents(was.cents)} not made: decided by the studio` });
    return true;
  });
}

/** Why a cancellation suggests the refund it does, in a line for the owners (`suggestRefund`). */
function suggestionWhy(
  booking: { ref: string; startAt: Date },
  decision: Extract<CancelOutcome, { allowed: true }>,
  terms: Pick<Settings, "refundFeePercent">,
  byStudio: boolean,
  now: Date,
): string {
  const hoursAhead = Math.max(0, Math.floor((booking.startAt.getTime() - now.getTime()) / 3_600_000));
  const ahead = hoursAhead >= 48 ? `${Math.floor(hoursAhead / 24)} days` : `${hoursAhead} hours`;
  // The amount already has the fee taken off: said so, not as something to take off again (the tester, F6).
  const fee = decision.feeCents > 0 ? ` (the ${terms.refundFeePercent}% processing fee, ${formatCents(decision.feeCents)}, already taken off)` : "";
  const beyond = decision.beyondCents ? `; of it, ${formatCents(decision.beyondCents)} was paid beyond the booking's price and comes back in full` : "";
  return `${byStudio ? "The studio cancelled" : "The client cancelled"} booking ${booking.ref} ${ahead} before it starts: the policies give back ${formatCents(decision.refundCents)} to the card${fee}${beyond}.`;
}

/** Record refunds of `totalCents` against a booking's payments, newest payment first. */
async function recordRefunds(
  tx: DbLike,
  bookingId: string,
  totalCents: number,
  reason: string,
  automatic: boolean,
  /** The part of it that gives back what the booking was paid beyond its price (`refunds.credit_cents`, follow-up 5). */
  creditCents = 0,
): Promise<string[]> {
  if (totalCents <= 0) return [];
  let credit = Math.min(creditCents, totalCents);
  // Only card payments made through the site: money taken at the studio cannot be sent back from here.
  const paid = await tx
    .select()
    .from(payments)
    .where(and(eq(payments.bookingId, bookingId), eq(payments.status, "succeeded"), ne(payments.provider, MANUAL_PROVIDER)))
    .orderBy(sql`${payments.createdAt} desc`);
  const ids: string[] = [];
  let left = totalCents;
  for (const payment of paid) {
    if (left <= 0) break;
    const [{ already }] = await tx
      .select({ already: sql<number>`coalesce(sum(${refunds.amountCents}), 0)::int` })
      .from(refunds)
      // A refund that failed is owed, and still counts: it is tried again until it is made.
      .where(and(eq(refunds.paymentId, payment.id), inArray(refunds.status, ["pending", "succeeded", "failed"])));
    const amount = Math.min(left, payment.amountCents - already);
    if (amount <= 0) continue;
    const ofCredit = Math.min(credit, amount);
    const [refund] = await tx
      .insert(refunds)
      .values({ paymentId: payment.id, amountCents: amount, creditCents: ofCredit, reason, automatic, status: "pending" })
      .returning({ id: refunds.id });
    ids.push(refund.id);
    left -= amount;
    credit -= ofCredit;
  }
  if (left > 0) throw new Error("Refund exceeds what was paid.");
  return ids;
}

// ── Cancelling ───────────────────────────────────────────────────────────────

/**
 * Give back the code a cancelled booking was made with. Returns whether a
 * code was given back.
 *
 * A discount code gets its use back. A code for an amount gets the amount
 * back when it is credit from the studio (given by hand, or a pet fee
 * returned), or when it is the studio that cancels. A customer who cancels a
 * booking made with a reschedule credit gets nothing back: a moved booking
 * cannot be refunded, which they are told before moving.
 *
 * `comesBack`: a customer's cancellation gives a code or credit back only
 * when the terms refund it (`codeComesBack`, the owners' decision of
 * 2026-11-27). The studio's always does.
 */
async function giveCodeBack(tx: DbLike, booking: BookingRow, cancelledBy: "customer" | "studio", comesBack = true): Promise<boolean> {
  if (!booking.promoCodeId || booking.promoDiscountCents <= 0) return false;
  if (cancelledBy === "customer" && !comesBack) return false;
  if (booking.creditAppliedCents === 0) {
    await restorePromo(tx, booking.promoCodeId, "percent", 0);
    return true;
  }
  const [code] = await tx
    .select({ source: promoCodes.source })
    .from(promoCodes)
    .where(eq(promoCodes.id, booking.promoCodeId))
    .limit(1);
  if (!code || (cancelledBy === "customer" && code.source === "reschedule")) return false;
  await restorePromo(tx, booking.promoCodeId, "amount", booking.creditAppliedCents);
  return true;
}

const CODE_BACK = "The code you used for this booking can be used again.";

/** When what a cancellation or a move would do has changed since the client was told: they are shown it as it is now. */
const LOOK_AGAIN = "What this would do has changed since the page was opened. Here it is as it is now: please look at it again.";

// ── A cancellation or move that waits for the card processor ─────────────────

/** What a client asked for that waits (`bookings.endRequest`). */
type EndRequest = "cancel" | "reschedule";

/** The look at a booking's payment link before a change, when it told nothing (`countPaidLink`): the processor could not say, or the link is another processor's. */
type Unseen = "unanswered" | "foreign";
const unseenOf = (look: LinkLook): Unseen | null => (look === "unanswered" || look === "foreign" ? look : null);

/** What the client is told when what they asked for waits (`waitToEnd`). */
function waitingText(kind: EndRequest, unseen: Unseen): string {
  // A reschedule's code is worth what was paid: it waits, and the booking keeps its time anyway (question 175).
  if (kind === "reschedule") {
    return unseen === "foreign"
      ? "The site cannot check the payment link for this booking itself, so your reschedule code is not ready yet: the studio will look the link up. Your booking keeps its time. Then we email you your code, worth what you paid under the terms that applied when you asked."
      : "We could not confirm with the card processor just now whether the payment link for this booking was paid, so your reschedule code is not ready yet. Your booking keeps its time. As soon as we know, we email you your code, worth what you paid under the terms that applied when you asked.";
  }
  return unseen === "foreign"
    ? "The site cannot check the payment link for this booking itself, so your cancellation is not finished yet: the studio will look the link up. Your booking stays reserved until then, and is then cancelled under the terms that applied when you asked. We will email you."
    : "We could not confirm with the card processor just now whether the payment link for this booking was paid, so your cancellation is not finished yet. Your booking stays reserved until it is. As soon as we know, we cancel it under the terms that applied when you asked, and email you.";
}

/** What the booking's page and the client's account say while what the client asked for waits. */
export function endRequestText(request: { kind: EndRequest; at: Date }): string {
  const asked = `You asked on ${formatInstant(request.at)} to ${request.kind === "cancel" ? "cancel this booking" : "reschedule this booking"}.`;
  return request.kind === "cancel"
    ? `${asked} It is not finished yet, because we could not yet confirm whether its payment link was paid. Your booking stays reserved until we can. It is then cancelled under the terms that applied when you asked, and we will email you.`
    : `${asked} Your reschedule code is not ready yet, because we could not yet confirm whether its payment link was paid. Your booking keeps its time. Once we can, we email you your code, worth what you paid under the terms that applied when you asked.`;
}

/** Said to the client of a request that waited and is now done. */
const askedOn = (at: Date) => `You asked for this on ${formatInstant(at)}. It waited until we could confirm with the card processor whether the payment link for this booking was paid.`;

/**
 * A client's cancellation or move waits (the owners' answer of 2026-11-20 to question 23): the card processor could not
 * say whether the booking's open payment link was paid, or the link is another processor's, which the site can never ask.
 * Nothing is ended and nothing refunded: the booking stays confirmed and keeps its time, the history says what was asked
 * and why it waits, and the owners are told to look the link up (`ownerUnseenLinkNotice`). It is finished once the site
 * knows (`finishWaitingEnd`), under the terms as they stood now.
 */
async function waitToEnd(tx: DbLike, booking: BookingRow, kind: EndRequest, link: PayLinkView, actor: Actor, deps: ManageDeps): Promise<void> {
  await tx.update(bookings).set({ endRequest: kind, endRequestedAt: deps.now }).where(eq(bookings.id, booking.id));
  // Asked of a processor that could not say; of none, none being set up; or of another than the link's own.
  const why = !deps.payments ? "none" : link.provider === deps.payments.name ? "unseen" : "other";
  const label = labelOf(booking);
  await recordEvent(tx, {
    bookingId: booking.id,
    from: label,
    to: label,
    actor: actor.kind === "owner" ? BY_STUDIO : BY_CUSTOMER,
    at: deps.now,
    note: `${kind === "cancel" ? "Cancellation" : "Release for a reschedule code"} asked for. It waits, with the booking's time held, until the site knows whether the payment link for ${formatCents(link.amountCents)} was paid: ${
      why === "other"
        ? "the link was made by another card processor than the one set up now, which the site cannot ask"
        : why === "none"
          ? "no card processor is set up to ask"
          : "the card processor could not say"
    }`,
  });
  if (deps.ownerEmail) {
    await queueEmail(
      tx,
      ownerUnseenLinkNotice({ to: deps.ownerEmail, ref: booking.ref, customer: booking.customerName, linkCents: link.amountCents, asked: kind, kind: why }),
    );
  }
}

/** Why what the client asked for that waited was not done, for the booking's history (`dropEndRequest`). */
function notDoneWhy(booking: Pick<BookingRow, "status" | "cancelReason">, blocked: string): string {
  if (blocked !== "not_confirmed") return "the booking's terms no longer allowed it";
  switch (booking.status) {
    case "cancelled":
      return booking.cancelReason === "rescheduled" ? "the booking had been released for a reschedule code meanwhile" : "the booking had been cancelled meanwhile";
    case "completed":
      return "the visit had been marked as taken place";
    case "no_show":
      return "the booking had been marked as missed";
    default:
      return "the booking could no longer be changed";
  }
}

/**
 * What a client asked for that waited can no longer be done (the booking ended some other way meanwhile): the request
 * is taken off, and the history says so.
 */
async function dropEndRequest(tx: DbLike, booking: BookingRow, why: string, deps: ManageDeps): Promise<void> {
  if (!booking.endRequest || !booking.endRequestedAt) return;
  await tx.update(bookings).set({ endRequest: null, endRequestedAt: null }).where(eq(bookings.id, booking.id));
  const label = labelOf(booking);
  await recordEvent(tx, {
    bookingId: booking.id,
    from: label,
    to: label,
    actor: BY_SYSTEM,
    at: deps.now,
    note: `The ${booking.endRequest === "cancel" ? "cancellation" : "release for a reschedule code"} the client asked for on ${formatInstant(booking.endRequestedAt)} was not done: ${why}`,
  });
}

/**
 * A client's cancellation or move that waits for the card processor (`waitToEnd`), asked again: finished once the site
 * knows whether the booking's payment link was paid, under the booking's terms as they stood when the client asked, with
 * the link's payment counted if there was one. From the scheduled task, and when an owner checks the link or closes it
 * by hand (pay-links.ts). Safe to run twice at once: the booking's row is locked, and only the first ends it.
 */
export async function finishWaitingEnd(db: Db, bookingId: string, deps: ManageDeps): Promise<"finished" | "waiting" | "none"> {
  const [booking] = await db
    .select({ ref: bookings.ref, email: bookings.customerEmail, request: bookings.endRequest })
    .from(bookings)
    .where(eq(bookings.id, bookingId))
    .limit(1);
  if (!booking?.request) return "none";
  const client: Actor = { kind: "customer", email: booking.email };
  const result = booking.request === "cancel" ? await cancelBooking(db, booking.ref, client, deps) : await requestRescheduleCode(db, booking.ref, client, deps);
  return result.ok ? "finished" : result.code === "waiting" ? "waiting" : "none";
}

/** The scheduled task's look at what waits for the card processor, the longest waiting first. Answers how many were finished. */
export async function finishWaitingEnds(db: Db, deps: ManageDeps, limit = 50): Promise<number> {
  const waiting = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(isNotNull(bookings.endRequestedAt))
    .orderBy(asc(bookings.endRequestedAt))
    .limit(limit);
  let finished = 0;
  for (const { id } of waiting) if ((await finishWaitingEnd(db, id, deps)) === "finished") finished += 1;
  return finished;
}

/** A change pressed while the other one the client asked for waits: said as that one. */
function otherWaitsText(booking: BookingRow): string {
  return booking.endRequest && booking.endRequestedAt ? endRequestText({ kind: booking.endRequest, at: booking.endRequestedAt }) : NOT_CHANGEABLE;
}

/**
 * A payment link paid that the site has not seen yet is recorded before a
 * booking stops being active, and before its page tells the client what
 * cancelling or moving would do, so that both count that money
 * (`noticePaidLink`). Only for someone who may act on the booking. Answers
 * what the processor said: `unanswered` when it could not say.
 */
async function countPaidLink(db: Db, ref: string, actor: Actor | null, deps: PayLinkDeps): Promise<LinkLook> {
  if (!isBookingRef(ref)) return "none";
  const [booking] = await db.select().from(bookings).where(eq(bookings.ref, ref)).limit(1);
  if (!booking || (actor !== null && !mayAct(booking, actor))) return "none";
  return lookAtPayLink(db, booking, deps);
}

/**
 * For the booking's own page, before it is drawn: a payment link just paid is
 * recorded, and the link of a booking no longer active is withdrawn
 * (`lookAtPayLink`). The page does not wait more than a few seconds for a slow
 * processor: what the client then presses asks again, and waits for the
 * answer. `afterward` is handed the work, to keep it going after the response
 * and to deliver the mail it queues (`finishAfterResponse`).
 */
export async function noticeBookingPayments(
  db: Db,
  ref: string,
  actor: Actor,
  deps: PayLinkDeps,
  afterward?: (work: Promise<unknown>) => void,
): Promise<UnseenLink> {
  const look = countPaidLink(db, ref, actor, deps).catch((error: unknown): LinkLook => {
    console.error("Could not look at the payment link of booking", ref, error);
    return "unanswered";
  });
  afterward?.(look);
  // The booking has an open link that nobody could say anything about in time: the page says that what it shows may
  // not count a payment made through it yet, or, for another processor's, that the client should say if they paid it.
  const answer = await withinSeconds(PAGE_WAIT_SECONDS, look);
  return answer === undefined || answer === "unanswered" ? "unanswered" : answer === "foreign" ? "foreign" : null;
}

/** A cancellation email before it is known whether its card refund goes through. */
type CancellationNotice = Omit<Parameters<typeof cancellationEmail>[0], "refund"> & { refund?: { cents: number; feeCents: number } };

const noticeEmail = ({ refund, ...rest }: CancellationNotice, state: RefundState) =>
  cancellationEmail({ ...rest, ...(refund ? { refund: { ...refund, state } } : {}) });

/**
 * The cancellation's card refund did not go through. Its email, queued with
 * the cancellation, said it was on its way: it says now that it has not
 * reached the card yet. One that has already left gets a second email that
 * says so.
 */
async function refundNotSent(db: Db, emailId: string, notice: CancellationNotice): Promise<void> {
  if (!notice.refund) return;
  if (await replaceQueuedEmail(db, emailId, noticeEmail(notice, "not_yet"))) return;
  await queueEmail(db, refundNotYetEmail({ to: notice.to, name: notice.name, ref: notice.ref, cents: notice.refund.cents, feeCents: notice.refund.feeCents }));
}

export type CancelResult =
  | {
      ok: true;
      refundCents: number;
      feeCents: number;
      /** The pet fee returned as studio credit by this cancellation. 0 when there was none to return. */
      creditCents: number;
      /** Where the card refund stands (`RefundsState`). */
      refund: RefundsState;
      message: string;
    }
  /**
   * `waiting` (202): not cancelled yet, it waits for the card processor to say whether the booking's payment link was
   * paid (`waitToEnd`); or (409) a release the client asked for waits already. The message says which.
   */
  | { ok: false; status: number; code: "not_found" | "changed" | "waiting" | CancelBlock; message: string };

/**
 * Cancel a booking as its customer. Any refund the policy allows is sent right
 * away. `seen` is what the client was told the cancellation does: when it would
 * do something else now (a payment arrived, the refund window passed), nothing
 * is done and they are asked to look again. When the processor cannot say
 * whether the booking's payment link was paid, nothing is cancelled yet: the
 * cancellation waits, and the booking keeps its time (`waitToEnd`). Asked
 * again once the site knows (`finishWaitingEnd`), it is done under the terms
 * as they stood when the client first asked.
 */
export async function cancelBooking(db: Db, ref: string, actor: Actor, deps: ManageDeps, seen?: string): Promise<CancelResult> {
  if (!isBookingRef(ref)) return { ok: false, status: 404, code: "not_found", message: "Booking not found." };
  const settings = await loadSettings(db);
  const unseen = unseenOf(await countPaidLink(db, ref, actor, deps));

  const outcome = await db.transaction(async (tx) => {
    // Lock the row so two cancellations at once cannot both refund.
    const [booking] = await tx.select().from(bookings).where(eq(bookings.ref, ref)).for("update").limit(1);
    if (!booking || !mayAct(booking, actor)) return { kind: "not_found" as const };
    // A release for a reschedule code waits already: not a cancellation on top of it.
    if (booking.endRequest === "reschedule") return { kind: "other_waits" as const, message: otherWaitsText(booking) };
    // A cancellation that waited is done as it was asked for: under the terms as they stood then, whatever the page said since.
    const askedAt = booking.endRequest === "cancel" ? booking.endRequestedAt : null;
    const asOf = askedAt ?? deps.now;

    const terms = termsFor(booking, settings);
    const facts = await factsFor(tx, booking);
    const decision = cancellationOutcome(facts, asOf, terms);
    if (!decision.allowed) {
      await dropEndRequest(tx, booking, notDoneWhy(booking, decision.reason), deps);
      return { kind: "blocked" as const, reason: decision.reason, booking: { status: booking.status, cancelReason: booking.cancelReason } };
    }
    // What the card holds, not taken yet: nothing was charged, and the cancellation says it is released.
    const heldCents = await heldCentsOf(tx, booking.id, deps.now);
    const byStudio = actor.kind === "owner";
    const minutesText = minutesOnCancelText(booking, terms, asOf, byStudio);
    const place = decision.byHandCents > 0 || decision.beyondByHandCents ? await handPaidPlaceOf(tx, booking.id) : "at the studio";
    // A code or credit the cancellation uses up: said before, with the rest, and in the email.
    const codeText = codeOnCancelText(booking, facts, terms, asOf, byStudio, decision.why === "code");
    // A reschedule code asked for and not used yet is cancelled with the booking (question 175).
    const pendingText = (await pendingRescheduleCodeOf(tx, booking.id)) ? PENDING_CODE_ON_CANCEL : "";
    const said = [cancelOutcomeText(decision, terms, {}, heldCents, place), minutesText, codeText, pendingText].filter(Boolean).join(" ");
    if (!askedAt && seen !== undefined && seen !== said) return { kind: "changed" as const };
    // The processor could not say whether the open link was paid: nothing is cancelled until the site knows.
    const unseenLink = unseen ? await openPayLinkOf(tx, booking.id) : null;
    if (unseen && unseenLink) {
      if (!askedAt) await waitToEnd(tx, booking, "cancel", unseenLink, actor, deps);
      return { kind: "waits" as const, message: waitingText("cancel", unseen) };
    }

    await tx
      .update(bookings)
      .set({ status: "cancelled", cancelledAt: deps.now, cancelReason: actor.kind === "owner" ? "owner" : "customer", endRequest: null, endRequestedAt: null })
      .where(eq(bookings.id, booking.id));
    // A reschedule asked for and not booked yet ends with the booking (question 175).
    await voidPendingRescheduleCode(tx, booking.id, deps.now);
    await releaseHolds(tx, booking.id);

    const codeBack = await giveCodeBack(tx, booking, byStudio ? "studio" : "customer", codeComesBack(facts, asOf, terms));
    const minutesBack = minutesComeBack(booking, terms, asOf, byStudio);
    if (minutesBack) await giveMinutesBack(tx, booking, byStudio ? "the studio" : "the site");
    // The pet is not coming: its fee stays off the card and goes back as studio credit.
    const petCredit =
      decision.creditCents > 0
        ? await issuePetCredit(tx, booking, decision.creditCents, { now: deps.now, validDays: terms.creditValidDays })
        : null;
    // Too late for a refund, early enough for a credit code: what was paid, as a code of the client's own (2026-11-28).
    const lateCode = decision.why === "code" && (decision.codeCents ?? 0) > 0 ? await issueLateCancelCode(tx, booking, decision, terms, deps) : null;
    await recordEvent(tx, {
      bookingId: booking.id,
      from: labelOf(booking),
      to: "cancelled",
      actor: actor.kind === "owner" ? BY_STUDIO : BY_CUSTOMER,
      at: deps.now,
      note: [
        // Suggested for an owner to send, never sent from here (question 178).
        decision.refundCents > 0 ? `Refund ${formatCents(decision.refundCents)} suggested` : "No refund",
        ...(decision.beyondCents ? [`of it ${formatCents(decision.beyondCents)} paid beyond the booking's price, given back in full`] : []),
        ...(decision.beyondByHandCents ? [`${formatCents(decision.beyondByHandCents)} paid ${place} beyond the booking's price is to be given back by hand, in full`] : []),
        ...(lateCode ? [`what was paid, ${formatCents(decision.codeCents!)}, given as credit code ${lateCode.code}`] : []),
        ...(petCredit ? [`pet fee of ${formatCents(decision.creditCents)} returned as studio credit`] : []),
        ...(booking.membershipMinutes > 0 ? [`${durationLabel(booking.membershipMinutes)} of membership time ${minutesBack ? "given back" : "used"}`] : []),
        ...(codeBack
          ? ["the code or credit it was made with given back"]
          : codeText && booking.creditAppliedCents > 0
            ? [`the ${formatCents(booking.creditAppliedCents)} of studio credit it was paid with not given back, as the terms refund nothing: the client was asked to contact the studio, which decides (Admin → Codes gives credit back)`]
            : codeText
              ? ["the code or credit it was made with used up, as the terms refund nothing"]
              : []),
        ...(decision.byHandCents > 0
          ? [
              afterFee(decision.byHandCents, terms.refundFeePercent) > 0
                ? `${formatCents(afterFee(decision.byHandCents, terms.refundFeePercent))} of what was paid ${place} is to be refunded by hand`
                : `nothing of the ${formatCents(decision.byHandCents)} paid ${place} is refunded (the ${terms.refundFeePercent}% fee)`,
            ]
          : []),
        ...(askedAt ? [`asked for on ${formatInstant(askedAt)}, and done once the site knew whether the payment link was paid`] : []),
      ].join("; "),
    });

    // What the terms give back to the card is left for an owner to make (question 178): nothing is refunded by itself.
    if (decision.refundCents > 0) {
      await suggestRefund(tx, booking, decision.refundCents, suggestionWhy(booking, decision, terms, byStudio, deps.now), deps);
    }
    const refundIds: string[] = [];
    const codeLines = lateCode ? lateCodeLines(lateCode) : [];
    const message = [said, ...(codeBack ? [CODE_BACK] : []), ...codeLines].join(" ");
    // The whole outcome. The card refund is said as due, for the studio to send (`RefundState` "review").
    const email: CancellationNotice = {
      to: booking.customerEmail,
      name: booking.customerName,
      ref: booking.ref,
      when: formatInstant(booking.startAt),
      ...(decision.refundCents > 0 ? { refund: { cents: decision.refundCents, feeCents: decision.feeCents } } : {}),
      lines: [
        ...(askedAt ? [askedOn(askedAt)] : []),
        cancelOutcomeText(decision, terms, { card: decision.refundCents > 0, pet: true }, heldCents, place),
        minutesText,
        codeText,
        ...(codeBack ? [CODE_BACK] : []),
        ...codeLines,
      ].filter(Boolean),
      ...(petCredit
        ? {
            petCredit: {
              code: petCredit.code,
              cents: decision.creditCents,
              feeCents: decision.petFeeCents ?? decision.creditCents,
              card: decision.why !== "paid_at_studio",
              expires: formatInstant(petCredit.expiresAt),
              bookUrl: `${deps.baseUrl.replace(/\/$/, "")}/book`,
            },
          }
        : {}),
    };
    const emailId = await queueEmail(tx, noticeEmail(email, "review"));
    // Money taken at the studio that the terms say goes back: only a person can give it back.
    if (afterFee(decision.byHandCents, terms.refundFeePercent) > 0 && deps.ownerEmail) {
      await queueEmail(
        tx,
        ownerHandRefundNotice({
          to: deps.ownerEmail,
          ref: booking.ref,
          customer: booking.customerName,
          paidCents: decision.byHandCents,
          feePercent: terms.refundFeePercent,
          place,
        }),
      );
    }
    // And what was paid there beyond the booking's price, which is the client's whole.
    if (decision.beyondByHandCents && deps.ownerEmail) {
      await queueEmail(tx, ownerHandRefundNotice({ to: deps.ownerEmail, ref: booking.ref, customer: booking.customerName, paidCents: decision.beyondByHandCents, feePercent: 0, place, beyond: true }));
    }
    return { kind: "done" as const, decision, refundIds, message, creditCents: petCredit ? decision.creditCents : 0, bookingId: booking.id, email, emailId };
  });

  if (outcome.kind === "not_found") return { ok: false, status: 404, code: "not_found", message: "Booking not found." };
  if (outcome.kind === "blocked") {
    const message = outcome.reason === "not_confirmed" ? endedText(outcome.booking) : cancelBlockText(outcome.reason);
    return { ok: false, status: 409, code: outcome.reason, message };
  }
  if (outcome.kind === "changed") return { ok: false, status: 409, code: "changed", message: LOOK_AGAIN };
  if (outcome.kind === "other_waits") return { ok: false, status: 409, code: "waiting", message: outcome.message };
  if (outcome.kind === "waits") return { ok: false, status: 202, code: "waiting", message: outcome.message };

  // The money first: a host that cuts a slow request short leaves the link to the scheduled task, not the refund.
  const refund = await sendRefunds(db, outcome.refundIds, deps);
  if (refund === "pending" || refund === "waiting") await refundNotSent(db, outcome.emailId, outcome.email);
  // A payment link still open for the booking is withdrawn, so that nobody pays for it now: the processor has just said
  // it was not paid. Should withdrawing fail, the scheduled task tries again.
  await closePayLinkOf(db, outcome.bookingId, deps);
  return {
    ok: true,
    refundCents: outcome.decision.refundCents,
    feeCents: outcome.decision.feeCents,
    creditCents: outcome.creditCents,
    refund,
    message: outcome.message,
  };
}

// ── Reschedule code ──────────────────────────────────────────────────────────

export type RescheduleResult =
  | {
      ok: true;
      code: string;
      /** The booking screen with the booking's choices and the code (`rescheduleLink`). */
      bookPath: string;
      valueCents: number;
      expiresAt: Date;
      /** The code is for weekdays only (`RescheduleOutcome.weekdaysOnly`). */
      weekdaysOnly: boolean;
    }
  /** `waiting`: not released yet (202, `waitToEnd`), or a cancellation the client asked for waits already (409). As `CancelResult`. */
  | { ok: false; status: number; code: "not_found" | "changed" | "waiting" | RescheduleBlock; message: string };

/**
 * Release a booking and turn what was paid for it, plus what a discount code
 * took off it, into a single-customer credit code, emailed at once. The customer books the new time through the
 * normal booking screen and enters the code at checkout. When the processor
 * cannot say whether the booking's payment link was paid, nothing is released
 * yet: the release waits, and the booking keeps its time (`waitToEnd`). Asked
 * again once the site knows (`finishWaitingEnd`), it is done under the terms
 * as they stood when the client first asked, the link's payment counted.
 */
export async function requestRescheduleCode(db: Db, ref: string, actor: Actor, deps: ManageDeps, seen?: string): Promise<RescheduleResult> {
  if (!isBookingRef(ref)) return { ok: false, status: 404, code: "not_found", message: "Booking not found." };
  const settings = await loadSettings(db);
  const look = await countPaidLink(db, ref, actor, deps);
  const unseen = unseenOf(look);

  const outcome = await db.transaction(async (tx) => {
    const [booking] = await tx.select().from(bookings).where(eq(bookings.ref, ref)).for("update").limit(1);
    if (!booking || !mayAct(booking, actor)) return { kind: "not_found" as const };
    // A cancellation waits already: not a release on top of it.
    if (booking.endRequest === "cancel") return { kind: "other_waits" as const, message: otherWaitsText(booking) };
    // Asked already, and the booking still stands (question 175): the same code, not a second one.
    const pending = await pendingRescheduleCodeOf(tx, booking.id);
    if (pending) {
      const service = await sessionServiceOf(tx, booking.photographerId);
      return {
        kind: "done" as const,
        code: pending.code,
        bookPath: (service ? SERVICE_WORDS[service].bookPath : "/book") as BookPath,
        valueCents: pending.value,
        expiresAt: pending.expiresAt ?? deps.now,
        bookingId: booking.id,
        weekdaysOnly: pending.weekdaysOnly,
      };
    }
    // A release that waited is done as it was asked for: under the terms as they stood then, whatever the page said since.
    const askedAt = booking.endRequest === "reschedule" ? booking.endRequestedAt : null;
    const asOf = askedAt ?? deps.now;

    // The terms the booking was made under: its moving rules, and how long the code it gives stays valid.
    const terms = termsFor(booking, settings);
    const decision = rescheduleOutcome(await factsFor(tx, booking), asOf, terms, settings);
    if (!decision.allowed) {
      await dropEndRequest(tx, booking, notDoneWhy(booking, decision.reason), deps);
      return {
        kind: "blocked" as const,
        reason: decision.reason,
        booking: { status: booking.status, cancelReason: booking.cancelReason },
        heldCents: await heldCentsOf(tx, booking.id, deps.now),
        terms,
      };
    }
    // What the client was told, the equipment it lets go included (`getManageChoices`).
    const offered = `${rescheduleOfferText(decision, terms)}${(await holdsEquipment(tx, booking.id)) ? ` ${EQUIPMENT_RELEASED_TEXT}` : ""}`;
    if (!askedAt && seen !== undefined && seen !== offered) return { kind: "changed" as const };
    // The processor could not say whether the open link was paid: nothing is released until the site knows, since the
    // code is worth what was paid.
    const unseenLink = unseen ? await openPayLinkOf(tx, booking.id) : null;
    if (unseen && unseenLink) {
      if (!askedAt) await waitToEnd(tx, booking, "reschedule", unseenLink, actor, deps);
      return { kind: "waits" as const, message: waitingText("reschedule", unseen) };
    }

    // The booking keeps its time until a booking paid with the code is confirmed, which releases it
    // (`releaseOriginOf`; the owners' answers of 2026-12-08, 15: question 175).
    if (askedAt) await tx.update(bookings).set({ endRequest: null, endRequestedAt: null }).where(eq(bookings.id, booking.id));

    const expiresAt = new Date(deps.now.getTime() + terms.creditValidDays * 86_400_000);
    // A session's credit is for sessions of either kind; its link leads to the booking page of its own kind.
    const photographyOnly = booking.photographerId !== null;
    const service = await sessionServiceOf(tx, booking.photographerId);
    const bookPath: BookPath = service ? SERVICE_WORDS[service].bookPath : "/book";
    const issued = await issuePromo(tx, {
      kind: "amount",
      value: decision.creditCents,
      source: "reschedule",
      photographyOnly,
      email: booking.customerEmail,
    holderName: booking.customerName,
      expiresAt,
      maxUses: 1_000_000, // limited by the money left on it, not by a count
      rescheduleGeneration: booking.rescheduledCount + 1,
      originBookingId: booking.id,
      releasesOrigin: true,
      note: `Credit from ${booking.ref}`,
      issuedAt: deps.now,
      bookingDays: decision.weekdaysOnly ? WEEKDAYS_ONLY : null,
    });
    if (!issued) throw new Error(`A reschedule code already exists for ${booking.ref}.`);
    const asked = `Asked to reschedule: reschedule code ${issued.code} worth ${formatCents(decision.creditCents)}. The booking keeps its time until a new one paid with the code is confirmed`;
    const label = labelOf(booking);
    await recordEvent(tx, {
      bookingId: booking.id,
      from: label,
      to: label,
      actor: actor.kind === "owner" ? BY_STUDIO : BY_CUSTOMER,
      at: deps.now,
      note: askedAt ? `${asked}; asked for on ${formatInstant(askedAt)}, and done once the site knew whether the payment link was paid` : asked,
    });

    await queueEmail(
      tx,
      rescheduleCodeEmail({
        to: booking.customerEmail,
        name: booking.customerName,
        ref: booking.ref,
        code: issued.code,
        valueCents: decision.creditCents,
        discountCents: decision.discountCents,
        saleCents: decision.saleCents,
        weekdaysOnly: decision.weekdaysOnly === true,
        expires: formatInstant(expiresAt),
        bookUrl: `${deps.baseUrl.replace(/\/$/, "")}${await rescheduleLink(tx, booking.id, bookPath, issued.code)}`,
        note: askedAt ? askedOn(askedAt) : null,
      }),
    );
    return { kind: "done" as const, code: issued.code, bookPath, valueCents: decision.creditCents, expiresAt, bookingId: booking.id, weekdaysOnly: decision.weekdaysOnly === true };
  });

  if (outcome.kind === "not_found") return { ok: false, status: 404, code: "not_found", message: "Booking not found." };
  if (outcome.kind === "blocked") {
    // Nothing paid that the site knows of: a link the processor could not answer about may have been.
    const unseenNote =
      outcome.reason !== "nothing_paid" || !unseen
        ? ""
        : look === "foreign"
          ? " The site cannot check the payment link for this booking. If you paid it, please contact us."
          : " We could not check just now whether the payment link for this booking was paid. If you paid it, please try again later, or call us.";
    const said = outcome.reason === "not_confirmed" ? endedText(outcome.booking) : rescheduleBlockText(outcome.reason, outcome.terms, outcome.heldCents);
    return { ok: false, status: 409, code: outcome.reason, message: `${said}${unseenNote}` };
  }
  if (outcome.kind === "changed") return { ok: false, status: 409, code: "changed", message: LOOK_AGAIN };
  if (outcome.kind === "other_waits") return { ok: false, status: 409, code: "waiting", message: outcome.message };
  if (outcome.kind === "waits") return { ok: false, status: 202, code: "waiting", message: outcome.message };
  // The booking still stands: its open payment link is withdrawn when it is released (`createBooking`).
  return { ok: true, code: outcome.code, bookPath: await rescheduleLink(db, outcome.bookingId, outcome.bookPath, outcome.code), valueCents: outcome.valueCents, expiresAt: outcome.expiresAt, weekdaysOnly: outcome.weekdaysOnly };
}

// ── Owner actions ────────────────────────────────────────────────────────────

export type OwnerRefundResult =
  | {
      ok: true;
      refund: RefundsState;
      refundCents: number;
      /** Money taken at the studio for a booking the studio cancelled: the studio gives back by hand what it owes of it. */
      atStudioCents?: number;
      /** Where that money was paid, in words (`handPaidPlaceOf`). */
      handPaidPlace?: string;
    }
  | {
      ok: false;
      status: number;
      /**
       * `link_unconfirmed`: the site does not know whether the booking's payment link was paid (`unconfirmedLinkText`).
       * `dealt_with`: the suggested refund was refunded or declined meanwhile.
       */
      code: "not_found" | "bad_amount" | "not_cancellable" | "changed" | "link_unconfirmed" | "dealt_with";
      message: string;
    };

/**
 * Why the studio's cancel was refused while the site does not know whether the booking's open payment link was paid (the
 * owners' answer of 2026-11-20 to question 23: Square is asked first), and what the owner does about it.
 */
function unconfirmedLinkText(unseen: Unseen, link: PayLinkView, deps: ManageDeps): string {
  const close = 'close it on the appointment\'s page with "Close manually", then cancel';
  const why = !deps.payments
    ? `No card processor is set up now, so the site cannot ask whether this booking's payment link for ${formatCents(link.amountCents)} was paid`
    : unseen === "foreign"
      ? `This booking's payment link for ${formatCents(link.amountCents)} was made by another card processor than the one set up now (in test mode, or with Square's other account), which the site cannot ask whether it was paid`
      : `The card processor could not say just now whether this booking's payment link for ${formatCents(link.amountCents)} was paid`;
  const what =
    deps.payments && unseen === "unanswered"
      ? `Press "Check whether it was paid" on the appointment's page in a moment, or look the link up in Square: when it was not paid, delete it there and ${close}.`
      : `Look the link up ${deps.payments ? "there" : "in Square"}: when it was not paid, ${close}.`;
  return `${why}, so the booking was not cancelled: the refund would not count a payment made through the link. ${what}`;
}

/**
 * What the owner can still send back to the card for a booking: what the card
 * holds, less a pet fee that was already returned as studio credit.
 */
async function ownerRefundable(
  db: DbLike,
  bookingId: string,
  /**
   * The refund the site suggests for the booking (question 178). On a booking released for a code it is always money
   * paid after the release (a late payment, or an amount taken late), which never went onto the code: it is refunded
   * apart from the code.
   */
  suggestedCents = 0,
): Promise<{ available: number; returned: number; petFee: number; code: RescheduleCode | null; offCode: number }> {
  const held = await netCardPaidCents(db, bookingId);
  // The card's part of the pet fee's credit: the credit may be only part of the fee.
  const returned = Math.min(held, await petFeeReturnedCents(db, bookingId));
  const petFee = await petFeeCentsOf(db, bookingId);
  // Released for a reschedule code: its money is on the code, and a refund comes off it.
  const code = await rescheduleCodeOf(db, bookingId);
  const offCode = code ? Math.min(held - returned, suggestedCents) : 0;
  const available = code ? Math.min(held - returned, code.valueCents + offCode) : held - returned;
  return { available, returned, petFee, code, offCode };
}

function tooMuchText(outcome: { available: number; returned: number; petFee: number; code: { code: string; valueCents: number } | null }): string {
  // The part of the pet fee that came out of what the card paid: the credit may have been only part of the fee.
  const why = [
    ...(outcome.returned > 0
      ? [
          outcome.returned < outcome.petFee
            ? `${formatCents(outcome.returned)} of what the card paid was for the pet fee, which was returned as studio credit`
            : `its pet fee (${formatCents(outcome.petFee)}) was already returned as studio credit`,
        ]
      : []),
    ...(outcome.code ? [`what was paid is on its reschedule code ${outcome.code.code}, which has ${formatCents(outcome.code.valueCents)} left`] : []),
  ];
  return `At most ${formatCents(outcome.available)} can be refunded to the card for this booking${why.length > 0 ? `: ${why.join("; ")}` : ""}.`;
}

/**
 * The owner's cancel: any booking that has not been cancelled already, with
 * whatever refund the owner chooses, up to what the card still holds, less a
 * pet fee already returned as credit. Refused while the site does not know
 * whether the booking's open payment link was paid (`unconfirmedLinkText`):
 * the owners' answer of 2026-11-20 to question 23. A cancellation or move the
 * client asked for that waits is done with it, the owner's refund in its place.
 */
export async function ownerCancelBooking(
  db: Db,
  ref: string,
  /**
   * `seenCardCents`: what the card held as the owner's page showed it; money received since refuses the cancel.
   * `actor`: the address of who cancelled it, for the history (the test session of 2026-12-05: it said "the studio" for
   * anyone); "the studio" when none is given.
   */
  input: { refundCents: number; seenCardCents?: number; actor?: string; byOwner?: boolean },
  deps: ManageDeps,
): Promise<OwnerRefundResult> {
  if (!isBookingRef(ref)) return { ok: false, status: 404, code: "not_found", message: "Booking not found." };
  if (!Number.isInteger(input.refundCents) || input.refundCents < 0) {
    return { ok: false, status: 400, code: "bad_amount", message: "Enter a refund amount of zero or more." };
  }
  const unseen = unseenOf(await countPaidLink(db, ref, null, deps));

  const outcome = await db.transaction(async (tx) => {
    const [booking] = await tx.select().from(bookings).where(eq(bookings.ref, ref)).for("update").limit(1);
    if (!booking) return { kind: "not_found" as const };
    if (!["confirmed", "completed", "no_show"].includes(booking.status)) return { kind: "not_cancellable" as const };
    const unseenLink = unseen ? await openPayLinkOf(tx, booking.id) : null;
    if (unseen && unseenLink) return { kind: "unconfirmed" as const, message: unconfirmedLinkText(unseen, unseenLink, deps) };
    // Card money received since the owner's page was drawn (a payment link paid meanwhile): the refund they chose did
    // not count it. They look again.
    const held = await netCardPaidCents(tx, booking.id);
    if (input.seenCardCents !== undefined && held !== input.seenCardCents) return { kind: "changed" as const, held };
    const refundable = await ownerRefundable(tx, booking.id);
    if (input.refundCents > refundable.available) return { kind: "bad_amount" as const, ...refundable };

    await tx
      .update(bookings)
      .set({ status: "cancelled", cancelledAt: deps.now, cancelReason: "owner", endRequest: null, endRequestedAt: null })
      .where(eq(bookings.id, booking.id));
    await voidPendingRescheduleCode(tx, booking.id, deps.now);
    await releaseHolds(tx, booking.id);
    const refundIds = await recordRefunds(tx, booking.id, input.refundCents, `Cancelled by the studio: ${booking.ref}`, false);
    // Only an owner's cancel settles what the site suggested (question 178); a staff member's leaves it for the owners.
    if (input.byOwner !== false) await clearRefundSuggestion(tx, booking.id);
    // Money taken at the studio cannot be sent back from here: the studio gives back by hand what it owes of it, the
    // pet fee aside when it was already returned as studio credit.
    const { cents: atStudio, petReturnedCents: petAside } = await studioRefundableCents(tx, booking.id);
    const place = atStudio > 0 ? await handPaidPlaceOf(tx, booking.id) : "at the studio";
    await recordEvent(tx, {
      bookingId: booking.id,
      from: labelOf(booking),
      to: "cancelled",
      actor: input.actor || BY_STUDIO,
      at: deps.now,
      note: [
        input.refundCents > 0 ? `Refund ${formatCents(input.refundCents)}` : "No refund",
        ...(atStudio > 0
          ? [`${formatCents(atStudio)} of what was paid ${place} is for the studio to give back by hand${petAside > 0 ? " (its pet fee was returned as studio credit)" : ""}`]
          : []),
        ...(booking.membershipMinutes > 0 ? [`${durationLabel(booking.membershipMinutes)} of membership time ${deps.now.getTime() < booking.startAt.getTime() ? "given back" : "used"}`] : []),
      ].join("; "),
    });
    // A visit that has not started was taken from the customer, so the code that paid for it goes back to them.
    // After the start the code has done its work: a later cancellation is the owner settling a refund.
    const codeBack = deps.now.getTime() < booking.startAt.getTime() && (await giveCodeBack(tx, booking, "studio"));
    // Its membership minutes too, by the same rule.
    const minutesBack = minutesComeBack(booking, { memberReturnHours: 0 }, deps.now, true);
    if (minutesBack) await giveMinutesBack(tx, booking, "the studio");
    const email: CancellationNotice = {
      to: booking.customerEmail,
      name: booking.customerName,
      ref: booking.ref,
      when: formatInstant(booking.startAt),
      byStudio: true,
      ...(input.refundCents > 0 ? { refund: { cents: input.refundCents, feeCents: 0 } } : {}),
      lines: [
        ...(atStudio > 0
          ? [
              petAside > 0
                ? `Of what you paid ${place}, ${formatCents(atStudio)} can be given back (the rest was for the pet fee, which was returned to you as studio credit): it cannot be sent back online, so the studio will be in touch with you about it.`
                : `What you paid ${place} (${formatCents(atStudio)}) cannot be sent back online: the studio will be in touch with you about it.`,
            ]
          : []),
        ...(minutesBack ? [minutesOnCancelText(booking, { memberReturnHours: 0 }, deps.now, true)] : []),
        ...(codeBack ? [CODE_BACK] : []),
        // Then "Please contact us with any questions.", which is the owners' wording in the email's template.
      ],
    };
    const emailId = await queueEmail(tx, noticeEmail(email, "sent"));
    return { kind: "done" as const, refundIds, bookingId: booking.id, email, emailId, atStudio, place };
  });

  if (outcome.kind === "not_found") return { ok: false, status: 404, code: "not_found", message: "Booking not found." };
  if (outcome.kind === "not_cancellable") {
    return { ok: false, status: 409, code: "not_cancellable", message: "This booking is already cancelled or was never confirmed." };
  }
  if (outcome.kind === "unconfirmed") return { ok: false, status: 409, code: "link_unconfirmed", message: outcome.message };
  if (outcome.kind === "bad_amount") return { ok: false, status: 400, code: "bad_amount", message: tooMuchText(outcome) };
  if (outcome.kind === "changed") {
    return {
      ok: false,
      status: 409,
      code: "changed",
      message: `The money on this booking changed after this page was opened: the card now holds ${formatCents(outcome.held)}. Look at it again, then cancel.`,
    };
  }
  const refund = await sendRefunds(db, outcome.refundIds, deps);
  if (refund === "pending" || refund === "waiting") await refundNotSent(db, outcome.emailId, outcome.email);
  // After the money (see `cancelBooking`).
  await closePayLinkOf(db, outcome.bookingId, deps);
  return {
    ok: true,
    refund,
    refundCents: input.refundCents,
    ...(outcome.atStudio > 0 ? { atStudioCents: outcome.atStudio, handPaidPlace: outcome.place } : {}),
  };
}

/**
 * A refund without cancelling, e.g. a goodwill partial refund. Square is asked
 * first whether the booking's open payment link was paid, so that a payment
 * just made through it counts in what can be refunded (the owners' answer of
 * 2026-11-20 to question 23). The refund is not held when it cannot say: it
 * can only give back money the site has recorded.
 */
export async function ownerRefund(
  db: Db,
  ref: string,
  /**
   * `actor`: the address of who sent it, for the history, as for `ownerCancelBooking`. `byOwner: false`: a staff member
   * sent it, and the owners' suggestion stays (the tester's pass B of 2026-12-11, D2). `suggested`: the suggestion's own
   * "Refund" on the Overview, refused once it was dealt with, so that a second press refunds nothing (D1).
   */
  input: { amountCents: number; reason: string; actor?: string; byOwner?: boolean; suggested?: boolean },
  deps: ManageDeps,
): Promise<OwnerRefundResult> {
  if (!isBookingRef(ref)) return { ok: false, status: 404, code: "not_found", message: "Booking not found." };
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    return { ok: false, status: 400, code: "bad_amount", message: "Enter a refund amount above zero." };
  }
  await countPaidLink(db, ref, null, deps);
  const outcome = await db.transaction(async (tx) => {
    const [booking] = await tx.select().from(bookings).where(eq(bookings.ref, ref)).for("update").limit(1);
    if (!booking) return { kind: "not_found" as const };
    // The row is locked: a second press, or another owner's at the same moment, waits here and finds it dealt with.
    if (input.suggested && booking.refundSuggestedCents <= 0) return { kind: "dealt_with" as const };
    const refundable = await ownerRefundable(tx, booking.id, booking.refundSuggestedCents);
    if (input.amountCents > refundable.available) return { kind: "bad_amount" as const, ...refundable };
    // What comes off the code: the money that was on it, and not what was paid after the release.
    const fromCode = Math.max(0, input.amountCents - refundable.offCode);
    const reason = input.reason.slice(0, 180);
    // What a released booking refunds comes off the code its money went into: the money comes back once. The client is
    // told, and told again should the refund not go through.
    const code = fromCode > 0 ? refundable.code : null;
    if (code && !(await takeOffRescheduleCode(tx, code.id, fromCode))) return { kind: "bad_amount" as const, ...refundable };
    const told = code
      ? {
          to: booking.customerEmail,
          name: booking.customerName,
          ref: booking.ref,
          code: code.code,
          cents: fromCode,
          leftCents: code.valueCents - fromCode,
          usable: spendable(code, deps.now),
          byHand: false,
        }
      : null;
    const toldId = told ? await queueEmail(tx, codeRefundEmail({ ...told, state: "sent" })) : null;
    // A refund while the booking was paid beyond its price gives that back first: should its price go up again, it owes
    // that part again, and not the rest, which is the studio's goodwill (`paidTowardPriceCentsByBooking`).
    const creditLeft = (await creditLeftCentsByBooking(tx, [booking])).get(booking.id) ?? 0;
    const refundIds = await recordRefunds(tx, booking.id, input.amountCents, reason || `Refund for ${booking.ref}`, false, creditLeft);
    // A reschedule code asked for while the booking stands is worth what the booking holds: less this refund.
    await takeOffPendingRescheduleCode(tx, booking.id, input.amountCents);
    // An owner's refund settles what the site suggested for the booking, whatever its amount (question 178); a staff
    // member's does not.
    const settled = input.byOwner === false ? null : await clearRefundSuggestion(tx, booking.id);
    const label = labelOf(booking);
    await recordEvent(tx, {
      bookingId: booking.id,
      from: label,
      to: label,
      actor: input.actor || BY_STUDIO,
      at: deps.now,
      note: `Refund ${formatCents(input.amountCents)} to the card${reason ? `: ${reason}` : ""}${
        code
          ? `; ${fromCode < input.amountCents ? `${formatCents(fromCode)} of it ` : ""}taken off the reschedule code ${code.code}, which has ${formatCents(code.valueCents - fromCode)} left`
          : ""
      }`,
    });
    const client = settled && !told ? { to: booking.customerEmail, name: booking.customerName, ref: booking.ref } : null;
    return { kind: "done" as const, refundIds, told, toldId, client };
  });
  if (outcome.kind === "not_found") return { ok: false, status: 404, code: "not_found", message: "Booking not found." };
  if (outcome.kind === "dealt_with") return { ok: false, status: 409, code: "dealt_with", message: "That refund was already dealt with." };
  if (outcome.kind === "bad_amount") return { ok: false, status: 400, code: "bad_amount", message: tooMuchText(outcome) };
  const refund = await sendRefunds(db, outcome.refundIds, deps);
  // The client was told the studio would let them know (question 178).
  if (outcome.client) await queueEmail(db, suggestedRefundSentEmail({ ...outcome.client, cents: input.amountCents, sent: refund === "sent" }));
  if ((refund === "pending" || refund === "waiting") && outcome.told && outcome.toldId) {
    const notYet = codeRefundEmail({ ...outcome.told, state: "not_yet" });
    if (!(await replaceQueuedEmail(db, outcome.toldId, notYet))) await queueEmail(db, notYet);
  }
  return { ok: true, refund, refundCents: input.amountCents };
}
