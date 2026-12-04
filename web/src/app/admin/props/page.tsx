import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ChoosePictures } from "@/components/media/PictureChooser";
import { getDb } from "@/db/client";
import { formatCents } from "@/lib/domain/pricing";
import { studioToday } from "@/lib/domain/time";
import { listAddons } from "@/server/admin";
import { loadCatalog } from "@/server/catalog";
import { loadPictures } from "@/server/media";
import { awayText, upcomingReservations } from "@/server/props";
import { requireOwner } from "@/server/session";
import { formatRange } from "@/server/tz";
import { saveAddonAction } from "../actions";
import { AddonFields } from "../AddonFields";
import { AdminFrame, AdminLoading } from "../frame";
import { clearPropAwayAction, removePropPictureAction, setPropAwayAction, setPropPictureAction } from "./actions";

export const metadata: Metadata = { title: "Props & Resources", robots: { index: false } };

export default function PropsPage(props: PageProps<"/admin/props">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <Props searchParams={props.searchParams} />
    </Suspense>
  );
}

/**
 * Props & Resources (the owner's admin brief of 2026-11-22, item 10): the add-ons that are things in a limited number,
 * how many there are, and who has them reserved, from now on. They are added and changed here (the owner, 2026-11-28:
 * "admin should be able to add items with description and images there"), or with the other add-ons under Studios &
 * add-ons ("How many you have"). Overlapping bookings never hold more of one than there are
 * (src/server/props.ts).
 */
async function Props({ searchParams }: Pick<PageProps<"/admin/props">, "searchParams">) {
  await connection();
  await requireOwner("/admin/props");
  const db = await getDb();
  const now = new Date();
  const [catalog, all, reservations] = await Promise.all([loadCatalog(db), listAddons(db), upcomingReservations(db, now)]);
  // Equipment has its own page (Admin → Equipment).
  const props = all.filter((addon) => addon.stock !== null && addon.stock !== undefined && addon.category === null);
  const pictures = await loadPictures(db, props.flatMap((prop) => (prop.mediaId ? [prop.mediaId] : [])));
  const today = studioToday(now);
  const studioName = (id: string | null) => (id ? (catalog.studios.find((studio) => studio.id === id)?.name ?? "A studio taken off") : "Any booking");

  return (
    <AdminFrame active="/admin/props" title="Props & Resources" query={await searchParams}>
      <div className="admin-card">
        <p style={{ fontSize: ".9rem", marginBottom: 0 }}>
          A prop is an add-on in a limited number, such as one pair of angel wings: bookings at the same time share them, and none can be added to a
          booking once all are reserved for that time. A prop is reserved for the whole appointment. Add one below with its description, price and
          how many there are, then give it its picture; change any of them under &ldquo;Edit details&rdquo;, and mark it away for some days (at the
          repairer&rsquo;s, lent out): it cannot be booked on those days. To stop offering one, use{" "}
          <Link href="/admin/addons">Add-ons</Link>.
        </p>
      </div>
      <div className="admin-card" id="new-prop">
        <h3>Add a prop</h3>
        <form action={saveAddonAction}>
          <input type="hidden" name="back" value="/admin/props" />
          <AddonFields id="new-prop" studios={catalog.studios} prop />
          <button type="submit" className="btn btn-dark btn-small">
            Add the prop
          </button>
        </form>
      </div>
      {props.length === 0 ? (
        <div className="admin-card">
          <p>No add-on has a quantity yet.</p>
        </div>
      ) : (
        props.map((prop) => {
          const upcoming = reservations.get(prop.id) ?? [];
          const picture = prop.mediaId ? pictures.get(prop.mediaId) : undefined;
          const hidden = { addonId: prop.id, slug: prop.slug };
          return (
            // Every prop in the same frame, whatever its picture and description (the owners' Website Fixes of
            // 2026-11-30, item 14): the picture in a box of one size on the left, its buttons under it, the words and the
            // details on the right; the days away and the reservations below, across the card.
            <div className="admin-card prop-card" key={prop.id} id={`prop-${prop.slug}`}>
              <div className="prop-card-main">
                <div className="prop-card-picture">
                  {picture ? (
                    <Image src={picture.url} width={picture.width} height={picture.height} alt={picture.alt} sizes="220px" />
                  ) : (
                    <div className="prop-card-none">No picture yet. Clients see it beside the name on the booking page.</div>
                  )}
                  <ChoosePictures
                    label={picture ? `Choose another picture of ${prop.name}` : `Choose a picture of ${prop.name}`}
                    action={setPropPictureAction}
                    fields={hidden}
                    multiple={false}
                  />
                  {picture && (
                    <form action={removePropPictureAction}>
                      <input type="hidden" name="addonId" value={prop.id} />
                      <input type="hidden" name="slug" value={prop.slug} />
                      <button type="submit" className="btn btn-outline btn-small">
                        Take the picture of {prop.name} away
                      </button>
                    </form>
                  )}
                </div>
                <div className="prop-card-body">
                  <h3>{prop.name}</h3>
                  <p className="prop-card-description" title={prop.description || undefined}>
                    {prop.description || "No description yet."}
                  </p>
                  <dl className="detail-list">
                    <dt>Price</dt>
                    <dd>{formatCents(prop.priceCents)}</dd>
                    <dt>How many you have</dt>
                    <dd>{prop.stock}</dd>
                    <dt>Offered with</dt>
                    <dd>{studioName(prop.studioId)}</dd>
                    <dt>Status</dt>
                    <dd>
                      {prop.active ? "Offered" : "Hidden: not offered for now"}
                      {prop.awayFrom && prop.awayTo && prop.awayTo >= today && `. Away ${prop.awayFrom === prop.awayTo ? "on" : "from"} ${awayText(prop.awayFrom, prop.awayTo)}`}
                    </dd>
                  </dl>
                  <details className="prop-edit">
                    <summary>Edit details of {prop.name}</summary>
                    <form action={saveAddonAction}>
                      <input type="hidden" name="back" value="/admin/props" />
                      <input type="hidden" name="addonId" value={prop.id} />
                      <AddonFields id={prop.slug} addon={prop} studios={catalog.studios} prop />
                      <button type="submit" className="btn btn-dark btn-small">
                        Save {prop.name}
                      </button>
                    </form>
                  </details>
                </div>
              </div>

              <h4>Unavailable for some days</h4>
              {prop.awayFrom && prop.awayTo && prop.awayTo >= today ? (
                <form action={clearPropAwayAction} className="prop-away">
                  <p style={{ fontSize: ".875rem" }}>
                    Away {prop.awayFrom === prop.awayTo ? "on" : "from"} {awayText(prop.awayFrom, prop.awayTo)}: it cannot be booked then.
                  </p>
                  <input type="hidden" name="addonId" value={prop.id} />
                  <input type="hidden" name="slug" value={prop.slug} />
                  <button type="submit" className="btn btn-outline btn-small">
                    {prop.name}: available again
                  </button>
                </form>
              ) : (
                <form action={setPropAwayAction} className="prop-away" key={`away-${prop.id}`}>
                  <input type="hidden" name="addonId" value={prop.id} />
                  <input type="hidden" name="slug" value={prop.slug} />
                  <div className="form-grid">
                    <div className="form-group">
                      <label className="form-label" htmlFor={`away-from-${prop.id}`}>
                        First day away
                      </label>
                      <input id={`away-from-${prop.id}`} name="from" type="date" className="form-control" min={today} required />
                    </div>
                    <div className="form-group">
                      <label className="form-label" htmlFor={`away-to-${prop.id}`}>
                        Last day away (empty for one day)
                      </label>
                      <input id={`away-to-${prop.id}`} name="to" type="date" className="form-control" min={today} />
                    </div>
                  </div>
                  <button type="submit" className="btn btn-dark btn-small">
                    Mark {prop.name} away
                  </button>
                </form>
              )}
              <h4>Upcoming reservations</h4>
              {upcoming.length === 0 ? (
                <p>Not reserved.</p>
              ) : (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>When</th>
                        <th>Client</th>
                        <th>How many</th>
                      </tr>
                    </thead>
                    <tbody>
                      {upcoming.map((reservation) => {
                        const when = formatRange(new Date(reservation.startAt), new Date(reservation.endAt));
                        return (
                          <tr key={reservation.ref}>
                            <td>
                              {when.day}, {when.time}
                            </td>
                            <td>
                              <Link href={`/admin/appointments/${reservation.ref}`}>{reservation.customerName}</Link>
                            </td>
                            <td>{reservation.quantity}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })
      )}
    </AdminFrame>
  );
}
