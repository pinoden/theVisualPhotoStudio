import { formatCents } from "@/lib/domain/pricing";
import { centsToInput, MONEY_FIELD } from "@/lib/parse";
import { PAYMENT_METHODS } from "@/lib/payment-methods";
import type { Appointment } from "@/server/appointments";
import { resolvePayments } from "@/server/payments";
import { payLinkPossible } from "@/server/test-mode";
import { formatInstant } from "@/server/tz";
import { ownerRefundAction } from "../actions";
import { cancelPayLinkAction, checkPayLinkAction, closePayLinkByHandAction, handRefundAction, recordPaymentAction, sendPayLinkAction, voidPaymentAction } from "./actions";

/** Square's Dashboard, where a payment is found by the receipt number on its receipt (Square's help: "View and search transactions"). */
const SQUARE_TRANSACTIONS = "https://squareup.com/dashboard/sales/transactions";

/** What each part of the card is told: the appointment, its money, and how the card processor set up now stands to it. */
interface Parts {
  appointment: Appointment;
  payments: NonNullable<Appointment["payments"]>;
  /** How the booking ended, if it has: an amount its card still holds is given back, not taken. */
  ended: NonNullable<Appointment["payments"]>["ended"];
  /** The card processor set up now, if one is, and what the booking screen is told of it ("mock" in test mode). */
  processorName: string | null;
  cardProcessor: ReturnType<typeof resolvePayments>["client"]["mode"];
  /**
   * The open link was not made by the processor set up now (one of test mode, left after the real keys went in), or
   * none is set up: the site can neither ask about it nor withdraw it, and its page offers nothing to pay.
   */
  foreignLink: boolean;
  /** A payment link can be made: a card processor is set up, and it moves the booking's own kind of money (`sendPayLink`). */
  linkPossible: boolean;
  /** What was paid toward its price: received, less what was given back of a payment beyond it (follow-up 5). */
  paidTowardPrice: number;
}

/**
 * An appointment's money, for a viewer who may see it: what was paid and what is owed, each payment, the refund of what
 * was paid beyond the price, the payment link, and the forms that record a payment taken in the studio or email a link.
 */
export function PaymentCard({ appointment, payments }: Pick<Parts, "appointment" | "payments">) {
  const cardProcessor = resolvePayments().client.mode;
  const processorName = resolvePayments().provider?.name ?? null;
  const parts: Parts = {
    appointment,
    payments,
    ended: payments.ended ?? null,
    processorName,
    cardProcessor,
    foreignLink: appointment.payLink !== null && appointment.payLink.provider !== processorName,
    linkPossible: cardProcessor !== "disabled" && payLinkPossible(processorName, appointment.moneyKind),
    paidTowardPrice: payments.receivedCents - payments.creditReturnedCents,
  };
  return (
    <div className="admin-card" id="payment">
      <h3>Payment</h3>
      <PaymentState {...parts} />
      <PaymentsTable {...parts} />
      <CreditRefund {...parts} />
      <PayLinkPanel {...parts} />
      <TakePayment {...parts} />
    </div>
  );
}

/** What was paid, what is owed and what was paid beyond the price, in figures and then in a sentence that says why. */
function PaymentState({ payments, ended, processorName, linkPossible, paidTowardPrice }: Parts) {
  return (
    <>
      {/* What was paid, what is owed and what was paid beyond the price (question 14 of 2026-11-17, follow-up 5). */}
      {!ended && (
        <dl className="reward-facts payment-facts">
          <div>
            <dt>Paid</dt>
            <dd>
              {formatCents(payments.paidCents)}
              {payments.receivedCents > payments.paidCents && (
                <small> after {formatCents(payments.receivedCents - payments.paidCents)} refunded</small>
              )}
            </dd>
          </div>
          <div>
            <dt>Outstanding balance</dt>
            <dd>{payments.dueCents > 0 ? formatCents(payments.dueCents) : "None"}</dd>
          </div>
          <div>
            <dt>Remaining credit</dt>
            <dd>{payments.creditLeftCents > 0 ? formatCents(payments.creditLeftCents) : "None"}</dd>
          </div>
        </dl>
      )}
      <p>
        {payments.creditLeftCents > 0 && !ended ? (
          <>
            <strong>The client overpaid by {formatCents(payments.creditLeftCents)}.</strong> The price went
            down after payment (moved to a cheaper day, changed to cost less, or a charge was removed). Refund it to the card below, or
            in the studio and record it against the payment.
          </>
        ) : payments.dueCents > 0 ? (
          <>
            <strong>Balance due: {formatCents(payments.dueCents)}.</strong>{" "}
            {payments.chargesCents > 0 &&
            paidTowardPrice >= payments.totalCents - payments.chargesCents
              ? `For extra charges. Collect it in the studio${linkPossible ? " or with a payment link" : ""}.`
              : payments.madeInAdmin
                ? "Booked by staff, so nothing was charged online."
                : payments.cardLapsed
                  ? `The card hold expired before it was charged. Collect the balance in the studio${linkPossible ? " or with a payment link" : ""}.`
                  : paidTowardPrice > 0
                    ? `The price went up after payment (moved to a more expensive day, or changed to cost more, such as equipment added). Collect the difference in the studio${linkPossible ? " or with a payment link" : ""}.`
                    : `A code or membership hours covered the original price. It went up after (moved to a more expensive day, or changed to cost more). Collect the difference in the studio${linkPossible ? " or with a payment link" : ""}.`}
          </>
        ) : payments.held && payments.ended ? (
          <>
            <strong>
              {formatCents(payments.held.cents)} is on hold on the client&rsquo;s card (not charged).
            </strong>{" "}
            The booking was {payments.ended === "released" ? "rescheduled" : "canceled"} first, so the hold will be released by{" "}
            {formatInstant(new Date(payments.held.until))} at the latest. Nothing is due.
          </>
        ) : payments.held && payments.held.provider !== processorName ? (
          <>
            <strong>{formatCents(payments.held.cents)} is on hold on the client&rsquo;s card (not charged yet).</strong>{" "}
            It was placed through a different card processor than the current one, so the site can&rsquo;t charge it. The hold
            expires on {formatInstant(new Date(payments.held.until))}, and then the full price is due.
          </>
        ) : payments.held ? (
          <>
            <strong>{formatCents(payments.held.cents)} is on hold on the client&rsquo;s card (not charged yet).</strong>{" "}
            The charge didn&rsquo;t go through, and the site is retrying automatically. If it isn&rsquo;t charged by{" "}
            {formatInstant(new Date(payments.held.until))}, the hold expires, the full price is due, and you&rsquo;ll be
            emailed.
          </>
        ) : payments.ended && payments.receivedCents < payments.totalCents ? (
          <>
            <strong>Nothing is due:</strong> the booking was{" "}
            {payments.ended === "released" ? "rescheduled" : "canceled"}.
          </>
        ) : payments.totalCents > 0 ? (
          <strong>Paid in full.</strong>
        ) : (
          "Nothing was due for this booking."
        )}
      </p>
    </>
  );
}

/** Each payment, with what was given back of it, and for one recorded by hand the forms that remove it or record a refund. */
function PaymentsTable({ appointment, payments, ended }: Parts) {
  return (
    <>
      {payments.payments.length > 0 && (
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
              {payments.payments.map((payment) => (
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
      {payments.payments.some((payment) => payment.processor === "square" && !payment.held) && (
        <p style={{ fontSize: ".78rem", margin: ".5rem 0 0" }}>
          To find a card payment or refund in Square, search for its receipt number under{" "}
          <a href={SQUARE_TRANSACTIONS} target="_blank" rel="noopener noreferrer">
            Transactions in Square&rsquo;s Dashboard
          </a>
          .
        </p>
      )}
    </>
  );
}

/** What was paid beyond the price: back to the card from here, or said where else it is to be given back. */
function CreditRefund({ appointment, payments, ended }: Parts) {
  return (
    <>
      {payments.creditLeftCents > 0 && !ended && (
        <div className="payment-form" id="credit-left">
          <h4>Refund the remaining credit</h4>
          {appointment.may.refund && payments.cardRefundableCents > 0 ? (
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
                    defaultValue={centsToInput(Math.min(payments.creditLeftCents, payments.cardRefundableCents))}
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
                {payments.cardRefundableCents < payments.creditLeftCents
                  ? `Up to ${formatCents(payments.cardRefundableCents)} can go back to the card. Refund the rest in the studio and record it against the payment above.`
                  : "Refunded to the card through the card processor."}
              </p>
            </form>
          ) : (
            <p style={{ marginBottom: 0 }}>
              {payments.cardRefundableCents > 0
                ? "Owners, and staff allowed to issue refunds, can refund it to the card here."
                : payments.handPaidPlace === "at the studio"
                  ? "It was paid in the studio. Refund it there, then record the refund against the payment above."
                  : `It was paid ${payments.handPaidPlace}. Refund the Acuity part in Square or Acuity and the rest in the studio, then record each refund against its payment above.`}
            </p>
          )}
        </div>
      )}
    </>
  );
}

/** The payment link that is open: what became of it, and what can be done with it. */
function PayLinkPanel({ appointment, payments, processorName, foreignLink }: Parts) {
  return (
    <>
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
                : payments.ended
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
    </>
  );
}

/** Taking what is owed: a payment taken in the studio is recorded, or a link to pay by card is emailed. */
function TakePayment({ appointment, payments, cardProcessor, linkPossible }: Parts) {
  return (
    <>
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
                defaultValue={centsToInput(payments.dueCents)}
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
            Email a payment link for {formatCents(payments.dueCents)}
          </button>
          <p style={{ fontSize: ".78rem", margin: ".5rem 0 0" }}>
            The client is emailed a link to pay by card
            {cardProcessor === "mock" ? " (test mode: no card is charged)" : " through Square"}. The payment shows up here
            automatically.
          </p>
        </form>
      )}
    </>
  );
}
