import Link from "next/link";
import type { CSSProperties } from "react";
import { StatusBadge } from "@/components/StatusBadge";
import type { AppointmentLook } from "@/lib/domain/appointment-look";
import { formatCents } from "@/lib/domain/pricing";
import { SERVICE_WORDS } from "@/lib/domain/services";
import { durationLabel } from "@/lib/domain/time";
import { hoursInWords } from "@/lib/words";
import type { Appointment } from "@/server/appointments";
import { formatRange, localDateOf } from "@/server/tz";
import { EquipmentDetails } from "./EquipmentDetails";

/**
 * What an appointment is, at the top of its page: its day and status, time, studios, client, add-ons and equipment, the
 * client's own notes, and the terms it was made under. `look` is its studio's or bundle's colour, as on the calendar;
 * `page` is the appointment's own address, which its pop-up of signed agreements opens over.
 */
export function DetailsCard({ appointment, look, page }: { appointment: Appointment; look: AppointmentLook; page: string }) {
  const when = formatRange(new Date(appointment.startAt), new Date(appointment.endAt));
  const day = localDateOf(new Date(appointment.startAt));
  return (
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
  );
}
