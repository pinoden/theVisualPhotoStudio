import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { bookings, paymentLinks, payments, refunds, studioHolds, studios } from "@/db/schema";
import { suggestRefund } from "./refund-suggestions";
import { PG_UNIQUE_VIOLATION, pgErrorCode, type Db, type DbLike } from "@/db/client";
import { labelOf } from "@/lib/domain/labels";
import { formatCents } from "@/lib/domain/pricing";
import { can, worksInAdmin } from "@/lib/abilities";
import type { AuthUser } from "./auth";
import { isBookingRef } from "@/lib/booking-ref";
import { latePaymentEmail, payLinkEmail, paymentReceivedEmail, queueEmail, replaceQueuedEmail } from "./email";
import { BY_CUSTOMER, BY_SYSTEM, recordEvent } from "./history";
import { chargesPaidOf, owedCents } from "./money";
import type { PaymentProvider } from "./payments";
import { loadSettings } from "./settings";
import { OTHER_MONEY_LINK, payLinkPossible } from "./test-mode";
import { formatInstant } from "./tz";
import { FAKE_ID_PREFIX } from "@/lib/fake-payment"; // FAKE PAYMENT

/**
 * A payment link: a page of the card processor where a client pays, by card,
 * what a booking made in the admin still owes. The owner's answer of
 * 2026-11-15: "add an option to send them a payment link to Square".
 *
 * How it goes:
 *  1. An administrator presses "Email a payment link". The processor makes a
 *     link for exactly what the booking owes, and the client is emailed the
 *     address of a page on this site (`/pay/<id>`), which leads to it.
 *  2. The client pays on the processor's page and is sent back to that page.
 *  3. The site asks the processor whether the link was paid: when the client
 *     comes back, when an administrator presses "Check", and from the
 *     scheduled task. A paid link becomes an ordinary card payment on the
 *     booking, so it is refunded like any other.
 *
 * One booking has at most one open link (the database enforces it), and
 * while one is open no payment can be recorded by hand: the client could
 * otherwise pay twice. Verified against Square's sandbox on 2026-11-15.
 */

type BookingRow = typeof bookings.$inferSelect;
type LinkRow = typeof paymentLinks.$inferSelect;

export interface PayLinkDeps {
  now: Date;
  /** Site origin: the client is sent to a page of this site, which leads to the processor's. */
  baseUrl: string;
  /** null when no processor is configured: no link can be made. */
  payments: PaymentProvider | null;
  /** Where the notice of a refund goes: a payment that arrives for a booking no longer active is refunded. */
  ownerEmail?: string | null;
}

/** A booking that can still be paid for: money that arrives for any other is given back. */
const ACTIVE = ["confirmed", "completed", "no_show"];

export interface PayLinkView {
  id: string;
  amountCents: number;
  status: "open" | "paid" | "cancelled";
  createdBy: string;
  createdAt: string;
  /** The processor that made it (`PaymentProvider.name`): one that is not the processor set up now cannot be paid or asked about. */
  provider: string;
}

/** The address the client is emailed: a page of this site that shows what is owed and leads to the processor. */
function payPageUrl(baseUrl: string, linkId: string): string {
  return `${baseUrl.replace(/\/$/, "")}/pay/${linkId}`;
}

/** The link a booking has open, if any: a booking has one at most. */
async function openLinkOf(db: DbLike, bookingId: string): Promise<LinkRow | undefined> {
  const [row] = await db
    .select()
    .from(paymentLinks)
    .where(and(eq(paymentLinks.bookingId, bookingId), eq(paymentLinks.status, "open")))
    .limit(1);
  return row;
}

/** The link a booking has open, if any, as a page shows it. */
export async function openPayLinkOf(db: DbLike, bookingId: string): Promise<PayLinkView | null> {
  const row = await openLinkOf(db, bookingId);
  return row ? view(row) : null;
}

/**
 * Why a booking's price cannot go down just now: a payment link is open for it, and a link asks for what the booking
 * owed when it was made (the tester's pass of 2026-12-05: a link opened for $21.30 took $21.30 after the booking had
 * stopped owing it). An administrator cancels the link first, as before removing a charge; `then` is what they do
 * next ("change the booking"). Null when no link is open.
 */
export async function openLinkBlocks(db: DbLike, bookingId: string, then: string): Promise<string | null> {
  const link = await openLinkOf(db, bookingId);
  return link ? `A payment link for ${formatCents(link.amountCents)} is open for this booking. Cancel the link first, then ${then}.` : null;
}

/** Whether an open link asks for more than its booking owes now: the booking's price went down after the link was made. */
async function asksTooMuch(db: DbLike, link: Pick<LinkRow, "amountCents">, booking: Pick<BookingRow, "id" | "totalCents" | "status">, now: Date): Promise<boolean> {
  return link.amountCents > (await dueCentsOf(db, booking, now));
}

function view(row: LinkRow): PayLinkView {
  return {
    id: row.id,
    amountCents: row.amountCents,
    status: row.status,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    provider: row.provider,
  };
}

/** What a booking still owes: its price less every payment that succeeded. */
/** What a booking still owes, the one rule of the site (`owedCents` in money.ts). */
const dueCentsOf = (db: DbLike, booking: Pick<BookingRow, "id" | "totalCents" | "status">, now: Date) => owedCents(db, booking, now);

async function studioNamesOf(db: DbLike, bookingId: string): Promise<string> {
  const rows = await db
    .select({ name: studios.name })
    .from(studioHolds)
    .innerJoin(studios, eq(studios.id, studioHolds.studioId))
    .where(eq(studioHolds.bookingId, bookingId))
    .orderBy(asc(studios.sortOrder));
  return rows.map((row) => row.name).join(" + ");
}

export type SendPayLinkBlock =
  | "forbidden"
  | "not_found"
  | "not_active"
  | "nothing_due"
  | "no_processor"
  | "other_amount_open"
  | "other_processor_open"
  /** The booking is of the other kind of money than the card processor set up now moves. */
  | "other_money"
  | "processor_refused";

export type SendPayLinkResult =
  | { ok: true; amountCents: number; /** True when a link already open was emailed again, and no new one was made. */ again: boolean }
  | { ok: false; reason: SendPayLinkBlock; message: string };

const refuse = (reason: SendPayLinkBlock, message: string) => ({ ok: false as const, reason, message });

/**
 * Email the client a link to pay what their booking still owes. Pressing it
 * again while the link is open emails the same link again.
 */
export async function sendPayLink(db: Db, viewer: AuthUser, ref: string, deps: PayLinkDeps): Promise<SendPayLinkResult> {
  const settings = await loadSettings(db);
  if (!can(viewer, "recordPayments", settings)) return refuse("forbidden", "You cannot send payment links.");
  if (!isBookingRef(ref)) return refuse("not_found", "Booking not found.");
  const [booking] = await db.select().from(bookings).where(eq(bookings.ref, ref)).limit(1);
  // Staff are told "forbidden" for an unknown reference too, so they cannot probe for bookings.
  if (!booking) return viewer.role === "owner" ? refuse("not_found", "Booking not found.") : refuse("forbidden", "You cannot send a payment link for that booking.");
  if (!worksInAdmin(viewer.role)) return refuse("forbidden", "You cannot send a payment link for that booking.");
  if (!["confirmed", "completed", "no_show"].includes(booking.status)) {
    return refuse("not_active", "A payment link can be sent for a booking that is confirmed or has taken place, not for a cancelled one.");
  }
  // A link takes the kind of money its card processor moves: real money is not charged for a booking made in test
  // mode, and a pretend payment does not mark a real booking paid (src/server/test-mode.ts).
  if (deps.payments && !payLinkPossible(deps.payments.name, booking.moneyKind)) return refuse("other_money", OTHER_MONEY_LINK[booking.moneyKind]);
  const dueCents = await dueCentsOf(db, booking, deps.now);
  if (dueCents <= 0) return refuse("nothing_due", "Nothing is owed for this booking.");

  // What the amount includes beyond the price, each with what it is for (question 36): what is still unpaid of each, read
  // as the amount itself is, so that they never add up to more (the tester's fourth pass of 2026-11-18).
  const charges = (await chargesPaidOf(db, booking, deps.now))
    .filter((charge) => charge.amountCents > charge.paidCents)
    .map((charge) => ({ label: charge.label, cents: charge.amountCents - charge.paidCents }));
  const email = (linkId: string) =>
    queueEmail(
      db,
      payLinkEmail({
        to: booking.customerEmail,
        name: booking.customerName,
        ref: booking.ref,
        when: formatInstant(booking.startAt),
        amountCents: dueCents,
        payUrl: payPageUrl(deps.baseUrl, linkId),
        charges,
      }),
    );

  const open = await openPayLinkOf(db, booking.id);
  if (open) {
    // A link the processor set up now did not make (one of test mode, left after the real keys went in) cannot be paid.
    if ((deps.payments?.name ?? null) !== open.provider) {
      return refuse(
        "other_processor_open",
        "The open payment link of this booking was made by another card processor than the one set up now (in test mode, or with Square's other account), so it cannot be paid. An owner closes it by hand first; then a new one can be emailed.",
      );
    }
    if (open.amountCents !== dueCents) {
      return refuse(
        "other_amount_open",
        `A payment link for ${formatCents(open.amountCents)} is still open, and the booking now owes ${formatCents(dueCents)}. Cancel that link first.`,
      );
    }
    await email(open.id);
    return { ok: true, amountCents: dueCents, again: true };
  }

  if (!deps.payments) return refuse("no_processor", "Card payments are not set up, so no payment link can be made.");
  const made = await makeLink(db, booking, dueCents, viewer.email, "Payment link for {amount} emailed to the client", deps);
  if (!made.ok) return refuse("processor_refused", made.message);
  await email(made.id);
  return { ok: true, amountCents: dueCents, again: !made.fresh };
}

/**
 * A new link at the processor for `dueCents`, written on the booking with `note` in its history ("{amount}" becomes the
 * amount). One made for the booking by someone else in the same moment stands, and is answered instead (`fresh` false).
 */
async function makeLink(
  db: Db,
  booking: BookingRow,
  dueCents: number,
  createdBy: string,
  note: string,
  deps: PayLinkDeps,
): Promise<{ ok: true; id: string; fresh: boolean } | { ok: false; message: string }> {
  if (!deps.payments) return { ok: false, message: "Card payments are not set up, so no payment link can be made." };
  const id = randomUUID();
  const made = await deps.payments.createPayLink({
    amountCents: dueCents,
    idempotencyKey: id,
    title: `Booking ${booking.ref}: ${await studioNamesOf(db, booking.id)}, ${formatInstant(booking.startAt)}`,
    note: `${booking.ref} ${booking.customerName}`,
    returnUrl: payPageUrl(deps.baseUrl, id),
  });
  if (!made.ok) return { ok: false, message: `The payment link could not be made: ${made.message}` };

  try {
    await db.transaction(async (tx) => {
      await tx.insert(paymentLinks).values({
        id,
        bookingId: booking.id,
        provider: deps.payments!.name,
        providerLinkId: made.linkId,
        providerOrderId: made.orderId,
        url: made.url,
        amountCents: dueCents,
        createdBy,
        createdAt: deps.now,
      });
      const label = labelOf(booking);
      await recordEvent(tx, { bookingId: booking.id, from: label, to: label, actor: createdBy, at: deps.now, note: note.replace("{amount}", formatCents(dueCents)) });
    });
  } catch (error) {
    // Someone else made a link for this booking in the same moment: theirs stands, and this one is withdrawn.
    if (pgErrorCode(error) !== PG_UNIQUE_VIOLATION) throw error;
    await deps.payments.cancelPayLink(made.linkId).catch(() => undefined);
    const theirs = await openPayLinkOf(db, booking.id);
    if (!theirs) return { ok: false, message: "The payment link could not be made. Please try again." };
    return { ok: true, id: theirs.id, fresh: false };
  }
  return { ok: true, id, fresh: true };
}

export type ClientPayLinkResult = { ok: true; linkId: string } | { ok: false; message: string };

/**
 * The client pays what their booking owes, by card, from its page (question 155: premium equipment reserved after
 * booking "paid separately"): a payment link of their own, opened at once rather than emailed. An open link for
 * another amount (made before the booking changed) is withdrawn first, once the processor says it was not paid.
 */
export async function clientPayLink(db: Db, ref: string, actor: { kind: "token"; token: string } | { kind: "customer"; email: string }, deps: PayLinkDeps): Promise<ClientPayLinkResult> {
  if (!isBookingRef(ref)) return { ok: false, message: "Booking not found." };
  const [booking] = await db.select().from(bookings).where(eq(bookings.ref, ref)).limit(1);
  const { mayAct } = await import("./manage");
  if (!booking || !mayAct(booking, actor)) return { ok: false, message: "Booking not found." };
  if (booking.status !== "confirmed") return { ok: false, message: "Only a confirmed booking can be paid here." };
  if (deps.payments && !payLinkPossible(deps.payments.name, booking.moneyKind)) return { ok: false, message: "This booking cannot be paid online: please pay at the studio." };
  const dueCents = await dueCentsOf(db, booking, deps.now);
  if (dueCents <= 0) return { ok: false, message: "Nothing is owed for this booking." };
  const open = await openPayLinkOf(db, booking.id);
  if (open && (deps.payments?.name ?? null) === open.provider && open.amountCents === dueCents) return { ok: true, linkId: open.id };
  if (open) {
    const earlier = await withdrawClientLink(db, booking.id, deps);
    if (earlier === "unanswered") return { ok: false, message: "Your booking's earlier payment link could not be checked just now. Please try again later, or pay at the studio." };
    if (earlier === "paid") return { ok: false, message: "Your earlier payment link was just paid: please look at your booking again." };
  }
  const made = await makeLink(db, booking, dueCents, BY_CUSTOMER, "Payment link for {amount} opened by the client", deps);
  return made.ok ? { ok: true, linkId: made.id } : { ok: false, message: "Card payment is not available just now: please pay at the studio." };
}

/**
 * The client's own doing changes what their booking owes (equipment taken off on its page), or they press "Pay now"
 * again after it changed: the link opened before asks for the earlier amount, so it is withdrawn, once the processor
 * says it was not paid. `gone`: none is open now. `paid`: it was paid meanwhile, and is recorded. `unanswered`: the
 * processor could not say, so the link stays, and what the client asked for waits.
 */
export async function withdrawClientLink(db: Db, bookingId: string, deps: PayLinkDeps): Promise<"gone" | "paid" | "unanswered"> {
  const link = await openLinkOf(db, bookingId);
  if (!link) return "gone";
  const result = await withdraw(db, link, deps, BY_CUSTOMER);
  return !result.ok ? "unanswered" : result.outcome === "was_paid" ? "paid" : "gone";
}

/**
 * Record a link's payment on its booking. Safe to call twice and from two
 * places at once: the link is claimed first, and only the caller that claims
 * it writes the payment. One that arrives for a booking that is no longer
 * active is refunded to the card in full at once: the cancellation, or the
 * code, was worked out without it. A booking now ends only once the processor
 * has said whether its link was paid (`waitToEnd` in manage.ts), so this is a
 * payment made after that, while the link could not be withdrawn yet. Answers
 * whether it was recorded, and the refund to send when it is given back.
 */
type LateRefund = { refundId: string; emailId: string; email: Omit<Parameters<typeof latePaymentEmail>[0], "state"> };

/** The reason of the refund of a payment that arrived after its booking ended, by which it is told from any other. */
const lateReason = (ref: string, ended: string) => `Paid after ${ref} ${ended}`;

/**
 * The refund `settle` made of a link's payment that arrived after its booking
 * ended, if there is one: whether the processor took it, or it has not
 * reached the card yet (waiting, or failed and tried again). Any other refund
 * of the same payment is a cancellation's or an owner's, and is not this.
 */
async function lateRefundOf(db: DbLike, paymentId: string, ref: string): Promise<{ made: boolean } | null> {
  const [refund] = await db
    .select({ status: refunds.status })
    .from(refunds)
    .where(and(eq(refunds.paymentId, paymentId), sql`starts_with(${refunds.reason}, ${lateReason(ref, "")})`))
    .limit(1);
  if (refund) return { made: refund.status === "succeeded" };
  // Since 2026-12-08 it waits for an owner first (question 178): due back, not made yet.
  const [waiting] = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.ref, ref), sql`${bookings.refundSuggestedCents} > 0`, sql`strpos(${bookings.refundSuggestedNote}, ${lateReason(ref, "")}) > 0`))
    .limit(1);
  return waiting ? { made: false } : null;
}

/**
 * Close an open link that was not paid, and say how in its booking's history: "Payment link for $50.00 <how>". Does
 * nothing to a link that is no longer open: another request closed it, or recorded it as paid, in the meantime.
 */
async function closeUnpaid(db: Db, link: Pick<LinkRow, "id" | "bookingId" | "amountCents">, at: Date, actor: string, how: string): Promise<void> {
  await db.transaction(async (tx) => {
    const closed = await tx
      .update(paymentLinks)
      .set({ status: "cancelled", cancelledAt: at })
      .where(and(eq(paymentLinks.id, link.id), eq(paymentLinks.status, "open")))
      .returning({ id: paymentLinks.id });
    if (closed.length === 0) return;
    const [booking] = await tx.select().from(bookings).where(eq(bookings.id, link.bookingId)).limit(1);
    const label = labelOf(booking);
    await recordEvent(tx, { bookingId: booking.id, from: label, to: label, actor, at, note: `Payment link for ${formatCents(link.amountCents)} ${how}` });
  });
}

async function settle(
  db: Db,
  link: LinkRow,
  paid: { paymentId: string; amountCents: number },
  now: Date,
  /** Where the owners are told of a refund to review (question 178). */
  notice: { ownerEmail?: string | null; baseUrl?: string } = {},
): Promise<{ settled: boolean; late?: LateRefund }> {
  return db.transaction(async (tx) => {
    const claimed = await tx
      .update(paymentLinks)
      .set({ status: "paid", paidAt: now })
      .where(and(eq(paymentLinks.id, link.id), eq(paymentLinks.status, "open")))
      .returning({ id: paymentLinks.id });
    if (claimed.length === 0) return { settled: false };

    const [booking] = await tx.select().from(bookings).where(eq(bookings.id, link.bookingId)).for("update").limit(1);
    const [payment] = await tx
      .insert(payments)
      .values({
        bookingId: link.bookingId,
        provider: link.provider,
        providerPaymentId: paid.paymentId,
        amountCents: paid.amountCents,
        status: "succeeded",
        note: "Paid by card through the payment link",
        createdAt: now,
      })
      .returning({ id: payments.id });
    await tx.update(paymentLinks).set({ paymentId: payment.id }).where(eq(paymentLinks.id, link.id));

    const label = labelOf(booking);
    if (!ACTIVE.includes(booking.status)) {
      const released = booking.cancelReason === "rescheduled";
      const ended = released ? "was released for a reschedule code" : "was cancelled";
      // The client's in full, and given back by an owner (question 178): left for them under Refunds, Action required.
      await suggestRefund(
        tx,
        booking,
        paid.amountCents,
        `${lateReason(booking.ref, ended)}: the payment of ${formatCents(paid.amountCents)} through the payment link came after it ended, so it is the client's in full.`,
        { now, ...notice },
      );
      await recordEvent(tx, {
        bookingId: booking.id,
        from: label,
        to: label,
        actor: BY_SYSTEM,
        at: now,
        note: `Payment of ${formatCents(paid.amountCents)} received through the payment link after the booking ${ended}; it is due back to the card in full, for the studio to refund`,
      });
      const email = { to: booking.customerEmail, name: booking.customerName, ref: booking.ref, amountCents: paid.amountCents, released };
      await queueEmail(tx, latePaymentEmail({ ...email, state: "review" }));
      return { settled: true };
    }

    const dueCents = await dueCentsOf(tx, booking, now);
    await recordEvent(tx, {
      bookingId: booking.id,
      from: label,
      to: label,
      actor: BY_CUSTOMER,
      at: now,
      note: `Payment of ${formatCents(paid.amountCents)} received through the payment link${
        dueCents > 0 ? `; ${formatCents(dueCents)} still to pay` : "; paid in full"
      }`,
    });
    await queueEmail(
      tx,
      paymentReceivedEmail({
        to: booking.customerEmail,
        name: booking.customerName,
        ref: booking.ref,
        when: formatInstant(booking.startAt),
        amountCents: paid.amountCents,
        method: "Card, through the payment link",
        dueCents,
        online: true,
      }),
    );
    return { settled: true };
  });
}

/**
 * Send the refund of a payment that arrived too late (`settle`). When it does
 * not go through, its email says so, as a cancellation's does; left waiting,
 * it is sent by the scheduled task.
 */
async function giveBackLate(db: Db, late: LateRefund | undefined, deps: PayLinkDeps): Promise<void> {
  if (!late) return;
  // Imported here: manage.ts withdraws a booking's link through this module.
  const { processRefund } = await import("./manage");
  const status = await processRefund(db, late.refundId, { now: deps.now, payments: deps.payments, ownerEmail: deps.ownerEmail ?? null, baseUrl: deps.baseUrl });
  if (status === "succeeded") return;
  const notYet = latePaymentEmail({ ...late.email, state: "not_yet" });
  if (!(await replaceQueuedEmail(db, late.emailId, notYet))) await queueEmail(db, notYet);
}

/**
 * For a client's account: record the payment links of their active bookings
 * that were paid and not seen yet, before the account says what cancelling or
 * moving would do (`noticePaidLink`).
 */
export async function noticePaidLinksOf(db: Db, email: string, deps: PayLinkDeps, afterward?: (work: Promise<unknown>) => void): Promise<UnseenLink> {
  const open = await db
    .select({ id: bookings.id, status: bookings.status })
    .from(paymentLinks)
    .innerJoin(bookings, eq(bookings.id, paymentLinks.bookingId))
    .where(and(eq(paymentLinks.status, "open"), eq(bookings.customerEmail, email.trim().toLowerCase())));
  // `lookAtPayLink` never throws, so the work can go on by itself once the page stops waiting for it. It answers
  // whether the link of a booking that stands could not be asked about.
  const work = (async () => {
    let unseen: UnseenLink = null;
    for (const booking of open) {
      const look = await lookAtPayLink(db, booking, deps);
      if (!ACTIVE.includes(booking.status)) continue;
      if (look === "foreign") unseen = "foreign";
      else if (look === "unanswered" && unseen === null) unseen = "unanswered";
    }
    return unseen;
  })();
  afterward?.(work);
  // What the account says of a booking whose link nobody could say anything about in time (see `noticeBookingPayments`).
  const answer = await withinSeconds(PAGE_WAIT_SECONDS, work);
  return answer === undefined ? (open.some((booking) => ACTIVE.includes(booking.status)) ? "unanswered" : null) : answer;
}

/** A page's word on a payment link it could not check: the processor could not say, or the link is another processor's. */
export type UnseenLink = "unanswered" | "foreign" | null;

/** What became of a booking's open payment link when the processor was asked: `none` when it had none. */
/** `foreign`: made by another processor than the one set up now, which can never be asked about it. */
export type LinkLook = "none" | "open" | "paid" | "cancelled" | "unanswered" | "foreign" | "unknown";

/**
 * How long a page waits for the processor before it is drawn without its
 * answer. The processor's own calls wait up to 10 seconds each, and are tried
 * three times: a client is not kept looking at an empty page meanwhile.
 */
export const PAGE_WAIT_SECONDS = 4;

/** Waits for `work` at most `seconds`, and then answers undefined; the work goes on by itself, and must not throw. */
export async function withinSeconds<T>(seconds: number, work: Promise<T>): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), seconds * 1000);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A booking's open payment link, as a page about the booking or a change to
 * it finds it: while the booking is active, a payment made on the
 * processor's page is recorded (`noticePaidLink`); once it is not, the link is
 * withdrawn, so that nobody pays for it any more (and recorded, should it have
 * been paid after all). Never throws.
 */
export async function lookAtPayLink(db: Db, booking: { id: string; status: string }, deps: PayLinkDeps): Promise<LinkLook> {
  if (ACTIVE.includes(booking.status)) return noticePaidLink(db, booking.id, deps);
  try {
    const link = await openLinkOf(db, booking.id);
    if (!link) return "none";
    const result = await withdraw(db, link, deps, BY_SYSTEM);
    return result.ok ? (result.outcome === "was_paid" ? "paid" : "cancelled") : "unanswered";
  } catch (error) {
    console.error("Could not withdraw the payment link of booking", booking.id, error);
    return "unanswered";
  }
}

/**
 * Before a booking is cancelled or released for a reschedule code: ask the
 * processor whether its open link was paid, and record the payment while the
 * booking is still active, so that what is decided counts it (the terms of a
 * cancellation, a code's value). Answers what the processor said:
 * `unanswered` when it could not say, so that a client's change waits for it
 * and the studio's cancellation is refused (`waitToEnd`, `ownerCancelBooking`
 * in manage.ts: the owners' answer of 2026-11-20 to question 23).
 */
async function noticePaidLink(db: Db, bookingId: string, deps: PayLinkDeps): Promise<LinkLook> {
  try {
    const link = await openLinkOf(db, bookingId);
    return link ? await checkPayLink(db, link.id, deps) : "none";
  } catch (error) {
    console.error("Could not ask whether the payment link of booking", bookingId, "was paid", error);
    return "unanswered";
  }
}

/**
 * Ask the processor whether an open link was paid, and record it if so.
 * Returns the link's status afterwards: "open" also when no processor is set
 * up to ask, because nothing is known to have changed; "foreign" for a link of
 * another processor than the one set up now, which can never be asked; "unanswered" when the
 * processor was asked and could not say, so that the link may have been paid;
 * "unknown" for an address that is no link.
 */
export async function checkPayLink(db: Db, linkId: string, deps: PayLinkDeps): Promise<"open" | "paid" | "cancelled" | "unanswered" | "foreign" | "unknown"> {
  if (!/^[0-9a-f-]{36}$/i.test(linkId)) return "unknown";
  const [link] = await db.select().from(paymentLinks).where(eq(paymentLinks.id, linkId)).limit(1);
  if (!link) return "unknown";
  if (link.status !== "open") return link.status;
  // A link made by another processor than the one set up (one of test mode left after the real keys went in), or with
  // none set up now, cannot be asked about: as good as a processor that cannot say. It counts as asked, so that the
  // scheduled task moves on to the others.
  if (!deps.payments || deps.payments.name !== link.provider) {
    await db.update(paymentLinks).set({ checkedAt: deps.now }).where(eq(paymentLinks.id, link.id));
    return "foreign";
  }

  const state = await deps.payments.payLinkState({ linkId: link.providerLinkId, orderId: link.providerOrderId });
  await db.update(paymentLinks).set({ checkedAt: deps.now }).where(eq(paymentLinks.id, link.id));
  if (state.state === "paid") {
    const { late } = await settle(db, link, state, deps.now, deps);
    await giveBackLate(db, late, deps);
    return "paid";
  }
  if (state.state === "cancelled") {
    // Cancelled at the processor itself (an owner deleted it in Square): the history says so.
    await closeUnpaid(db, link, deps.now, BY_SYSTEM, "found cancelled at the card processor");
    return "cancelled";
  }
  return state.state === "unknown" ? "unanswered" : "open";
}

/**
 * Why nothing could be learned about a link, for an administrator: the processor could not say, or the link is
 * another processor's. `withdrawing`: said when it was to be withdrawn, and so was not.
 */
function cannotAskText(link: LinkRow, deps: PayLinkDeps, withdrawing: boolean): string {
  const not = withdrawing ? ", so it was not withdrawn" : "";
  if (!deps.payments) {
    return `No card processor is set up now, so the site cannot ask whether the link was paid${not}. Look it up in Square: an owner can then close it here by hand.`;
  }
  return deps.payments.name === link.provider
    ? `The card processor could not say whether the link was paid${not}. Try again in a moment. If it goes on, look the link up in Square: an owner can then close it here by hand.`
    : `This link was made by another card processor than the one set up now (in test mode, or with Square's other account), which the site cannot ask${not}. Look it up there: an owner can then close it here by hand.`;
}

/**
 * `late`: paid for a booking that had ended, and so refunded in full (`made`), or due back (`lateRefundOf`). `finished`:
 * what the client asked for that waited for this link, done now that the site knows (`finishWaitingOf`).
 */
export type CancelPayLinkResult =
  | { ok: true; outcome: "cancelled" | "was_paid"; late?: { made: boolean }; finished?: "cancel" | "reschedule" }
  | { ok: false; message: string };

/**
 * A client's cancellation or move that waited for this booking's link (`finishWaitingEnd` in manage.ts), finished now
 * that the site knows whether the link was paid. Answers what was finished, if anything.
 */
async function finishWaitingOf(db: Db, bookingId: string, deps: PayLinkDeps): Promise<"cancel" | "reschedule" | null> {
  const [booking] = await db.select({ request: bookings.endRequest }).from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  if (!booking?.request) return null;
  // Imported here: manage.ts withdraws a booking's link through this module.
  const { finishWaitingEnd } = await import("./manage");
  const done = await finishWaitingEnd(db, bookingId, { now: deps.now, payments: deps.payments, ownerEmail: deps.ownerEmail ?? null, baseUrl: deps.baseUrl });
  return done === "finished" ? booking.request : null;
}

/**
 * Withdraw an open link at the processor, so that it can no longer be paid.
 * The processor is asked first whether it was paid in the meantime: a paid
 * link is recorded as paid, never cancelled.
 */
async function withdraw(db: Db, link: LinkRow, deps: PayLinkDeps, actor: string, how = "cancelled"): Promise<CancelPayLinkResult> {
  const seen = await checkPayLink(db, link.id, deps);
  if (seen === "paid") return { ok: true, outcome: "was_paid" };
  // Already cancelled at the processor: nothing more to withdraw.
  if (seen === "cancelled") return { ok: true, outcome: "cancelled" };
  // Withdrawn only once the processor has said it was not paid: one it could not answer about may have been, and
  // its payment would be lost with it. The scheduled task asks again.
  if (seen !== "open" || !deps.payments) return { ok: false, message: cannotAskText(link, deps, true) };
  const gone = await deps.payments.cancelPayLink(link.providerLinkId);
  if (!gone.ok) return { ok: false, message: `The link could not be cancelled: ${gone.message}` };

  await closeUnpaid(db, link, deps.now, actor, how);
  return { ok: true, outcome: "cancelled" };
}

/** What a booking's history says of a link withdrawn because it asked for more than the booking owes. */
const OUTDATED = "cancelled: the booking owes less now";

/** An administrator cancels the open link of a booking: to record cash instead, or because the amount changed. */
export async function cancelPayLink(db: Db, viewer: AuthUser, ref: string, deps: PayLinkDeps): Promise<CancelPayLinkResult> {
  const settings = await loadSettings(db);
  if (!can(viewer, "recordPayments", settings) || !isBookingRef(ref)) return { ok: false, message: "Booking not found." };
  const [booking] = await db.select().from(bookings).where(eq(bookings.ref, ref)).limit(1);
  if (!booking || !worksInAdmin(viewer.role)) return { ok: false, message: "Booking not found." };
  const link = await openLinkOf(db, booking.id);
  if (!link) return { ok: false, message: "This booking has no open payment link." };
  return withdraw(db, link, deps, viewer.email);
}

/**
 * An owner closes an open link that the processor cannot say anything about
 * (a link it no longer knows: made with other keys, or for another location),
 * once they have looked it up in Square and found it unpaid. The site then
 * stops asking about it, and a payment can be recorded by hand. A link the
 * processor can answer about is withdrawn the usual way, or recorded as paid.
 * The owner's decision, written into the booking's history: a link is
 * otherwise never marked cancelled unless the processor confirmed it. A
 * cancellation or move the client asked for that waited for the link is then
 * done (`finishWaitingOf`).
 */
export async function closePayLinkByHand(db: Db, viewer: AuthUser, ref: string, deps: PayLinkDeps): Promise<CancelPayLinkResult> {
  const result = await closeByHand(db, viewer, ref, deps);
  if (!result.ok) return result;
  const [booking] = await db.select({ id: bookings.id }).from(bookings).where(eq(bookings.ref, ref)).limit(1);
  const finished = booking ? await finishWaitingOf(db, booking.id, deps) : null;
  return finished ? { ...result, finished } : result;
}

async function closeByHand(db: Db, viewer: AuthUser, ref: string, deps: PayLinkDeps): Promise<CancelPayLinkResult> {
  if (viewer.role !== "owner" || !isBookingRef(ref)) return { ok: false, message: "Booking not found." };
  const [booking] = await db.select().from(bookings).where(eq(bookings.ref, ref)).limit(1);
  if (!booking) return { ok: false, message: "Booking not found." };
  const link = await openLinkOf(db, booking.id);
  if (!link) return { ok: false, message: "This booking has no open payment link." };
  const seen = await checkPayLink(db, link.id, deps);
  if (seen === "paid") {
    // Paid for a booking that had ended: `settle` gave it back, or is to, and the owner is told which.
    if (ACTIVE.includes(booking.status)) return { ok: true, outcome: "was_paid" };
    const [paid] = await db.select({ paymentId: paymentLinks.paymentId }).from(paymentLinks).where(eq(paymentLinks.id, link.id)).limit(1);
    const late = paid?.paymentId ? await lateRefundOf(db, paid.paymentId, booking.ref) : null;
    return { ok: true, outcome: "was_paid", ...(late ? { late } : {}) };
  }
  // Found cancelled at the processor (deleted in Square, as the page asks): closed, with its line in the history.
  if (seen === "cancelled") return { ok: true, outcome: "cancelled" };
  if (seen !== "unanswered" && seen !== "foreign") return withdraw(db, link, deps, viewer.email);
  // Tried at the processor too, when it is the link's own, for what it is worth: the link is closed here whatever it answers.
  if (deps.payments && deps.payments.name === link.provider) {
    try {
      await deps.payments.cancelPayLink(link.providerLinkId);
    } catch (error) {
      console.error("Could not withdraw the payment link of booking", booking.ref, "at the processor", error);
    }
  }
  await closeUnpaid(db, link, deps.now, viewer.email, "closed by hand: the card processor could not say whether it was paid, and the owner looked it up at the processor");
  return { ok: true, outcome: "cancelled" };
}

/**
 * An administrator asks, for a booking's open link, whether it has been paid. A paid link is recorded at once. Once the
 * processor has answered, a cancellation or move the client asked for that waited for it is done (`finishWaitingOf`).
 */
export async function checkBookingPayLink(
  db: Db,
  viewer: AuthUser,
  ref: string,
  deps: PayLinkDeps,
): Promise<
  { ok: true; status: "open" | "paid" | "cancelled"; late?: { made: boolean }; finished?: "cancel" | "reschedule" } | { ok: false; message: string }
> {
  const settings = await loadSettings(db);
  if (!can(viewer, "recordPayments", settings) || !isBookingRef(ref)) return { ok: false, message: "Booking not found." };
  const [booking] = await db.select().from(bookings).where(eq(bookings.ref, ref)).limit(1);
  if (!booking || !worksInAdmin(viewer.role)) return { ok: false, message: "Booking not found." };
  const open = await openPayLinkOf(db, booking.id);
  if (!open) return { ok: false, message: "This booking has no open payment link." };
  const status = await checkPayLink(db, open.id, deps);
  if (status === "unknown") return { ok: false, message: "The payment link could not be checked." };
  if (status === "unanswered" || status === "foreign") {
    const [link] = await db.select().from(paymentLinks).where(eq(paymentLinks.id, open.id)).limit(1);
    return { ok: false, message: cannotAskText(link, deps, false) };
  }
  const finished = await finishWaitingOf(db, booking.id, deps);
  const done = finished ? { finished } : {};
  if (status !== "paid" || ACTIVE.includes(booking.status)) return { ok: true, status, ...done };
  // Paid for a booking no longer active: `settle` gave it back, or is to.
  const [link] = await db.select({ paymentId: paymentLinks.paymentId }).from(paymentLinks).where(eq(paymentLinks.id, open.id)).limit(1);
  const late = link?.paymentId ? await lateRefundOf(db, link.paymentId, booking.ref) : null;
  return { ok: true, status, ...(late ? { late } : {}), ...done };
}

/**
 * A booking stopped being active (cancelled, released for a reschedule
 * code): its open link is withdrawn, so that nobody pays for it afterwards.
 * Never throws: the cancellation it follows has already happened, and the
 * scheduled task tries again.
 */
export async function closePayLinkOf(db: Db, bookingId: string, deps: PayLinkDeps): Promise<void> {
  try {
    const link = await openLinkOf(db, bookingId);
    if (link) await withdraw(db, link, deps, BY_SYSTEM);
  } catch (error) {
    console.error("Could not withdraw the payment link of booking", bookingId, error);
  }
}

/**
 * The scheduled look at every open link: record the ones that were paid, and
 * withdraw the ones whose booking is no longer active, or owes less than the
 * link asks for (`asksTooMuch`). Safe to run twice.
 */
export async function checkOpenPayLinks(db: Db, deps: PayLinkDeps, limit = 50): Promise<{ paid: number; closed: number }> {
  const open = await db
    .select({ link: paymentLinks, booking: bookings })
    .from(paymentLinks)
    .innerJoin(bookings, eq(bookings.id, paymentLinks.bookingId))
    .where(eq(paymentLinks.status, "open"))
    // The longest unasked first: links the processor cannot answer about never keep the others waiting.
    .orderBy(sql`${paymentLinks.checkedAt} asc nulls first`, asc(paymentLinks.createdAt))
    .limit(limit);
  let paid = 0;
  let closed = 0;
  for (const { link, booking } of open) {
    const outdated = ACTIVE.includes(booking.status) && (await asksTooMuch(db, link, booking, deps.now));
    if (ACTIVE.includes(booking.status) && !outdated) {
      if ((await checkPayLink(db, link.id, deps)) === "paid") paid++;
    } else {
      const result = await withdraw(db, link, deps, BY_SYSTEM, outdated ? OUTDATED : undefined);
      if (result.ok && result.outcome === "was_paid") paid++;
      else if (result.ok) closed++;
    }
  }
  return { paid, closed };
}

/** What the page a client is emailed shows. Null for an address that is no link. */
export interface PayPage {
  id: string;
  /**
   * `refunded`: paid after the booking had ended, and given back in full (`late` says how far that has gone).
   * `closed`: the booking has ended, so nothing is to be paid here, whether or not the link was withdrawn yet.
   */
  status: "open" | "paid" | "cancelled" | "refunded" | "closed";
  /** For `refunded`: how the booking ended, and whether the refund was made or has not reached the card yet. */
  late: { released: boolean; made: boolean } | null;
  /**
   * For `closed`: whether the booking was released for a reschedule code rather than cancelled. `waiting`: not ended yet;
   * the client asked for it, and that waits for the processor to say whether this link was paid (`waitToEnd`).
   */
  closed: { released: boolean; waiting: boolean } | null;
  /** For `cancelled`: the link is still open, but another processor's than the one set up now, so it cannot be paid. */
  foreign: boolean;
  /** For `cancelled`: the link asked for more than the booking owes now, so it takes nothing. */
  outdated: boolean;
  /**
   * A cancelled link the client opened themselves from their booking's page (a change of theirs withdrew it), for a
   * booking that stands: that page shows what is owed now and pays it, which this page says rather than "call us" alone
   * (the test session of 2026-12-05).
   */
  fromBookingPage: boolean;
  amountCents: number;
  ref: string;
  studios: string;
  /** The booking's start, as the studio's clock shows it. */
  when: string;
  /** The processor's page, while the link is open. */
  processorUrl: string | null;
  /** True for the pretend processor of development and test mode: the page then offers a pretend payment. */
  pretend: boolean;
  /** FAKE PAYMENT: the page offers the test button too. */
  fakePayment: boolean;
}

/**
 * The page behind the link in the client's email. Opening it asks the
 * processor whether the link was paid, so a client who has just paid and is
 * sent back sees that it arrived. It shows the booking's reference, studios,
 * time and amount, and nothing else about the client: the address is known
 * only to whoever was emailed it.
 */
export async function getPayPage(db: Db, linkId: string, deps: PayLinkDeps): Promise<PayPage | null> {
  if (!/^[0-9a-f-]{36}$/i.test(linkId)) return null;
  const read = async () =>
    (
      await db
        .select({ link: paymentLinks, booking: bookings })
        .from(paymentLinks)
        .innerJoin(bookings, eq(bookings.id, paymentLinks.bookingId))
        .where(eq(paymentLinks.id, linkId))
        .limit(1)
    )[0];
  const first = await read();
  if (!first) return null;
  // A client sent back from paying sees that it arrived; the link of a booking that has ended is withdrawn.
  await lookAtPayLink(db, first.booking, deps);
  let row = (await read()) ?? first;
  // A link that asks for more than the booking owes now (its price went down after the link was made) takes nothing:
  // it is withdrawn, and where the processor cannot be asked just now, it is still not offered here.
  const outdated = row.link.status === "open" && ACTIVE.includes(row.booking.status) && (await asksTooMuch(db, row.link, row.booking, deps.now));
  if (outdated) {
    await withdraw(db, row.link, deps, BY_SYSTEM, OUTDATED).catch(() => undefined);
    row = (await read()) ?? row;
  }
  const ended = !ACTIVE.includes(row.booking.status);
  // The client has asked to cancel or release the booking, and that waits for this link's answer: nothing is paid here
  // meanwhile, so that what they asked for is decided on what was paid before they asked.
  const waits = !ended && row.booking.endRequest !== null;
  const released = ended ? row.booking.cancelReason === "rescheduled" : row.booking.endRequest === "reschedule";
  // Paid for a booking that had ended: `settle` gave it back, and the page says so. A payment that counted while the
  // booking was active stays "paid", whatever a cancellation refunded of it later: that is the cancellation's to tell.
  const back = row.link.status === "paid" && ended && row.link.paymentId ? await lateRefundOf(db, row.link.paymentId, row.booking.ref) : null;
  // A booking that has ended is not paid for here, whether or not its link could be withdrawn yet. Nor is a link that
  // the processor set up now did not make (one of test mode, left after the real keys went in): it cannot be paid.
  const ours = (deps.payments?.name ?? null) === row.link.provider;
  const status: PayPage["status"] = back
    ? "refunded"
    : (ended || waits) && row.link.status !== "paid"
      ? "closed"
      : row.link.status === "open" && (!ours || outdated)
        ? "cancelled"
        : row.link.status;
  return {
    id: row.link.id,
    status,
    late: back ? { released, made: back.made } : null,
    closed: status === "closed" ? { released, waiting: waits } : null,
    foreign: status === "cancelled" && row.link.status === "open" && !ours,
    outdated: status === "cancelled" && outdated,
    fromBookingPage: status === "cancelled" && !outdated && row.link.createdBy === BY_CUSTOMER && !ended,
    amountCents: row.link.amountCents,
    ref: row.booking.ref,
    studios: await studioNamesOf(db, row.booking.id),
    when: formatInstant(row.booking.startAt),
    processorUrl: status === "open" && row.link.provider !== "mock" ? row.link.url : null,
    pretend: row.link.provider === "mock" && ours,
    fakePayment: status === "open" && ours && deps.payments?.offersFakePayment === true, // FAKE PAYMENT
  };
}

/**
 * FAKE PAYMENT (temporary, src/lib/fake-payment.ts): the "Fake Payment" button of a payment link's page. The link is
 * recorded as paid, as `settle` does for one the processor says was paid, and withdrawn at the processor, so that its
 * page takes no second payment. Only for an open link of the test processor set up now.
 */
export async function fakePayLink(db: Db, linkId: string, deps: PayLinkDeps): Promise<boolean> {
  const provider = deps.payments;
  if (!provider?.offersFakePayment) return false;
  const link = await linkToPay(db, linkId, provider.name, deps.now);
  if (!link) return false;
  const result = await settle(db, link, { paymentId: `${FAKE_ID_PREFIX}link_${link.id}`, amountCents: link.amountCents }, deps.now, deps);
  if (!result.settled) return false;
  await giveBackLate(db, result.late, deps);
  await provider.cancelPayLink(link.providerLinkId);
  return true;
}

/**
 * An open link of `provider`, for a payment that the site itself records (test mode's, and the Fake Payment button's).
 * Null for anything else, and for a link that asks for more than its booking owes now: these stand in for a card
 * processor, and take no amount that the link's own page would not offer.
 */
async function linkToPay(db: Db, linkId: string, provider: string, now: Date): Promise<LinkRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(linkId)) return null;
  const [row] = await db
    .select({ link: paymentLinks, booking: bookings })
    .from(paymentLinks)
    .innerJoin(bookings, eq(bookings.id, paymentLinks.bookingId))
    .where(eq(paymentLinks.id, linkId))
    .limit(1);
  if (!row || row.link.provider !== provider || row.link.status !== "open") return null;
  return ACTIVE.includes(row.booking.status) && (await asksTooMuch(db, row.link, row.booking, now)) ? null : row.link;
}

/**
 * Test mode only: the pretend processor "takes" the payment. With no card
 * processor connected nothing is charged, exactly as at checkout in test
 * mode. Refused for a link made by a real processor, and for any link once
 * the site is not in test mode (`configured`, the processor set up now): a
 * link of test mode left after the real keys went in records no money.
 */
export async function pretendToPay(db: Db, linkId: string, now: Date, configured: PaymentProvider | null): Promise<boolean> {
  if (configured?.name !== "mock") return false;
  const link = await linkToPay(db, linkId, "mock", now);
  if (!link) return false;
  // A late payment's refund waits for the scheduled task here: there is no processor to send it in this call.
  return (await settle(db, link, { paymentId: `mock_link_${link.id}`, amountCents: link.amountCents }, now)).settled;
}
