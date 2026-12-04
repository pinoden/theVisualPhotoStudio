import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db/client";
import { addDays, isIsoDate, longDateLabel, type IsoDate } from "@/lib/domain/time";
import { CATEGORY_HEADINGS } from "@/lib/equipment";
import { equipmentDay } from "@/server/equipment";
import { requireStaff } from "@/server/session";
import { loadSettings } from "@/server/settings";
import { formatRange, localDateOf } from "@/server/tz";
import { AdminFrame, AdminLoading } from "../frame";

export const metadata: Metadata = { title: "Equipment calendar", robots: { index: false } };

export default function EquipmentCalendarPage(props: PageProps<"/admin/equipment-calendar">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <EquipmentCalendar searchParams={props.searchParams} />
    </Suspense>
  );
}

/**
 * The equipment calendar (the owners' request of 2026-12-03, question 155, item 7): for a day, what is reserved, for
 * which studio, appointment and client, from when to when, and what is still free, so the team can get it ready and
 * carry shared equipment between studios. For everyone who works in the admin.
 */
async function EquipmentCalendar({ searchParams }: Pick<PageProps<"/admin/equipment-calendar">, "searchParams">) {
  await connection();
  const viewer = await requireStaff("/admin/equipment-calendar");
  const query = await searchParams;
  const db = await getDb();
  const today = localDateOf(new Date());
  const day: IsoDate = typeof query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(query.date) && isIsoDate(query.date) ? query.date : today;
  const [items, settings] = await Promise.all([equipmentDay(db, day), loadSettings(db)]);
  const reserved = items.filter((item) => item.reservations.length > 0);
  const free = items.filter((item) => item.reservations.length === 0 && item.active && !item.away);
  const out = items.filter((item) => item.away);
  const kind = (item: (typeof items)[number]) => (item.category ? CATEGORY_HEADINGS[item.category].replace(/ Equipment$/, "") : "Prop");

  return (
    <AdminFrame active="/admin/equipment-calendar" title="Equipment calendar" query={query} viewer={viewer} settings={settings}>
      <div className="admin-card">
        <div className="cal-nav avail-month-nav">
          <Link href={`/admin/equipment-calendar?date=${addDays(day, -1)}`} className="btn btn-outline btn-small" aria-label="Previous day">
            ←
          </Link>
          <Link href="/admin/equipment-calendar" className="btn btn-outline btn-small">
            Today
          </Link>
          <Link href={`/admin/equipment-calendar?date=${addDays(day, 1)}`} className="btn btn-outline btn-small" aria-label="Next day">
            →
          </Link>
          <h3 className="cal-title">{longDateLabel(day)}</h3>
        </div>
        <form method="get" className="admin-form-row" aria-label="Choose a day">
          <div className="form-group">
            <label className="form-label" htmlFor="equipment-day">
              Day
            </label>
            <input id="equipment-day" name="date" type="date" className="form-control" defaultValue={day} required />
          </div>
          <button type="submit" className="btn btn-dark btn-small">
            Show
          </button>
        </form>
        <p className="avail-hint" style={{ marginBottom: 0 }}>
          Times are the appointments&apos;. Keep {settings.equipmentTurnaroundMinutes} minutes before and after each to move the equipment and get it
          ready. Included equipment stays in its studio and isn&apos;t listed.
        </p>
      </div>

      <div className="admin-card" id="reserved">
        <h3>Reserved</h3>
        {reserved.length === 0 ? (
          <p style={{ marginBottom: 0 }}>Nothing is reserved this day.</p>
        ) : (
          reserved.map((item) => (
            <div key={item.id} className="equipment-day-item">
              <h4>
                {item.name} <span className="equipment-day-kind">{kind(item)}</span>
              </h4>
              <p className="avail-hint">
                {item.away
                  ? "Out for maintenance or repairs this day."
                  : item.busiest >= item.stock
                    ? `All ${item.stock} reserved at the busiest time.`
                    : `${item.stock - item.busiest} of ${item.stock} still free at the busiest time.`}
              </p>
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Studio</th>
                      <th>Client and appointment</th>
                      <th>How many</th>
                    </tr>
                  </thead>
                  <tbody>
                    {item.reservations.map((reservation) => (
                      <tr key={`${item.id}-${reservation.ref}`}>
                        <td>{formatRange(new Date(reservation.startAt), new Date(reservation.endAt)).time}</td>
                        <td>{reservation.studios.join(", ") || "None"}</td>
                        <td>
                          <Link href={`/admin/appointments/${reservation.ref}`}>
                            {reservation.customerName} ({reservation.ref})
                          </Link>
                          {reservation.status === "pending_payment" && " · being paid for"}
                        </td>
                        <td>{reservation.quantity}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="admin-card" id="free">
        <h3>Free all day</h3>
        {free.length === 0 ? (
          <p style={{ marginBottom: 0 }}>Everything is reserved at some time this day.</p>
        ) : (
          <ul className="plain-list">
            {free.map((item) => (
              <li key={item.id}>
                {item.name} ({item.stock}) <span className="equipment-day-kind">{kind(item)}</span>
              </li>
            ))}
          </ul>
        )}
        {out.length > 0 && (
          <p style={{ marginBottom: 0, marginTop: ".75rem" }}>
            Out for maintenance or repairs: {out.map((item) => item.name).join(", ")}.
          </p>
        )}
      </div>
    </AdminFrame>
  );
}
