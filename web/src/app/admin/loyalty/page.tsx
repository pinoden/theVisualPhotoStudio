import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db/client";
import { longDateLabel } from "@/lib/domain/time";
import { count } from "@/lib/words";
import { filterClients, filterRewards, loadLoyaltyPage, type LoyaltyFilters } from "@/server/loyalty-admin";
import { REWARD_STATUS_TEXT, type RewardStatus } from "@/server/rewards";
import { requireStaff } from "@/server/session";
import { loadSettings } from "@/server/settings";
import { formatDay, formatInstant } from "@/server/tz";
import { AdminFrame, AdminLoading } from "../frame";

export const metadata: Metadata = { title: "Loyalty", robots: { index: false } };

export default function LoyaltyPage(props: PageProps<"/admin/loyalty">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <Loyalty searchParams={props.searchParams} />
    </Suspense>
  );
}

const STATUSES: RewardStatus[] = ["available", "redeemed", "expired", "cancelled"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function customerHref(email: string): string {
  return `/admin/customers/${encodeURIComponent(email)}`;
}

/**
 * Loyalty (question 160, the owners' request of 2026-12-03): the program at a glance, then every free hour by code or
 * every client with their stamps, with a search and filters. Stamps and rewards are changed on the client's page,
 * where each change is recorded with a reason; this page links there.
 */
async function Loyalty({ searchParams }: Pick<PageProps<"/admin/loyalty">, "searchParams">) {
  await connection();
  const viewer = await requireStaff("/admin/loyalty");
  const query = await searchParams;
  const db = await getDb();
  const data = await loadLoyaltyPage(db, viewer, new Date());
  if (!data) notFound();

  const text = (key: string) => (typeof query[key] === "string" ? (query[key] as string).trim().slice(0, 100) : "");
  const view = text("view") === "codes" ? "codes" : "clients";
  const filters: LoyaltyFilters = {
    q: text("q"),
    status: STATUSES.includes(text("status") as RewardStatus) ? (text("status") as RewardStatus) : "",
    from: DATE.test(text("from")) ? text("from") : "",
    to: DATE.test(text("to")) ? text("to") : "",
  };
  const filtered = filters.q !== "" || filters.status !== "" || filters.from !== "" || filters.to !== "";
  const clients = filterClients(data.clients, filters);
  const rewards = filterRewards(data.rewards, filters);
  const { overview } = data;
  const keep = (next: Partial<Record<string, string>>) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({ view, ...filters, ...next })) if (value) params.set(key, value);
    return `/admin/loyalty?${params.toString()}`;
  };

  return (
    <AdminFrame active="/admin/loyalty" title="Loyalty" query={query} viewer={viewer} settings={await loadSettings(db)}>
      <div className="admin-card" id="loyalty-overview">
        <h3>Overview</h3>
        <dl className="reward-facts">
          <div>
            <dt>Clients in the program</dt>
            <dd>{overview.enrolled}</dd>
          </div>
          <div>
            <dt>Of them in the old program</dt>
            <dd>{overview.old}</dd>
          </div>
          <div>
            <dt>Rewards issued</dt>
            <dd>{overview.issued}</dd>
          </div>
          <div>
            <dt>Redeemed</dt>
            <dd>{overview.redeemed}</dd>
          </div>
          <div>
            <dt>Unused</dt>
            <dd>{overview.unused}</dd>
          </div>
          <div>
            <dt>Expired</dt>
            <dd>{overview.expired}</dd>
          </div>
          <div>
            <dt>Canceled</dt>
            <dd>{overview.cancelled}</dd>
          </div>
        </dl>
        <p style={{ fontSize: ".85rem", marginBottom: 0 }}>
          A free hour for every {data.visitsPerReward} visits on separate days (Settings). A client is in the program once
          they have a stamp or a reward.
        </p>
      </div>

      <form method="get" className="admin-card admin-form-row" id="loyalty-search" aria-label="Search loyalty">
        <input type="hidden" name="view" value={view} />
        <div className="form-group" style={{ flex: "1 1 14rem" }}>
          <label className="form-label" htmlFor="loyalty-q">
            Name, email or code
          </label>
          <input id="loyalty-q" name="q" className="form-control" defaultValue={filters.q} maxLength={100} autoComplete="off" />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="loyalty-status">
            Reward status
          </label>
          <select id="loyalty-status" name="status" className="form-control" defaultValue={filters.status}>
            <option value="">Any</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {REWARD_STATUS_TEXT[status]}
              </option>
            ))}
          </select>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="loyalty-from">
            Issued from
          </label>
          <input id="loyalty-from" name="from" type="date" className="form-control" defaultValue={filters.from} />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="loyalty-to">
            Issued until
          </label>
          <input id="loyalty-to" name="to" type="date" className="form-control" defaultValue={filters.to} />
        </div>
        <button type="submit" className="btn btn-dark btn-small">
          Search
        </button>
        {filtered && (
          <Link href={`/admin/loyalty?view=${view}`} className="btn btn-outline btn-small">
            Clear
          </Link>
        )}
      </form>

      <nav className="tab-row" aria-label="Loyalty views">
        <Link href={keep({ view: "clients" })} aria-current={view === "clients" ? "page" : undefined}>
          By client
        </Link>
        <Link href={keep({ view: "codes" })} aria-current={view === "codes" ? "page" : undefined}>
          By code
        </Link>
      </nav>

      {view === "codes" ? (
        <div className="admin-card" id="loyalty-codes">
          <h3>Reward codes</h3>
          {rewards.length === 0 ? (
            <p style={{ marginBottom: 0 }}>{filtered ? "No reward matches." : "No reward has been issued yet."}</p>
          ) : (
            <>
              <p style={{ fontSize: ".85rem" }}>{count(rewards.length, "reward")}, newest first.</p>
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Client</th>
                      <th>Issued</th>
                      <th>Expires</th>
                      <th>Status</th>
                      <th>Redeemed for</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rewards.map((reward) => (
                      <tr key={reward.id}>
                        <td>
                          <strong>{reward.code}</strong>
                        </td>
                        <td>
                          {reward.email ? (
                            <Link href={customerHref(reward.email)}>{reward.name || reward.email}</Link>
                          ) : (
                            "Anyone"
                          )}
                          {reward.name && reward.email && (
                            <>
                              <br />
                              {reward.email}
                            </>
                          )}
                        </td>
                        <td>{formatDay(new Date(reward.issuedAt))}</td>
                        <td>{reward.expiresAt ? formatDay(new Date(reward.expiresAt)) : "Never"}</td>
                        <td>
                          <span className={`reward-status reward-status-${reward.status}`}>{REWARD_STATUS_TEXT[reward.status]}</span>
                        </td>
                        <td>
                          {reward.redeemed ? (
                            <Link href={`/admin/appointments/${reward.redeemed.bookingRef}`}>
                              {formatInstant(new Date(reward.redeemed.visitAt))} ({reward.redeemed.bookingRef})
                            </Link>
                          ) : (
                            ""
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="admin-card" id="loyalty-clients">
          <h3>Clients</h3>
          {clients.length === 0 ? (
            <p style={{ marginBottom: 0 }}>{filtered ? "No client matches." : "No client has a stamp yet."}</p>
          ) : (
            <>
              <p style={{ fontSize: ".85rem" }}>
                {count(clients.length, "client")}, most stamps first. Open a client to see their stamps and rewards; change them on their page.
              </p>
              <ul className="loyalty-clients">
                {clients.map((client) => {
                  const available = client.rewards.filter((reward) => reward.status === "available").length;
                  const redeemed = client.rewards.filter((reward) => reward.status === "redeemed").length;
                  return (
                    <li key={client.email}>
                      <details>
                        <summary>
                          <strong>{client.name || client.email}</strong>
                          {client.name && <span className="loyalty-email"> · {client.email}</span>}
                          <span className="loyalty-figures">
                            {count(client.standing.stamps, "stamp")} · {client.standing.program ? `${client.standing.towardsNext} of ${client.standing.towardsNext + client.standing.needed} toward the next` : "not enrolled"}{" "}
                            {client.standing.program === "old" && "(old program) "}·{" "}
                            {count(client.rewards.length, "reward")} ({available} available, {redeemed} redeemed)
                          </span>
                        </summary>
                        <div className="loyalty-history">
                          {client.standing.days.length > 0 && (
                            <p>Visits that gave a stamp: {[...client.standing.days].reverse().map((entry) => longDateLabel(entry.day)).join("; ")}.</p>
                          )}
                          {client.standing.adjustment !== 0 && (
                            <p>
                              Stamps added or removed by staff: {client.standing.adjustment > 0 ? `+${client.standing.adjustment}` : client.standing.adjustment}.
                            </p>
                          )}
                          {client.rewards.length > 0 && (
                            <ul className="plain-list">
                              {client.rewards.map((reward) => (
                                <li key={reward.id}>
                                  {reward.code} · issued {formatDay(new Date(reward.issuedAt))} ·{" "}
                                  <span className={`reward-status reward-status-${reward.status}`}>{REWARD_STATUS_TEXT[reward.status]}</span>
                                  {reward.redeemed && (
                                    <>
                                      {" "}
                                      for{" "}
                                      <Link href={`/admin/appointments/${reward.redeemed.bookingRef}`}>{reward.redeemed.bookingRef}</Link>
                                    </>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                          <p style={{ marginBottom: 0 }}>
                            <Link href={`${customerHref(client.email)}#loyalty`}>Open {client.name || client.email}&apos;s page</Link> to add or
                            remove stamps, cancel or restore a reward, and see every change made by staff.
                          </p>
                        </div>
                      </details>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      )}
    </AdminFrame>
  );
}
