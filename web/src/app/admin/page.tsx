import type { Metadata } from "next";
import { worksInAdmin } from "@/lib/abilities";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db/client";
import { formatCents } from "@/lib/domain/pricing";
import { countUpcoming, listBookings, listRefundProblems, listRefundsOwed } from "@/server/admin";
import { resolveEmailTransport } from "@/server/email";
import { SCHEDULER_STALE_MINUTES, schedulerLastRun, schedulerState } from "@/server/heartbeat";
import { resolvePayments } from "@/server/payments";
import { listRefundSuggestions } from "@/server/refund-suggestions";
import { pendingSecondStep, requireUser } from "@/server/session";
import { otherMoneyNotice } from "@/server/test-mode";
import { formatInstant, localDateOf } from "@/server/tz";
import { approveRefundSuggestionAction, declineRefundSuggestionAction, recordRefundMadeInSquareAction } from "./actions";
import { AdminFrame, AdminLoading } from "./frame";

export const metadata: Metadata = { title: "Admin", robots: { index: false } };

export default function AdminPage(props: PageProps<"/admin">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <Overview searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Overview({ searchParams }: Pick<PageProps<"/admin">, "searchParams">) {
  await connection();
  // The Overview is the owners'. An attendant or a photographer who types the admin's own address is sent to the page they
  // work from, the calendar, in place of "This page could not be found" (the owners' decision of 2026-11-27; the
  // preview test of 2026-11-21, point 7). Anyone else gets "not found", as on every page of the owners.
  // The admin's second step first (question 173), as on every other admin page.
  if (await pendingSecondStep()) redirect(`/account/two-factor?next=${encodeURIComponent("/admin")}`);
  const user = await requireUser("/admin");
  if (user.role !== "owner" && worksInAdmin(user.role)) redirect("/admin/calendar");
  if (user.role !== "owner") notFound();
  const db = await getDb();
  const now = new Date();
  const today = localDateOf(now);
  const processor = resolvePayments().provider?.name ?? null;
  const [upcoming, todays, problems, owed, suggested, otherMoney, lastRun] = await Promise.all([
    countUpcoming(db, now),
    listBookings(db, { from: today, to: today }),
    listRefundProblems(db),
    // Paid for more than they cost, after a move or a change by the studio (the owners' decision of 2026-11-27).
    listRefundsOwed(db),
    // Worked out by the policies, made only by an owner (the owners' answers of 2026-12-08, 20; question 178).
    listRefundSuggestions(db),
    // Bookings of the other kind of money, written by a server of the other mode since this one started.
    otherMoneyNotice(db, processor),
    schedulerLastRun(db),
  ]);
  // The scheduler is the host's to call. A site that never had one is told so in production only: in development
  // nothing calls it. One that ran and stopped is told so everywhere.
  const scheduler = schedulerState(lastRun, now);
  const schedulerProblem = lastRun
    ? scheduler.fresh
      ? null
      : `Scheduled tasks last ran ${formatInstant(lastRun)}, more than ${SCHEDULER_STALE_MINUTES} minutes ago. Until they run, free hours, review requests, refund retries and emails are on hold. Check the host's scheduler.`
    : process.env.NODE_ENV === "production"
      ? "Scheduled tasks have never run. The host's scheduler needs to call /api/cron/tick every few minutes. Until then, free hours, review requests, refund retries and emails are on hold."
      : null;
  const { mode: payments, problem: paymentsProblem } = resolvePayments().client;
  const sandbox = processor === "square-sandbox";
  const email = resolveEmailTransport()?.name ?? null;

  return (
    <AdminFrame active="/admin" title="Overview" query={await searchParams}>
      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-value">{todays.length}</div>
          <div className="stat-label">
            Bookings today · <Link href={`/staff?date=${today}`}>day sheet</Link>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{upcoming}</div>
          <div className="stat-label">
            Upcoming bookings · <Link href="/admin/bookings">list</Link>
          </div>
        </div>
        {/* One "Refunds" card with its two states (the owners' Website Fixes of 2026-11-30, item 20). */}
        <div className="stat-card">
          <div className="stat-value">{owed.length + problems.length}</div>
          <div className="stat-label">
            Refunds{owed.length + problems.length > 0 && <> · <Link href="/admin#refunds">{owed.length} action required, {problems.length} processing</Link></>}
          </div>
        </div>
      </div>

      {otherMoney && (
        <div className="admin-card">
          <h3>Test mode</h3>
          <p style={{ margin: 0 }}>{otherMoney}</p>
        </div>
      )}

      {(payments !== "square" || sandbox || email !== "resend" || schedulerProblem) && (
        <div className="admin-card">
          <h3>Setup needed</h3>
          <ul style={{ margin: 0 }}>
            {payments === "mock" && <li>Card payments are in test mode, so no cards are charged. Add the Square credentials to take real payments.</li>}
            {sandbox && (
              <li>
                Card payments go to Square&apos;s test sandbox, so no real cards are charged. Add the live account&apos;s credentials
                to take real payments.
              </li>
            )}
            {payments === "disabled" && (
              <li>{paymentsProblem ?? "No card processor is set up, so paid bookings can't be made. Add the Square credentials."}</li>
            )}
            {email === "log" && <li>Emails are saved to the server log instead of being sent. Add an email service to send them.</li>}
            {email === null && <li>No email service is set up, so emails (including sign-in codes) aren&apos;t being sent.</li>}
            {schedulerProblem && <li>{schedulerProblem}</li>}
          </ul>
        </div>
      )}

      {(owed.length > 0 || suggested.length > 0 || problems.length > 0) && (
        <div className="admin-card" id="refunds">
          <h3>Refunds</h3>
          {(owed.length > 0 || suggested.length > 0) && (
            <section id="refunds-action-required" aria-labelledby="refunds-action-required-title">
              <h4 id="refunds-action-required-title">Action required</h4>
              {suggested.length > 0 && (
                <>
                  <p style={{ fontSize: ".875rem" }}>
                    Refunds the policies give, after a cancellation or a payment that came after a booking ended. Nothing is
                    refunded until you do it: change the amount if you like, then &ldquo;Refund&rdquo;, or &ldquo;Don&apos;t
                    refund&rdquo;.
                  </p>
                  <ul className="refund-suggestions">
                    {suggested.map((row) => (
                      <li key={row.ref} className="refund-suggestion">
                        <p>
                          <Link href={`/admin/appointments/${row.ref}#payment`}>{row.ref}</Link> · {row.customerName} ·{" "}
                          {formatInstant(row.startAt)}
                        </p>
                        <p style={{ fontSize: ".85rem" }}>{row.note}</p>
                        <div className="refund-suggestion-actions">
                          <form action={approveRefundSuggestionAction} className="admin-form-row" style={{ marginBottom: 0 }}>
                            <input type="hidden" name="ref" value={row.ref} />
                            <input type="hidden" name="reason" value={row.note} />
                            <div className="form-group">
                              <label className="form-label" htmlFor={`suggested-${row.ref}`}>
                                Refund to the card ($)
                              </label>
                              <input
                                id={`suggested-${row.ref}`}
                                name="amount"
                                className="form-control"
                                inputMode="decimal"
                                defaultValue={(row.cents / 100).toFixed(2)}
                                required
                              />
                            </div>
                            <button type="submit" className="btn btn-dark btn-small" aria-label={`Refund ${row.ref}`}>
                              Refund
                            </button>
                          </form>
                          <form action={declineRefundSuggestionAction}>
                            <input type="hidden" name="ref" value={row.ref} />
                            <button type="submit" className="btn btn-outline btn-small" aria-label={`Don't refund ${row.ref}`}>
                              Don&apos;t refund
                            </button>
                          </form>
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {owed.length > 0 && (
                <>
              <p style={{ fontSize: ".875rem" }}>
                Bookings where the client overpaid after staff rescheduled or changed them. The client was told they&apos;ll get the
                difference back. This isn&apos;t automatic: open the booking and use &ldquo;Refund the remaining credit&rdquo; under
                Payment.
              </p>
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Booking</th>
                      <th>Customer</th>
                      <th>Appointment</th>
                      <th>To refund</th>
                    </tr>
                  </thead>
                  <tbody>
                    {owed.map((row) => (
                      <tr key={row.ref}>
                        <td>
                          <Link href={`/admin/appointments/${row.ref}#payment`}>{row.ref}</Link>
                        </td>
                        <td>{row.customerName}</td>
                        <td>{formatInstant(row.startAt)}</td>
                        <td>{formatCents(row.cents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
                </>
              )}
            </section>
          )}
          {problems.length > 0 && (
            <section id="refunds-processing" aria-labelledby="refunds-processing-title">
              <h4 id="refunds-processing-title">Processing</h4>
              <p style={{ fontSize: ".875rem" }}>
                Refunds sent that haven&apos;t gone through yet. Failed refunds are retried automatically. If one keeps failing,
                refund it in Square, then click &ldquo;Refunded it in Square&rdquo; so the site stops retrying.
              </p>
              <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Booking</th>
                    <th>Customer</th>
                    <th>Amount</th>
                    <th>State</th>
                    <th>Reason</th>
                    <th>Made in Square?</th>
                  </tr>
                </thead>
                <tbody>
                  {problems.map((p) => (
                    <tr key={p.refundId}>
                      <td>{p.ref}</td>
                      <td>{p.customerName}</td>
                      <td>{formatCents(p.amountCents)}</td>
                      <td>{p.status === "failed" ? "Failed" : "Waiting"}</td>
                      <td>{p.error ?? ""}</td>
                      <td>
                        {p.status === "failed" && (
                          <details>
                            <summary style={{ cursor: "pointer" }}>Refunded it in Square</summary>
                            <form action={recordRefundMadeInSquareAction} style={{ marginTop: ".5rem" }}>
                              <input type="hidden" name="refundId" value={p.refundId} />
                              <p style={{ fontSize: ".8rem", margin: "0 0 .4rem" }}>Only after you&apos;ve refunded it in Square.</p>
                              <button type="submit" className="btn btn-dark btn-small">
                                Yes, I refunded {formatCents(p.amountCents)} in Square
                              </button>
                            </form>
                          </details>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </section>
          )}
        </div>
      )}
    </AdminFrame>
  );
}
