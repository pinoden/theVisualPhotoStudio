import type { Metadata } from "next";
import { EquipmentDetails } from "../EquipmentDetails";
import { SERVICE_WORDS } from "@/lib/domain/services";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense, type CSSProperties } from "react";
import { BookingSummary } from "@/components/BookingSummary";
import { StatusBadge } from "@/components/StatusBadge";
import { getDb } from "@/db/client";
import { studios as studiosTable } from "@/db/schema";
import { appointmentLook } from "@/lib/domain/appointment-look";
import { LABEL_MEANING, LABEL_TEXT } from "@/lib/domain/labels";
import { formatCents } from "@/lib/domain/pricing";
import { durationLabel, isIsoDate } from "@/lib/domain/time";
import { centsToInput, CHARGE_FIELD, MONEY_FIELD } from "@/lib/parse";
import { PAYMENT_METHODS } from "@/lib/payment-methods";
import { hoursInWords } from "@/lib/words";
import { getAppointment, moveOptions } from "@/server/appointments";
import { editOptions } from "@/server/edit-booking";
import { CHARGE_NOTE_MAX, OVERTIME_MAX_MINUTES, overtimeBlocks, overtimeCents } from "@/server/charges";
import { BY_CUSTOMER, BY_SYSTEM } from "@/server/history";
import { resolvePayments } from "@/server/payments";
import { requireStaff } from "@/server/session";
import { loadSettings } from "@/server/settings";
import { moneyKindOf, payLinkPossible } from "@/server/test-mode";
import { formatInstant, formatRange, localDateOf } from "@/server/tz";
import { ownerRefundAction } from "../../actions";
import { AdminFrame, AdminLoading } from "../../frame";
import { ChangeBooking } from "../ChangeBooking";
import { InternalNotes } from "../InternalNotes";
import { SignedAgreements } from "../SignedAgreements";
import { signedInPerson } from "@/server/in-person";
import { signedRecordOf } from "@/server/signed-record";
import { MoveToNewTime } from "../MoveToNewTime";
import {
  addChargeAction,
  cancelPayLinkAction,
  checkPayLinkAction,
  closePayLinkByHandAction,
  handRefundAction,
  recordPaymentAction,
  sendPayLinkAction,
  setLabelAction,
  voidChargeAction,
  voidPaymentAction,
} from "../actions";

export const metadata: Metadata = { title: "Appointment", robots: { index: false } };

export default function AppointmentPage(props: PageProps<"/admin/appointments/[ref]">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <AppointmentDetails params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

const WHO: Record<string, string> = { [BY_CUSTOMER]: "The customer", [BY_SYSTEM]: "The site" };

/** Square's Dashboard, where a payment is found by the receipt number on its receipt (Square's help: "View and search transactions"). */
const SQUARE_TRANSACTIONS = "https://squareup.com/dashboard/sales/transactions";

/**
 * One appointment, for every level of the admin. `getAppointment` decides
 * what this viewer sees: an attendant gets "not found" for a day that is not
 * theirs, and nobody below an owner sees prices unless the owners allow it.
 */
async function AppointmentDetails({
  params,
  searchParams,
}: Pick<PageProps<"/admin/appointments/[ref]">, "params" | "searchParams">) {
  await connection();
  const { ref } = await params;
  const viewer = await requireStaff(`/admin/appointments/${encodeURIComponent(ref)}`);
  const db = await getDb();
  const now = new Date();
  const [appointment, settings] = await Promise.all([getAppointment(db, viewer, ref, now), loadSettings(db)]);
  if (!appointment) notFound();
  const query = await searchParams;
  // "Move to a new time" works in two steps: choose the date, then one of the times that are free on it.
  const moveDate = appointment.may.move && !appointment.moveBlocked && typeof query.move === "string" && isIsoDate(query.move) ? query.move : null;
  // An owner's form with every start of the day (question 79): `&anyTime=1` beside the date.
  const anyTime = viewer.role === "owner" && query.anyTime === "1";
  const moveTimes = moveDate ? await moveOptions(db, viewer, ref, moveDate, now, { anyTime }) : null;
  // An owner changes its studios, length, guests and add-ons (question 75); a booking that cannot be changed says why.
  const changing = await editOptions(db, viewer, ref, now);
  // "View Signed Agreements" (item 9): a pop-up over the page, `?agreements=1`.
  const page = `/admin/appointments/${encodeURIComponent(appointment.ref)}`;
  const signed = query.agreements === "1" ? await signedRecordOf(db, appointment.ref, appointment.studios, now) : null;
  const inPerson = signed ? await signedInPerson(db, appointment.ref) : [];

  // Its studio's or bundle's colour, as on the calendar (the owner's admin brief of 2026-11-22, item 2). Studio names are unique.
  const allStudios = await db.select({ id: studiosTable.id, slug: studiosTable.slug, name: studiosTable.name, color: studiosTable.color }).from(studiosTable);
  const look = appointmentLook(
    allStudios.filter((studio) => appointment.studios.includes(studio.name)),
    appointment.photography?.service ?? false,
  );
  const when = formatRange(new Date(appointment.startAt), new Date(appointment.endAt));
  const day = localDateOf(new Date(appointment.startAt));
  // A payment link needs a card processor. In test mode the pretend one stands in, and says so to the client.
  const cardProcessor = resolvePayments().client.mode;
  const processorName = resolvePayments().provider?.name ?? null;
  // A link the processor set up now did not make (one of test mode, left after the real keys went in), or any link
  // while none is set up: the site can neither ask about it nor withdraw it, and its page offers nothing to pay.
  const foreignLink = appointment.payLink !== null && appointment.payLink.provider !== processorName;
  // How the booking ended, if it has: an amount its card still holds is given back, not taken.
  const ended = appointment.payments?.ended ?? null;
  // A booking of the other kind of money than this site's card processor moves: one a server in the other mode made.
  const otherMoney = processorName !== null && moneyKindOf(processorName) !== appointment.moneyKind ? appointment.moneyKind : null;
  // A payment link can be made: a card processor is set up, and it moves the booking's own kind of money (sendPayLink).
  const linkPossible = cardProcessor !== "disabled" && payLinkPossible(processorName, appointment.moneyKind);
  // What was paid toward its price: received, less what was given back of a payment beyond it (follow-up 5).
  const paidTowardPrice = appointment.payments ? appointment.payments.receivedCents - appointment.payments.creditReturnedCents : 0;

  return (
    <AdminFrame
      active={viewer.role === "owner" ? "/admin/bookings" : "/staff"}
      title={appointment.customerName}
      query={query}
      viewer={viewer}
      settings={settings}
    >
      {otherMoney && (
        <div className="admin-card">
          <h3>{otherMoney === "test" ? "Test booking" : "Real booking"}</h3>
          <p style={{ margin: 0 }}>
            {otherMoney === "test"
              ? "This is a test booking, so no real money was charged. It will be removed along with the rest of the test data. See the Overview for details."
              : "The site is in test mode, but this booking is real. Test mode shouldn't use a database with real bookings. See the Overview for details."}
          </p>
        </div>
      )}
      {appointment.endRequest && (
        <div className="admin-card" id="waiting-request">
          <h3>{appointment.endRequest.kind === "cancel" ? "Pending cancellation" : "Pending reschedule"}</h3>
          <p style={{ margin: 0 }}>
            On {formatInstant(new Date(appointment.endRequest.at))} the client asked to{" "}
            {appointment.endRequest.kind === "cancel" ? "cancel this booking" : "reschedule this booking"}, but the site couldn&rsquo;t yet
            tell whether its payment link was paid. The booking keeps its time until that&rsquo;s known. Then it&rsquo;s{" "}
            {appointment.endRequest.kind === "cancel" ? "canceled" : "released for a reschedule code"} under the terms in place when the
            client asked, and the client is emailed. The site checks automatically. To finish now, click &ldquo;Check whether it was
            paid&rdquo; under <a href="#payment-link">Payment link</a>, or look up the link in Square and close it there if it wasn&rsquo;t
            paid.
          </p>
        </div>
      )}
      <div className="admin-card appt-look" style={{ "--studio": look.color } as CSSProperties}>
        <h3>
          {when.day} <StatusBadge label={appointment.label} />
        </h3>
        <dl className="detail-list">
          <dt>Time</dt>
          <dd>
            {when.time} ({durationLabel(appointment.durationMinutes)})
          </dd>
          <dt>Studio</dt>
          <dd>
            <span className="cal-swatch" aria-hidden="true" /> {appointment.studios.join(" + ")}
            {look.bundle && ` (${look.name})`}
          </dd>
          {appointment.photography && (
            <>
              <dt>{SERVICE_WORDS[appointment.photography.service].name}</dt>
              <dd>
                A session with the {SERVICE_WORDS[appointment.photography.service].person}, who is held for this time as well
                {appointment.photography.includes ? `. ${appointment.photography.includes}` : ""}.
              </dd>
            </>
          )}
          <dt>Client</dt>
          <dd>
            {appointment.may.openCustomer && appointment.customerEmail ? (
              <Link href={`/admin/customers/${encodeURIComponent(appointment.customerEmail)}`}>{appointment.customerName}</Link>
            ) : (
              appointment.customerName
            )}
            {appointment.customerPhone && (
              <>
                {" · "}
                <a href={`tel:${appointment.customerPhone}`}>{appointment.customerPhone}</a>
              </>
            )}
            {appointment.customerEmail && (
              <>
                {" · "}
                <a href={`mailto:${appointment.customerEmail}`}>{appointment.customerEmail}</a>
              </>
            )}
          </dd>
          {appointment.addons.length > 0 && (
            <>
              <dt>Add-ons</dt>
              <dd>
                {appointment.addons
                  .map((addon) => `${addon.name}${addon.quantity > 1 ? ` × ${addon.quantity}` : ""}`)
                  .join(", ")}
              </dd>
            </>
          )}
          <EquipmentDetails equipment={appointment.equipment} />
          {appointment.notes && (
            <>
              {/* What the client typed at checkout: theirs, apart from the team's internal notes below (item 8). */}
              <dt>The client&rsquo;s notes</dt>
              <dd style={{ whiteSpace: "pre-line" }}>{appointment.notes}</dd>
            </>
          )}
          <dt>Reference</dt>
          <dd>{appointment.ref}</dd>
        </dl>
        {/* What the client signed and answered, in a pop-up rather than on the page (item 9). */}
        <p className="view-signed">
          <Link href={`${page}?agreements=1`} scroll={false} className="btn btn-outline btn-small">
            View Signed Agreements
          </Link>
        </p>
        {/* The terms it was made under, which a cancellation and a move follow (question 10). */}
        <details className="booking-terms" style={{ marginBottom: ".75rem" }}>
          <summary style={{ cursor: "pointer" }}>
            Booking terms{appointment.terms.changedSince ? " (settings have changed since it was booked)" : ""}
          </summary>
          <ul style={{ fontSize: ".85rem", margin: ".5rem 0 0" }}>
            <li>
              Full refund if canceled at least {hoursInWords(appointment.terms.refundWindowHours)} before the start
              {appointment.terms.refundFeePercent > 0 ? `, minus a ${appointment.terms.refundFeePercent}% processing fee` : ""}.
            </li>
            <li>
              {appointment.terms.maxReschedules > 0
                ? `The client can reschedule online up to ${hoursInWords(appointment.terms.rescheduleCutoffHours)} before the start, ${
                    appointment.terms.maxReschedules === 1 ? "once" : `${appointment.terms.maxReschedules} times`
                  }, for free. After that, only staff can reschedule${
                    appointment.terms.rescheduleFeeCents > 0 ? `, for a ${formatCents(appointment.terms.rescheduleFeeCents)} fee each time` : ", at no charge"
                  }.`
                : "No online rescheduling: it was turned off when this was booked."}
            </li>
            <li>Reschedule codes and credit from this booking expire after {appointment.terms.creditValidDays} days.</li>
            <li>
              {appointment.terms.lateCancelKeepsCode
                ? "Any code or credit used to book it is returned on any cancellation."
                : "Any code or credit used to book it is returned only if the client cancels within the refund window, or the studio cancels. For credit, the client is asked to contact the studio, and you decide."}
            </li>
            {appointment.terms.cancelCodeEnabled && appointment.terms.cancelCodeUntilHours < appointment.terms.refundWindowHours && (
              <li>
                Canceled after that, but at least {hoursInWords(appointment.terms.cancelCodeUntilHours)} before the start: the payment becomes credit. Later:
                nothing back, unless an owner refunds it.
              </li>
            )}
            {appointment.terms.weekdayCodeOnWeekdays && <li>A weekday booking&rsquo;s reschedule code works on weekdays only (Monday to Friday, not holidays).</li>}
          </ul>
          {appointment.terms.changedSince && (
            <p style={{ fontSize: ".8rem", margin: ".5rem 0 0" }}>
              Each booking keeps the terms it was made under. Current settings apply to new bookings.
            </p>
          )}
        </details>
        <p style={{ marginBottom: 0 }}>
          <Link href={`/admin/calendar?view=day&date=${day}`}>This day in the calendar</Link>
          {" · "}
          <Link href={`/staff?date=${day}`}>Day sheet</Link>
          {appointment.may.refund && (
            <>
              {" · "}
              <Link href="/admin/bookings">Cancel or refund in Bookings</Link>
            </>
          )}
        </p>
      </div>

      <div className="admin-card">
        <InternalNotes bookingRef={appointment.ref} notes={appointment.internalNotes} />
      </div>

      {appointment.may.setLabels && (
        <div className="admin-card">
          <h3>Status</h3>
          <form action={setLabelAction} className="label-buttons">
            <input type="hidden" name="ref" value={appointment.ref} />
            {appointment.labelChoices.map((choice) => (
              <button
                key={choice.key}
                type="submit"
                name="label"
                value={choice.key}
                className={`btn btn-small status-choice status-${choice.key}${choice.key === appointment.label ? " current" : ""}`}
                disabled={!choice.allowed}
                aria-pressed={choice.key === appointment.label}
              >
                {LABEL_TEXT[choice.key]}
              </button>
            ))}
          </form>
          <ul className="label-meanings">
            {appointment.labelChoices.map((choice) => (
              <li key={choice.key}>
                <strong>{LABEL_TEXT[choice.key]}:</strong> {LABEL_MEANING[choice.key]}
                {!choice.allowed && choice.key !== appointment.label && <em> {choice.why}</em>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {appointment.may.move && (
        <div className="admin-card" id="move">
          <h3>Reschedule</h3>
          <MoveToNewTime
            appointment={appointment}
            moveDate={moveDate}
            moveTimes={moveTimes}
            dateForm={{ action: `/admin/appointments/${appointment.ref}#move`, keep: {} }}
            back={null}
            today={localDateOf(now)}
            idPrefix="move"
            owner={viewer.role === "owner"}
            anyTime={anyTime}
          />
        </div>
      )}

      {changing && (
        <div className="admin-card" id="change">
          <h3>Edit booking</h3>
          {changing.editable ? <ChangeBooking bookingRef={appointment.ref} options={changing} /> : <p style={{ margin: 0 }}>{changing.why}</p>}
        </div>
      )}

      {appointment.money && (
        <div className="admin-card">
          <h3>Price</h3>
          <BookingSummary booking={appointment.money} />
        </div>
      )}

      {appointment.charges && (appointment.charges.canAdd || appointment.charges.lines.length > 0) && (
        <div className="admin-card" id="charges">
          <h3>Extra charges</h3>
          {appointment.charges.lines.length > 0 && (
            <ul className="charge-list">
              {appointment.charges.lines.map((charge) => (
                <li key={charge.id}>
                  <span style={charge.voided ? { textDecoration: "line-through" } : undefined}>
                    {charge.label}: {formatCents(charge.amountCents)}
                  </span>
                  <span style={{ fontSize: ".8rem" }}>
                    {" "}
                    · {formatInstant(new Date(charge.at))}, by {charge.createdBy}
                    {charge.kind === "overtime" && charge.minutes && charge.hourlyCents
                      ? ` · ${overtimeBlocks(charge.minutes)} × 15 min, at ${formatCents(charge.hourlyCents)}/hour`
                      : ""}
                  </span>
                  {charge.note && <div style={{ fontSize: ".8rem" }}>{charge.note}</div>}
                  {charge.voided && <div style={{ fontSize: ".8rem" }}>Removed by {charge.voidedBy}. Not charged.</div>}
                  {appointment.may.changePayments && !charge.voided && (
                    <details>
                      <summary style={{ fontSize: ".8rem", cursor: "pointer" }}>{charge.kind === "reschedule" ? "Waive this fee" : "Remove this charge"}</summary>
                      <form action={voidChargeAction}>
                        <input type="hidden" name="ref" value={appointment.ref} />
                        <input type="hidden" name="chargeId" value={charge.id} />
                        <label className="form-label" htmlFor={`void-charge-${charge.id}`}>
                          Reason
                        </label>
                        <input id={`void-charge-${charge.id}`} name="reason" className="form-control" maxLength={CHARGE_NOTE_MAX} />
                        <button type="submit" className="btn btn-outline btn-small">
                          Remove charge
                        </button>
                      </form>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          )}

          {appointment.charges.canAdd && appointment.charges.overtime && (
            <form action={addChargeAction} className="payment-form">
              <input type="hidden" name="ref" value={appointment.ref} />
              <input type="hidden" name="kind" value="overtime" />
              <h4>Overtime</h4>
              {appointment.charges.hourlyCents !== null ? (
                <>
                  <div className="admin-form-row">
                    <div className="form-group">
                      <label className="form-label" htmlFor="overtime-minutes">
                        Minutes over
                      </label>
                      <input
                        id="overtime-minutes"
                        name="minutes"
                        className="form-control"
                        type="number"
                        min={1}
                        max={OVERTIME_MAX_MINUTES}
                        step={1}
                        required
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" htmlFor="overtime-note">
                        Note (optional)
                      </label>
                      <input id="overtime-note" name="note" className="form-control" maxLength={CHARGE_NOTE_MAX} />
                    </div>
                    <button type="submit" className="btn btn-dark btn-small">
                      Add overtime
                    </button>
                  </div>
                  <p style={{ fontSize: ".78rem", margin: ".5rem 0 0" }}>
                    Charged per 15 minutes (or part of it): {formatCents(overtimeCents(appointment.charges.hourlyCents, 1))} each, based on
                    the hourly rate of {formatCents(appointment.charges.hourlyCents)}
                    {appointment.studios.length > 1 ? " (the studios' 1-hour prices for this day, combined)" : " (the studio's 1-hour price for this day)"}.
                    For example, 20 minutes = {formatCents(overtimeCents(appointment.charges.hourlyCents, 20))}.
                  </p>
                </>
              ) : (
                <p className="field-error" style={{ marginBottom: 0 }}>
                  {appointment.charges.missingRate.join(" and ") || "This booking's studio"}{" "}
                  {appointment.charges.missingRate.length > 1 ? "have" : "has"} no 1-hour price for this day under Prices, so overtime
                  can&rsquo;t be calculated. Add the price, or enter the amount below as a cleaning or damage charge.
                </p>
              )}
            </form>
          )}

          {appointment.charges.canAdd && (
            <details className="payment-form">
              <summary style={{ cursor: "pointer" }}>Cleaning or damage</summary>
              <form action={addChargeAction}>
                <input type="hidden" name="ref" value={appointment.ref} />
                <div className="admin-form-row">
                  <div className="form-group">
                    <label className="form-label" htmlFor="charge-kind">
                      Type
                    </label>
                    <select id="charge-kind" name="kind" className="form-control" defaultValue="cleaning" required>
                      <option value="cleaning">Cleaning</option>
                      <option value="damage">Damage</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="charge-amount">
                      Amount ($)
                    </label>
                    <input id="charge-amount" name="amount" className="form-control" required {...CHARGE_FIELD} />
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="charge-note">
                      Description
                    </label>
                    <input id="charge-note" name="note" className="form-control" maxLength={CHARGE_NOTE_MAX} required />
                  </div>
                  <button type="submit" className="btn btn-dark btn-small">
                    Add charge
                  </button>
                </div>
                <p style={{ fontSize: ".78rem", margin: ".5rem 0 0" }}>
                  The client sees this charge and its description on their receipt.
                </p>
              </form>
            </details>
          )}

          <p style={{ fontSize: ".78rem", margin: ".75rem 0 0" }}>
            Charges are added to the balance due. Collect them below, in the studio (Mark as paid) or with a payment link.
          </p>
        </div>
      )}

      {/* For whoever cannot see the booking's payments: the fact, without its amount (the owners' decision of 2026-11-27). */}
      {appointment.refundOwed && !appointment.payments && (
        <p className="refund-owed" role="status">
          <strong>A refund is owed to the client.</strong> They paid more than the booking now costs. The owners have been notified and
          will issue the refund.
        </p>
      )}

      {/* Also for an open link of a booking that ended with nothing paid: an owner may have to close it by hand. */}
      {appointment.payments && (appointment.payments.payments.length > 0 || appointment.payments.dueCents > 0 || appointment.payLink) && (
        <div className="admin-card" id="payment">
          <h3>Payment</h3>
          {/* What was paid, what is owed and what was paid beyond the price (question 14 of 2026-11-17, follow-up 5). */}
          {!ended && (
            <dl className="reward-facts payment-facts">
              <div>
                <dt>Paid</dt>
                <dd>
                  {formatCents(appointment.payments.paidCents)}
                  {appointment.payments.receivedCents > appointment.payments.paidCents && (
                    <small> after {formatCents(appointment.payments.receivedCents - appointment.payments.paidCents)} refunded</small>
                  )}
                </dd>
              </div>
              <div>
                <dt>Outstanding balance</dt>
                <dd>{appointment.payments.dueCents > 0 ? formatCents(appointment.payments.dueCents) : "None"}</dd>
              </div>
              <div>
                <dt>Remaining credit</dt>
                <dd>{appointment.payments.creditLeftCents > 0 ? formatCents(appointment.payments.creditLeftCents) : "None"}</dd>
              </div>
            </dl>
          )}
          <p>
            {appointment.payments.creditLeftCents > 0 && !ended ? (
              <>
                <strong>The client overpaid by {formatCents(appointment.payments.creditLeftCents)}.</strong> The price went
                down after payment (rescheduled to a cheaper day, or a charge was removed). Refund it to the card below, or
                in the studio and record it against the payment.
              </>
            ) : appointment.payments.dueCents > 0 ? (
              <>
                <strong>Balance due: {formatCents(appointment.payments.dueCents)}.</strong>{" "}
                {appointment.payments.chargesCents > 0 &&
                paidTowardPrice >= appointment.payments.totalCents - appointment.payments.chargesCents
                  ? `For extra charges. Collect it in the studio${linkPossible ? " or with a payment link" : ""}.`
                  : appointment.payments.madeInAdmin
                    ? "Booked by staff, so nothing was charged online."
                    : appointment.payments.cardLapsed
                      ? `The card hold expired before it was charged. Collect the balance in the studio${linkPossible ? " or with a payment link" : ""}.`
                      : paidTowardPrice > 0
                        ? `The price went up after payment, when it was rescheduled to a more expensive day. Collect the difference in the studio${linkPossible ? " or with a payment link" : ""}.`
                        : `A code or membership hours covered the original price. It went up when rescheduled to a more expensive day. Collect the difference in the studio${linkPossible ? " or with a payment link" : ""}.`}
              </>
            ) : appointment.payments.held && appointment.payments.ended ? (
              <>
                <strong>
                  {formatCents(appointment.payments.held.cents)} is on hold on the client&rsquo;s card (not charged).
                </strong>{" "}
                The booking was {appointment.payments.ended === "released" ? "rescheduled" : "canceled"} first, so the hold will be released by{" "}
                {formatInstant(new Date(appointment.payments.held.until))} at the latest. Nothing is due.
              </>
            ) : appointment.payments.held && appointment.payments.held.provider !== processorName ? (
              <>
                <strong>{formatCents(appointment.payments.held.cents)} is on hold on the client&rsquo;s card (not charged yet).</strong>{" "}
                It was placed through a different card processor than the current one, so the site can&rsquo;t charge it. The hold
                expires on {formatInstant(new Date(appointment.payments.held.until))}, and then the full price is due.
              </>
            ) : appointment.payments.held ? (
              <>
                <strong>{formatCents(appointment.payments.held.cents)} is on hold on the client&rsquo;s card (not charged yet).</strong>{" "}
                The charge didn&rsquo;t go through, and the site is retrying automatically. If it isn&rsquo;t charged by{" "}
                {formatInstant(new Date(appointment.payments.held.until))}, the hold expires, the full price is due, and you&rsquo;ll be
                emailed.
              </>
            ) : appointment.payments.ended && appointment.payments.receivedCents < appointment.payments.totalCents ? (
              <>
                <strong>Nothing is due:</strong> the booking was{" "}
                {appointment.payments.ended === "released" ? "rescheduled" : "canceled"}.
              </>
            ) : appointment.payments.totalCents > 0 ? (
              <strong>Paid in full.</strong>
            ) : (
              "Nothing was due for this booking."
            )}
          </p>

          {appointment.payments.payments.length > 0 && (
            <div className="data-table-wrap">
              <table className="data-table history-table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Payment</th>
                    <th>Recorded by</th>
                  </tr>
                </thead>
                <tbody>
                  {appointment.payments.payments.map((payment) => (
                    <tr key={payment.id}>
                      <td style={{ whiteSpace: "nowrap" }}>{formatInstant(new Date(payment.at))}</td>
                      <td>
                        <span style={payment.voided ? { textDecoration: "line-through" } : undefined}>
                          {formatCents(payment.amountCents)} · {payment.how}
                        </span>
                        {/* Square's own page of the payment, asked for when the link is followed (follow-up 5). */}
                        {!payment.held && (payment.processor === "square" || payment.processor === "square-sandbox") && (
                          <>
                            {" · "}
                            <a href={`/admin/appointments/${appointment.ref}/receipt/${payment.id}`} target="_blank" rel="noopener noreferrer">
                              Receipt in Square
                            </a>
                          </>
                        )}
                        {payment.voided && <div style={{ fontSize: ".8rem" }}>Removed. Not counted.</div>}
                        {payment.held && (
                          <div style={{ fontSize: ".8rem" }}>
                            {ended
                              ? "Not charged: the booking ended first, so the hold is released."
                              : "Pending: on hold on the card until it's charged."}
                          </div>
                        )}
                        {payment.refundedCents > 0 && (
                          <div style={{ fontSize: ".8rem" }}>{formatCents(payment.refundedCents)} given back.</div>
                        )}
                        {payment.note && <div style={{ fontSize: ".8rem" }}>{payment.note}</div>}
                        {appointment.may.changePayments && payment.byHand && !payment.voided && (
                          <div className="payment-fixes">
                            {payment.refundedCents === 0 && (
                              <details>
                                <summary>Remove this payment</summary>
                                <form action={voidPaymentAction}>
                                  <input type="hidden" name="ref" value={appointment.ref} />
                                  <input type="hidden" name="paymentId" value={payment.id} />
                                  <label className="form-label" htmlFor={`void-${payment.id}`}>
                                    Reason
                                  </label>
                                  <input id={`void-${payment.id}`} name="reason" className="form-control" maxLength={200} />
                                  <button type="submit" className="btn btn-outline btn-small">
                                    Remove payment
                                  </button>
                                </form>
                              </details>
                            )}
                            {payment.refundedCents < payment.amountCents && (
                              <details>
                                <summary>Record an in-studio refund</summary>
                                <form action={handRefundAction}>
                                  <input type="hidden" name="ref" value={appointment.ref} />
                                  <input type="hidden" name="paymentId" value={payment.id} />
                                  <label className="form-label" htmlFor={`refund-${payment.id}`}>
                                    Amount refunded ($)
                                  </label>
                                  <input id={`refund-${payment.id}`} name="amount" className="form-control" required {...MONEY_FIELD} />
                                  <label className="form-label" htmlFor={`refund-note-${payment.id}`}>
                                    Note
                                  </label>
                                  <input id={`refund-note-${payment.id}`} name="note" className="form-control" maxLength={180} />
                                  <button type="submit" className="btn btn-outline btn-small">
                                    Record refund
                                  </button>
                                </form>
                              </details>
                            )}
                          </div>
                        )}
                      </td>
                      <td>{payment.byHand ? payment.recordedBy : "The site"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {appointment.payments.payments.some((payment) => payment.processor === "square" && !payment.held) && (
            <p style={{ fontSize: ".78rem", margin: ".5rem 0 0" }}>
              To find a card payment or refund in Square, search for its receipt number under{" "}
              <a href={SQUARE_TRANSACTIONS} target="_blank" rel="noopener noreferrer">
                Transactions in Square&rsquo;s Dashboard
              </a>
              .
            </p>
          )}

          {appointment.payments.creditLeftCents > 0 && !ended && (
            <div className="payment-form" id="credit-left">
              <h4>Refund the remaining credit</h4>
              {appointment.may.refund && appointment.payments.cardRefundableCents > 0 ? (
                <form action={ownerRefundAction}>
                  <input type="hidden" name="ref" value={appointment.ref} />
                  <input type="hidden" name="back" value={`/admin/appointments/${appointment.ref}`} />
                  <div className="admin-form-row">
                    <div className="form-group">
                      <label className="form-label" htmlFor="credit-refund">
                        Refund to the card ($)
                      </label>
                      <input
                        id="credit-refund"
                        name="amount"
                        className="form-control"
                        defaultValue={centsToInput(Math.min(appointment.payments.creditLeftCents, appointment.payments.cardRefundableCents))}
                        required
                        {...MONEY_FIELD}
                      />
                    </div>
                    <div className="form-group" style={{ flex: "2 1 16rem" }}>
                      <label className="form-label" htmlFor="credit-reason">
                        Reason
                      </label>
                      <input
                        id="credit-reason"
                        name="reason"
                        className="form-control"
                        maxLength={180}
                        defaultValue="Price went down after payment"
                      />
                    </div>
                    <button type="submit" className="btn btn-dark btn-small">
                      Refund to the card
                    </button>
                  </div>
                  <p style={{ fontSize: ".78rem", margin: ".5rem 0 0" }}>
                    {appointment.payments.cardRefundableCents < appointment.payments.creditLeftCents
                      ? `Up to ${formatCents(appointment.payments.cardRefundableCents)} can go back to the card. Refund the rest in the studio and record it against the payment above.`
                      : "Refunded to the card through the card processor."}
                  </p>
                </form>
              ) : (
                <p style={{ marginBottom: 0 }}>
                  {appointment.payments.cardRefundableCents > 0
                    ? "Owners, and staff allowed to issue refunds, can refund it to the card here."
                    : appointment.payments.handPaidPlace === "at the studio"
                      ? "It was paid in the studio. Refund it there, then record the refund against the payment above."
                      : `It was paid ${appointment.payments.handPaidPlace}. Refund the Acuity part in Square or Acuity and the rest in the studio, then record each refund against its payment above.`}
                </p>
              )}
            </div>
          )}

          {appointment.payLink && (
            <div className="payment-form" id="payment-link">
              <h4>Payment link</h4>
              <p>
                A card payment link for {formatCents(appointment.payLink.amountCents)} was emailed to the client on{" "}
                {formatInstant(new Date(appointment.payLink.createdAt))} by {appointment.payLink.createdBy}.{" "}
                {foreignLink && processorName === null
                  ? "Card payments aren't set up right now (see the Overview), so the site can't check or cancel this link, and the client's payment page shows nothing to pay. A client who still has Square's page open could pay there. Once card payments are set up again, the site checks automatically. Or look it up in Square, and an owner can close it here."
                  : foreignLink
                    ? "It was created with a different card processor than the current one (test mode, or another Square account), so the site can't check it, and the client's payment page shows nothing to pay. Look it up there, then an owner can close it here and send a new one."
                    : appointment.payments.ended
                      ? "The booking has ended, but the link is still open. It's canceled as soon as the card processor confirms it wasn't paid. If it can't confirm, look up the link in Square, then an owner can close it here."
                      : "Not paid yet."}
              </p>
              {appointment.may.recordPayment && !foreignLink && (
                <>
                  <div className="link-actions">
                    <form action={checkPayLinkAction}>
                      <input type="hidden" name="ref" value={appointment.ref} />
                      <button type="submit" className="btn btn-dark btn-small">
                        Check whether it was paid
                      </button>
                    </form>
                    <form action={sendPayLinkAction}>
                      <input type="hidden" name="ref" value={appointment.ref} />
                      <button type="submit" className="btn btn-outline btn-small">
                        Resend link
                      </button>
                    </form>
                    <form action={cancelPayLinkAction}>
                      <input type="hidden" name="ref" value={appointment.ref} />
                      <button type="submit" className="btn btn-outline btn-small">
                        Cancel link
                      </button>
                    </form>
                  </div>
                  <p style={{ fontSize: ".78rem", margin: ".5rem 0 0" }}>
                    Payments show up here automatically within a few minutes. To record an in-studio payment instead,
                    cancel the link first so the client can&rsquo;t pay twice.
                  </p>
                </>
              )}
              {appointment.may.changePayments && (
                <details style={{ marginTop: ".75rem" }}>
                  <summary style={{ cursor: "pointer" }}>Card processor can&rsquo;t confirm the payment?</summary>
                  <form action={closePayLinkByHandAction}>
                    <input type="hidden" name="ref" value={appointment.ref} />
                    <p style={{ fontSize: ".8rem", margin: ".5rem 0" }}>
                      Only for a link the processor no longer recognizes (created with other keys or another location).
                      Check Square first. If it wasn&rsquo;t paid, delete it there, then close it here. The site stops
                      checking it, and you can record a payment manually.
                    </p>
                    <button type="submit" className="btn btn-outline btn-small">
                      Close manually
                    </button>
                  </form>
                </details>
              )}
            </div>
          )}

          {appointment.may.recordPayment && !appointment.payLink && (
            <form action={recordPaymentAction} className="payment-form">
              <input type="hidden" name="ref" value={appointment.ref} />
              <h4>Mark as paid</h4>
              <div className="admin-form-row">
                <div className="form-group">
                  <label className="form-label" htmlFor="payment-amount">
                    Amount paid ($)
                  </label>
                  <input
                    id="payment-amount"
                    name="amount"
                    className="form-control"
                    defaultValue={centsToInput(appointment.payments.dueCents)}
                    required
                    {...MONEY_FIELD}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="payment-method">
                    Payment method
                  </label>
                  <select id="payment-method" name="method" className="form-control" required defaultValue="cash">
                    {Object.entries(PAYMENT_METHODS).map(([key, text]) => (
                      <option key={key} value={key}>
                        {text}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="payment-note">
                    Note (optional)
                  </label>
                  <input id="payment-note" name="note" className="form-control" maxLength={200} />
                </div>
                <button type="submit" className="btn btn-dark btn-small">
                  Record payment
                </button>
              </div>
              <p style={{ fontSize: ".78rem", margin: ".5rem 0 0" }}>
                Records a payment taken in the studio. Nothing is charged, and the client is emailed a receipt. Partial
                payments are fine.
              </p>
            </form>
          )}

          {appointment.may.recordPayment && !appointment.payLink && linkPossible && (
            <form action={sendPayLinkAction} className="payment-form">
              <input type="hidden" name="ref" value={appointment.ref} />
              <h4>Or send a payment link</h4>
              <button type="submit" className="btn btn-outline btn-small">
                Email a payment link for {formatCents(appointment.payments.dueCents)}
              </button>
              <p style={{ fontSize: ".78rem", margin: ".5rem 0 0" }}>
                The client is emailed a link to pay by card
                {cardProcessor === "mock" ? " (test mode: no card is charged)" : " through Square"}. The payment shows up here
                automatically.
              </p>
            </form>
          )}
        </div>
      )}

      {appointment.petFee && (
        <div className="admin-card" id="pet-fee">
          <h3>Pet fee</h3>
          {appointment.petFee.creditCode ? (
            <p style={{ marginBottom: 0 }}>
              {appointment.petFee.returnedCents < appointment.petFee.cents
                ? `${formatCents(appointment.petFee.returnedCents)} of the ${formatCents(appointment.petFee.cents)} pet fee was returned as studio credit, code `
                : `The ${formatCents(appointment.petFee.cents)} pet fee was returned as studio credit, code `}
              <strong>{appointment.petFee.creditCode}</strong>.
            </p>
          ) : (
            <>
              <p>
                Pet fee: {formatCents(appointment.petFee.cents)}. It isn&rsquo;t refundable to a card. If the pet didn&rsquo;t
                come, an owner can return it as studio credit under Codes.
              </p>
              {appointment.petFee.canReturn ? (
                <Link className="btn btn-outline btn-small" href={`/admin/codes?booking=${appointment.ref}#pet-fee-credit`}>
                  Go to Codes
                </Link>
              ) : (
                <p className="field-error" style={{ marginBottom: 0 }}>
                  {appointment.petFee.why}
                </p>
              )}
            </>
          )}
        </div>
      )}

      <div className="admin-card">
        <h3>History</h3>
        {appointment.history.length === 0 ? (
          <p style={{ marginBottom: 0 }}>No changes yet.</p>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table history-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Change</th>
                  <th>By</th>
                </tr>
              </thead>
              <tbody>
                {appointment.history.map((event, index) => (
                  <tr key={index}>
                    <td style={{ whiteSpace: "nowrap" }}>{formatInstant(new Date(event.at))}</td>
                    <td>
                      {/* A line with the same label on both sides records something else that happened: its note says what. */}
                      {event.from === "new" ? "Booked" : event.from === event.to ? event.note : `${LABEL_TEXT[event.from]} → ${LABEL_TEXT[event.to]}`}
                      {event.note && event.from !== event.to && <div style={{ fontSize: ".8rem" }}>{event.note}</div>}
                    </td>
                    <td>{WHO[event.actor] ?? event.actor}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {signed && (
        <SignedAgreements record={signed} inPerson={inPerson} closeHref={page} pdfHref={`${page}/agreements/pdf`} inPersonPdfHref={(id) => `${page}/in-person/${id}/pdf`} acceptedHref={(id) => `${page}/accepted/${id}`} />
      )}
    </AdminFrame>
  );
}
