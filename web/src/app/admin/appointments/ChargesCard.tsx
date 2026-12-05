import { formatCents } from "@/lib/domain/pricing";
import { CHARGE_FIELD } from "@/lib/parse";
import type { Appointment } from "@/server/appointments";
import { CHARGE_NOTE_MAX, OVERTIME_MAX_MINUTES, overtimeBlocks, overtimeCents } from "@/server/charges";
import { formatInstant } from "@/server/tz";
import { addChargeAction, voidChargeAction } from "./actions";

/**
 * An appointment's extra charges (src/server/charges.ts): those it has, each to remove with a reason, and the forms
 * that add one, overtime by the minute and cleaning or damage by the amount. For a viewer who may record payments.
 */
export function ChargesCard({ appointment, charges }: { appointment: Appointment; charges: NonNullable<Appointment["charges"]> }) {
  return (
    <div className="admin-card" id="charges">
      <h3>Extra charges</h3>
      {charges.lines.length > 0 && (
        <ul className="charge-list">
          {charges.lines.map((charge) => (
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

      {charges.canAdd && charges.overtime && (
        <form action={addChargeAction} className="payment-form">
          <input type="hidden" name="ref" value={appointment.ref} />
          <input type="hidden" name="kind" value="overtime" />
          <h4>Overtime</h4>
          {charges.hourlyCents !== null ? (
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
                Charged per 15 minutes (or part of it): {formatCents(overtimeCents(charges.hourlyCents, 1))} each, based on
                the hourly rate of {formatCents(charges.hourlyCents)}
                {appointment.studios.length > 1 ? " (the studios' 1-hour prices for this day, combined)" : " (the studio's 1-hour price for this day)"}.
                For example, 20 minutes = {formatCents(overtimeCents(charges.hourlyCents, 20))}.
              </p>
            </>
          ) : (
            <p className="field-error" style={{ marginBottom: 0 }}>
              {charges.missingRate.join(" and ") || "This booking's studio"}{" "}
              {charges.missingRate.length > 1 ? "have" : "has"} no 1-hour price for this day under Prices, so overtime
              can&rsquo;t be calculated. Add the price, or enter the amount below as a cleaning or damage charge.
            </p>
          )}
        </form>
      )}

      {charges.canAdd && (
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
  );
}
