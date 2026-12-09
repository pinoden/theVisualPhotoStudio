import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { StatusBadge } from "@/components/StatusBadge";
import { getDb } from "@/db/client";
import { formatCents } from "@/lib/domain/pricing";
import { durationLabel } from "@/lib/domain/time";
import { listAddons } from "@/server/admin";
import { addonHistory, type AddonUse } from "@/server/addon-history";
import { requireOwner } from "@/server/session";
import { formatRange } from "@/server/tz";
import { AdminFrame, AdminLoading } from "../../frame";

export const metadata: Metadata = { title: "Add-on bookings", robots: { index: false } };

/**
 * One add-on's appointments, to come and past (the owners' Website Fixes of 2026-12-01, item 3: "When I click on an
 * individual add-on in the admin dashboard, I should be able to see all past and upcoming appointments associated with
 * it"): the client and their email, the date and time, the studio and length, how many and what they cost, the status,
 * each leading to the appointment.
 */
export default function AddonHistoryPage(props: PageProps<"/admin/addons/[id]">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <History params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

async function History({ params, searchParams }: Pick<PageProps<"/admin/addons/[id]">, "params" | "searchParams">) {
  await connection();
  await requireOwner("/admin/equipment");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const db = await getDb();
  const addon = (await listAddons(db)).find((entry) => entry.id === id);
  if (!addon) notFound();
  const uses = await addonHistory(db, addon.id);
  const now = new Date().getTime();
  const coming = uses.filter((use) => new Date(use.endAt).getTime() > now);
  const past = uses.filter((use) => new Date(use.endAt).getTime() <= now).reverse();
  const booked = uses.filter((use) => use.label !== "cancelled");

  return (
    <AdminFrame active="/admin/equipment" title={`Bookings with ${addon.name}`} query={query}>
      <div className="admin-card">
        <p style={{ margin: 0 }}>
          {booked.length === 0
            ? `${addon.name} is in no booking yet.`
            : `${addon.name} is in ${booked.length} ${booked.length === 1 ? "booking" : "bookings"}, ${booked.reduce((sum, use) => sum + use.quantity, 0)} in all, for ${formatCents(booked.reduce((sum, use) => sum + use.amountCents, 0))}. Cancelled ones are listed too, and not counted.`}{" "}
          <Link href={`/admin/equipment#item-${addon.slug}`}>Back to {addon.name}</Link>
        </p>
      </div>
      <UseTable title="To come" uses={coming} empty="None to come." />
      <UseTable title="Past" uses={past} empty="None yet." />
    </AdminFrame>
  );
}

function UseTable({ title, uses, empty }: { title: string; uses: AddonUse[]; empty: string }) {
  return (
    <div className="admin-card">
      <h3>{title}</h3>
      {uses.length === 0 ? (
        <p>{empty}</p>
      ) : (
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Client</th>
                <th>Studio and length</th>
                <th>How many</th>
                <th>Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {uses.map((use) => {
                const when = formatRange(new Date(use.startAt), new Date(use.endAt));
                return (
                  <tr key={use.ref}>
                    <td>
                      <Link href={`/admin/appointments/${use.ref}`}>
                        {when.day}, {when.time}
                      </Link>
                    </td>
                    <td>
                      {use.customerName}
                      <br />
                      <a href={`mailto:${use.customerEmail}`}>{use.customerEmail}</a>
                    </td>
                    <td>
                      {use.studios.join(" + ") || "A studio taken off the site"}, {durationLabel(use.durationMinutes)}
                    </td>
                    <td>{use.quantity}</td>
                    <td>{formatCents(use.amountCents)}</td>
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
  );
}
