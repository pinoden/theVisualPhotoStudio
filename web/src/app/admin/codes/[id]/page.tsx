import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { StatusBadge } from "@/components/StatusBadge";
import { getDb } from "@/db/client";
import { formatCents } from "@/lib/domain/pricing";
import { durationLabel } from "@/lib/domain/time";
import { codeUsage } from "@/server/code-usage";
import { requireOwner } from "@/server/session";
import { formatInstant, formatRange } from "@/server/tz";
import { AdminFrame, AdminLoading } from "../../frame";

export const metadata: Metadata = { title: "A code's history", robots: { index: false } };

export default function CodePage(props: PageProps<"/admin/codes/[id]">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <Code params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

const TYPE: Record<"rental" | "photography" | "content", string> = {
  rental: "Studio rental",
  photography: "Photography session",
  content: "Content creation session",
};

/**
 * One code and every booking made with it (the owners' Website Fixes of 2026-11-30, item 21: "Each appointment in the
 * usage history should be clickable so I can open its booking details directly").
 */
async function Code({ params, searchParams }: Pick<PageProps<"/admin/codes/[id]">, "params" | "searchParams">) {
  await connection();
  const { id } = await params;
  await requireOwner(`/admin/codes/${encodeURIComponent(id)}`);
  const usage = await codeUsage(await getDb(), id);
  if (!usage) notFound();
  const worth =
    usage.kind === "percent" ? `${usage.value}% off` : usage.kind === "free_hour" ? `${durationLabel(usage.value)} free` : `${formatCents(usage.issuedCents ?? usage.value)} of credit`;
  const left =
    usage.kind === "amount"
      ? `${formatCents(usage.value)} left`
      : `${Math.max(0, usage.maxUses - usage.usedCount).toLocaleString("en-US")} of ${usage.maxUses.toLocaleString("en-US")} uses left`;
  return (
    <AdminFrame active="/admin/codes" title={`Code ${usage.code}`} query={await searchParams}>
      <div className="admin-card">
        <dl className="detail-list">
          <dt>Worth</dt>
          <dd>{worth}</dd>
          <dt>Used</dt>
          <dd>{usage.usedCount === 1 ? "Once" : `${usage.usedCount.toLocaleString("en-US")} times`}</dd>
          <dt>Left</dt>
          <dd>{usage.voided ? "Cancelled: it can no longer be used" : left}</dd>
          <dt>Expires</dt>
          <dd>{usage.expiresAt ? formatInstant(new Date(usage.expiresAt)) : "Never"}</dd>
        </dl>
        <p style={{ marginBottom: 0 }}>
          <Link href="/admin/codes">All codes</Link>
        </p>
      </div>
      <div className="admin-card">
        <h3>Bookings made with it</h3>
        {usage.uses.length === 0 ? (
          <p>Not used yet.</p>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Client</th>
                  <th>Used</th>
                  <th>Appointment</th>
                  <th>Studio and type</th>
                  <th>Took off or paid</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {usage.uses.map((use) => {
                  const when = formatRange(new Date(use.startAt), new Date(use.endAt));
                  return (
                    <tr key={use.ref}>
                      <td>
                        <Link href={`/admin/appointments/${use.ref}`}>
                          <strong>{use.customerName}</strong>
                        </Link>
                        <div style={{ fontSize: ".8rem" }}>{use.customerEmail}</div>
                      </td>
                      <td>{formatInstant(new Date(use.usedAt))}</td>
                      <td>
                        <Link href={`/admin/appointments/${use.ref}`}>
                          {when.day}, {when.time}
                        </Link>
                        <div style={{ fontSize: ".8rem" }}>{use.ref}</div>
                      </td>
                      <td>
                        {use.studios.join(" + ")}
                        <div style={{ fontSize: ".8rem" }}>{TYPE[use.type]}</div>
                      </td>
                      <td>{formatCents(use.appliedCents)}</td>
                      <td>
                        <StatusBadge label={use.label} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AdminFrame>
  );
}
