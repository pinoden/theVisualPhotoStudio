import Link from "next/link";
import { EquipmentDetails } from "../appointments/EquipmentDetails";
import { SERVICE_WORDS } from "@/lib/domain/services";
import type { CSSProperties } from "react";
import { StatusBadge } from "@/components/StatusBadge";
import { hoursText, type AppointmentLook } from "@/lib/domain/appointment-look";
import { LABEL_MEANING, LABEL_TEXT } from "@/lib/domain/labels";
import { EMAIL_TEMPLATES, templateOfKind } from "@/lib/email-templates";
import { formatCents } from "@/lib/domain/pricing";
import { longDateLabel } from "@/lib/domain/time";
import type { Appointment, moveOptions } from "@/server/appointments";
import type { BookingEmail } from "@/server/email-events";
import { BY_CUSTOMER, BY_SYSTEM } from "@/server/history";
import { formatInstant, formatRange, localDateOf } from "@/server/tz";
import { changeAddonAction, setLabelAction, startSigningAction } from "../appointments/actions";
import { MoveToNewTime } from "../appointments/MoveToNewTime";
import { CloseOnEscape } from "./CloseOnEscape";

/** "Jane Smith" as a first and a last name: the last name is what follows the first space. */
function nameParts(name: string): { first: string; last: string } {
  const [first, ...rest] = name.trim().split(/\s+/);
  return { first: first ?? "", last: rest.join(" ") };
}

/** What an email is, by the name it has under Admin → Emails ("Booking confirmed"); its kind as it is otherwise. */
function emailKindName(kind: string): string {
  const key = templateOfKind(kind);
  return key ? EMAIL_TEMPLATES[key].title : kind.replaceAll("_", " ").replace(/^./, (first) => first.toUpperCase());
}

/** "Sent Dec 3, 2:05 PM · Delivered · Opened Dec 3, 4:10 PM", or why it was not sent. */
function emailStatus(email: BookingEmail): string {
  if (email.failed) return `${email.sentAt ? `Sent ${formatInstant(email.sentAt)} · ` : ""}Failed: ${email.failed}`;
  if (email.waiting) return `Waiting to be sent (written ${formatInstant(email.createdAt)})`;
  const parts = [`Sent ${formatInstant(email.sentAt!)}`];
  if (email.deliveredAt) parts.push("Delivered");
  if (email.openedAt) parts.push(`Opened ${formatInstant(email.openedAt)}`);
  return parts.join(" · ");
}

const who = (actor: string) => (actor === BY_CUSTOMER ? "the client" : actor === BY_SYSTEM ? "the site" : actor);

/**
 * An appointment over the calendar, in place of a page of its own (the owner's admin brief of 2026-11-22, items 5, 7
 * and 8): everything about it, and at its top the three things done most often. It is part of the calendar's page
 * (`?open=<ref>`), so the calendar stays behind it, and closing it is a link back to the calendar as it was.
 * "Reschedule" moves it here (`&move=<date>`), with the appointment's page's own form; the appointment's page keeps
 * every other form, and "Edit" leads there.
 */
export function AppointmentDialog({
  appointment,
  look,
  closeHref,
  bookAnotherHref,
  rescheduleHref,
  move,
  today,
  selfHref,
  emails,
}: {
  appointment: Appointment;
  look: AppointmentLook;
  closeHref: string;
  /** Null when the viewer may not make bookings, or not see the client's details to fill them in. */
  bookAnotherHref: string | null;
  /** The pop-up with rescheduling open on the appointment's own day. */
  rescheduleHref: string;
  /** Rescheduling, when it is open: the date chosen and its free times, where its forms go, and how to close it. */
  move: {
    date: string | null;
    times: Awaited<ReturnType<typeof moveOptions>> | null;
    dateForm: { action: string; keep: Record<string, string> };
    back: string;
    closeHref: string;
    /** An owner, who may choose any time (question 79), and whether every start of the day is shown. */
    owner: boolean;
    anyTime: boolean;
  } | null;
  today: string;
  /** The calendar with this pop-up open: where a change of its status comes back to. */
  selfHref: string;
  /** The emails about it, for "Show All Emails Sent"; null when the viewer may not see the client's details. */
  emails: BookingEmail[] | null;
}) {
  const when = formatRange(new Date(appointment.startAt), new Date(appointment.endAt));
  const day = localDateOf(new Date(appointment.startAt));
  const { first, last } = nameParts(appointment.customerName);
  const made = appointment.history.find((event) => event.from === "new");
  const money = appointment.money;
  const payments = appointment.payments;
  const lines = payments?.payments.filter((payment) => !payment.voided && !payment.held) ?? [];
  const refunded = lines.reduce((sum, payment) => sum + payment.refundedCents, 0);
  const page = `/admin/appointments/${encodeURIComponent(appointment.ref)}`;

  return (
    <div className="appt-dialog-backdrop">
      <CloseOnEscape href={closeHref} />
      <dialog open className="appt-dialog appt-look" aria-labelledby="appt-dialog-title" style={{ "--studio": look.color } as CSSProperties}>
        <div className="appt-dialog-actions">
          {bookAnotherHref && (
            <Link href={bookAnotherHref} className="btn btn-dark btn-small">
              Book Another Appointment
            </Link>
          )}
          <Link href={appointment.may.changePayments ? `${page}#change` : page} className="btn btn-outline btn-small">
            Edit
          </Link>
          {appointment.may.move && !move && (
            <Link href={rescheduleHref} scroll={false} className="btn btn-outline btn-small">
              Reschedule
            </Link>
          )}
          <Link href={closeHref} scroll={false} className="appt-dialog-close" aria-label="Close">
            ×
          </Link>
        </div>

        <h2 id="appt-dialog-title" tabIndex={-1} autoFocus>
          {appointment.customerName} <StatusBadge label={appointment.label} />
        </h2>
        <p className="appt-dialog-what">
          <span className="cal-swatch" aria-hidden="true" /> {look.name} · {hoursText(appointment.durationMinutes)} · {when.day}, {when.time}
        </p>

        {/* The status, changed here with one press (the owners' Website Fixes of 2026-11-30, item 22: "directly from the
            initial pop-up window ... without having to open another window or enter editing mode"). */}
        {appointment.may.setLabels && (
          <form action={setLabelAction} className="label-buttons appt-dialog-labels" aria-label="Status">
            <input type="hidden" name="ref" value={appointment.ref} />
            <input type="hidden" name="back" value={selfHref} />
            {appointment.labelChoices.map((choice) => (
              <button
                key={choice.key}
                type="submit"
                name="label"
                value={choice.key}
                className={`btn btn-small status-choice status-${choice.key}${choice.key === appointment.label ? " current" : ""}`}
                disabled={!choice.allowed}
                aria-pressed={choice.key === appointment.label}
                title={choice.allowed || choice.key === appointment.label ? LABEL_MEANING[choice.key] : choice.why}
              >
                {LABEL_TEXT[choice.key]}
              </button>
            ))}
          </form>
        )}

        {move && (
          <section aria-labelledby="appt-dialog-move" className="appt-dialog-move">
            <h3 id="appt-dialog-move">Reschedule</h3>
            <MoveToNewTime
              appointment={appointment}
              moveDate={move.date}
              moveTimes={move.times}
              dateForm={move.dateForm}
              back={move.back}
              today={today}
              idPrefix="appt-move"
              owner={move.owner}
              anyTime={move.anyTime}
            />
            <p style={{ margin: ".75rem 0 0" }}>
              <Link href={move.closeHref} scroll={false}>
                Cancel
              </Link>
            </p>
          </section>
        )}

        <section aria-labelledby="appt-dialog-client">
          <h3 id="appt-dialog-client">Client</h3>
          <dl className="detail-list">
            <dt>First name</dt>
            <dd>{first}</dd>
            <dt>Last name</dt>
            <dd>{last || "-"}</dd>
            {appointment.customerEmail !== null && (
              <>
                <dt>Email</dt>
                <dd>
                  <a href={`mailto:${appointment.customerEmail}`}>{appointment.customerEmail}</a>
                </dd>
                <dt>Phone</dt>
                <dd>{appointment.customerPhone ? <a href={`tel:${appointment.customerPhone}`}>{appointment.customerPhone}</a> : "-"}</dd>
              </>
            )}
          </dl>
        </section>

        <section aria-labelledby="appt-dialog-appointment">
          <h3 id="appt-dialog-appointment">Appointment</h3>
          <dl className="detail-list">
            <dt>Studio</dt>
            <dd>
              {appointment.studios.join(" + ")}
              {look.bundle && ` (${look.name})`}
            </dd>
            <dt>Type</dt>
            <dd>{appointment.photography ? `${SERVICE_WORDS[appointment.photography.service].Session}: ${appointment.photography.includes}` : look.bundle ? "Studio bundle rental" : "Studio rental"}</dd>
            <dt>Date</dt>
            <dd>{longDateLabel(day)}</dd>
            <dt>Time</dt>
            <dd>{when.time}</dd>
            <dt>Length</dt>
            <dd>{hoursText(appointment.durationMinutes)}</dd>
            <dt>Add-ons and extra guests</dt>
            <dd>{appointment.addons.length === 0 ? "None" : appointment.addons.map((addon) => (addon.quantity > 1 ? `${addon.name} × ${addon.quantity}` : addon.name)).join(", ")}</dd>
            <EquipmentDetails equipment={appointment.equipment} />
            <dt>Status</dt>
            <dd>
              <StatusBadge label={appointment.label} /> {appointment.label === "cancelled" ? "Cancelled." : LABEL_MEANING[appointment.label]}
            </dd>
            <dt>Booked</dt>
            <dd>{made ? `${formatInstant(new Date(made.at))}, by ${who(made.actor)}` : "-"}</dd>
          </dl>
        </section>

        {/* Add-ons added or taken off here, also while the client is in the studio (the owners' Website Fixes of
            2026-12-01, item 3: "if a client arrives at the studio and decides to rent the angel wings"). */}
        {appointment.addonChange && (
          <section aria-labelledby="appt-dialog-addons" className="appt-dialog-addons">
            <h3 id="appt-dialog-addons">Change add-ons</h3>
            {appointment.addonChange.current.length > 0 && (
              <ul className="appt-addon-list">
                {appointment.addonChange.current.map((addon) => (
                  <li key={addon.addonId}>
                    <span>{addon.quantity > 1 ? `${addon.name} × ${addon.quantity}` : addon.name}</span>
                    <form action={changeAddonAction}>
                      <input type="hidden" name="ref" value={appointment.ref} />
                      <input type="hidden" name="back" value={selfHref} />
                      <input type="hidden" name="addonId" value={addon.addonId} />
                      <input type="hidden" name="quantity" value="0" />
                      <button type="submit" className="btn btn-outline btn-small" aria-label={`Remove ${addon.name}`}>
                        Remove
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
            {appointment.addonChange.offered.length > 0 && (
              <form action={changeAddonAction} className="appt-addon-add">
                <input type="hidden" name="ref" value={appointment.ref} />
                <input type="hidden" name="back" value={selfHref} />
                <div className="form-group">
                  <label className="form-label" htmlFor="appt-addon">
                    Add-on
                  </label>
                  <select id="appt-addon" name="addonId" className="form-control" required>
                    {appointment.addonChange.offered.map((addon) => (
                      <option key={addon.id} value={addon.id}>
                        {money !== null || payments !== null ? `${addon.name}, ${formatCents(addon.priceCents)}` : addon.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="appt-addon-quantity">
                    How many
                  </label>
                  <input id="appt-addon-quantity" name="quantity" type="number" className="form-control" min={1} max={100} defaultValue={1} required />
                </div>
                <button type="submit" className="btn btn-dark btn-small">
                  Add
                </button>
              </form>
            )}
            <p className="appt-dialog-hint">
              A prop is checked for the whole appointment, in every booking at the same time. What the appointment then owes is taken at the studio or
              by a payment link, on its page.
            </p>
          </section>
        )}

        <section aria-labelledby="appt-dialog-payment">
          <h3 id="appt-dialog-payment">Payment</h3>
          {money === null || payments === null ? (
            <p>You don&rsquo;t have access to prices and payments.</p>
          ) : (
            <dl className="detail-list">
              <dt>Appointment price</dt>
              <dd>{formatCents(money.totalCents - money.chargesCents)}</dd>
              {money.charges.length > 0 && (
                <>
                  <dt>Extra charges</dt>
                  <dd>{money.charges.map((charge) => `${charge.label} ${formatCents(charge.cents)}`).join(", ")}</dd>
                </>
              )}
              <dt>Paid</dt>
              <dd>{formatCents(payments.paidCents)}</dd>
              {lines.map((payment) => (
                <PaymentRow key={payment.id} payment={payment} receipt={`${page}/receipt/${payment.id}`} />
              ))}
              {refunded > 0 && (
                <>
                  <dt>Refunded</dt>
                  <dd>{formatCents(refunded)}</dd>
                </>
              )}
              <dt>{payments.creditLeftCents > 0 ? "Credit left" : "Still to pay"}</dt>
              <dd>{formatCents(payments.creditLeftCents > 0 ? payments.creditLeftCents : payments.dueCents)}</dd>
            </dl>
          )}
        </section>

        {/* What the client wrote, and the team's own notes, apart (the owners' Website Fixes of 2026-11-30, item 8). */}
        <section aria-labelledby="appt-dialog-notes">
          <h3 id="appt-dialog-notes">The client&rsquo;s notes</h3>
          <p className="appt-dialog-notes">{appointment.notes || "None."}</p>
        </section>

        <section aria-labelledby="appt-dialog-internal">
          <h3 id="appt-dialog-internal">Internal notes</h3>
          {appointment.internalNotes.length === 0 ? (
            <p>None yet.</p>
          ) : (
            <ol className="internal-notes-list">
              {appointment.internalNotes.map((note) => (
                <li key={note.id}>
                  <p className="internal-note-body">{note.body}</p>
                  <p className="internal-note-meta">
                    {note.authorName} · {formatInstant(new Date(note.createdAt))}
                    {note.editedAt && ` · edited by ${note.editedBy ?? "someone"}`}
                  </p>
                </li>
              ))}
            </ol>
          )}
          <p>
            <Link href={`${page}#internal-notes`}>Add or edit notes</Link> on the full appointment page.
          </p>
        </section>

        {/* Not listed here (the owners' Website Fixes of 2026-11-30, item 9: "I don't want the full signed agreements and
            intake forms to be displayed directly in the appointment details"): a button opens them in a pop-up. */}
        <section aria-labelledby="appt-dialog-forms">
          <h3 id="appt-dialog-forms">Forms &amp; Agreements</h3>
          <p>
            {appointment.termsAcceptedAt
              ? `Accepted online on ${formatInstant(new Date(appointment.termsAcceptedAt))}.`
              : "Booked by staff, so nothing was signed online."}
          </p>
          {/* Signed again on the studio's iPad when the client arrives (the owners' Website Fixes of 2026-12-01, item 5). */}
          <p className="appt-in-person">
            {appointment.inPerson.length > 0
              ? `Signed in person on ${formatInstant(new Date(appointment.inPerson[0].signedAt))}, by ${appointment.inPerson[0].name}.`
              : "Not signed in person yet."}
          </p>
          <div className="appt-forms-actions">
            {(appointment.label === "confirmed" || appointment.label === "checked_in" || appointment.label === "reschedule_pending" || appointment.label === "rescheduled" || appointment.label === "completed") && (
              <form action={startSigningAction}>
                <input type="hidden" name="ref" value={appointment.ref} />
                <input type="hidden" name="back" value={selfHref} />
                <button type="submit" className="btn btn-dark btn-small">
                  Sign Agreement
                </button>
              </form>
            )}
            <Link href={`${page}?agreements=1`} className="btn btn-outline btn-small">
              View Signed Agreements
            </Link>
            {appointment.inPerson.length > 0 && (
              <a href={`${page}/in-person/${appointment.inPerson[0].id}/pdf`} className="btn btn-outline btn-small" target="_blank" rel="noopener noreferrer">
                Download signed PDF
              </a>
            )}
          </div>
        </section>

        {/* Collapsed until opened, as in Acuity (the owners, 2026-12-03: "to avoid cluttering the appointment window"). */}
        {emails !== null && (
          <details className="appt-emails">
            <summary>Show All Emails Sent ({emails.length})</summary>
            {emails.length === 0 ? (
              <p>No emails about this appointment yet.</p>
            ) : (
              <ul>
                {emails.map((email) => (
                  <li key={email.id}>
                    <strong>{emailKindName(email.kind)}</strong>
                    <span className="appt-email-to">To {email.to}</span>
                    <span className="appt-email-status">{emailStatus(email)}</span>
                  </li>
                ))}
              </ul>
            )}
          </details>
        )}

        <p className="appt-dialog-full">
          <Link href={page}>Open full appointment page</Link> for status, payments, charges and history.
        </p>
      </dialog>
    </div>
  );
}

/** One payment: its date, how it was paid, the amount and what was refunded of it, and Square's receipt for a card. */
function PaymentRow({ payment, receipt }: { payment: NonNullable<Appointment["payments"]>["payments"][number]; receipt: string }) {
  const square = payment.processor === "square" || payment.processor === "square-sandbox";
  return (
    <>
      <dt>Payment date</dt>
      <dd>
        {formatInstant(new Date(payment.at))}: {formatCents(payment.amountCents)}, {payment.how}
        {payment.refundedCents > 0 && `, ${formatCents(payment.refundedCents)} refunded`}
        {square && (
          <>
            {" "}
            (
            <a href={receipt} target="_blank" rel="noopener noreferrer">
              Square&rsquo;s receipt
            </a>
            )
          </>
        )}
      </dd>
    </>
  );
}
