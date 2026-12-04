import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ChoosePictures } from "@/components/media/PictureChooser";
import { getDb } from "@/db/client";
import { formatCents } from "@/lib/domain/pricing";
import { studioToday } from "@/lib/domain/time";
import { CATEGORY_HEADINGS, EQUIPMENT_CATEGORIES, type EquipmentCategory } from "@/lib/equipment";
import { listAddons, type AdminAddon } from "@/server/admin";
import { loadCatalog } from "@/server/catalog";
import { loadPictures } from "@/server/media";
import { awayText, upcomingReservations } from "@/server/props";
import { requireOwner } from "@/server/session";
import { formatRange } from "@/server/tz";
import { offerAddonAgainAction, saveAddonAction, stopOfferingAddonAction } from "../actions";
import { AddonFields } from "../AddonFields";
import { AdminFrame, AdminLoading } from "../frame";
import {
  clearEquipmentAwayAction,
  duplicateEquipmentAction,
  removeEquipmentPictureAction,
  setEquipmentAwayAction,
  setEquipmentPictureAction,
} from "./actions";

export const metadata: Metadata = { title: "Equipment", robots: { index: false } };

export default function EquipmentAdminPage(props: PageProps<"/admin/equipment">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <Equipment searchParams={props.searchParams} />
    </Suspense>
  );
}

const ORDER: EquipmentCategory[] = ["included", "complimentary", "premium"];

/**
 * Admin → Equipment (the owners' inventory of 2026-12-03, questions 155 and 156): every piece of equipment, by category,
 * with its details, picture, number, studio, days out for repairs, and the bookings that have it reserved. Equipment
 * is kept with the add-ons (`addons.category`), so it is booked, priced and shared as they are.
 */
async function Equipment({ searchParams }: Pick<PageProps<"/admin/equipment">, "searchParams">) {
  await connection();
  await requireOwner("/admin/equipment");
  const db = await getDb();
  const now = new Date();
  const [catalog, all, reservations] = await Promise.all([loadCatalog(db), listAddons(db), upcomingReservations(db, now)]);
  const items = all.filter((addon) => addon.category !== null);
  const pictures = await loadPictures(db, items.flatMap((item) => (item.mediaId ? [item.mediaId] : [])));
  const today = studioToday(now);
  const studioName = (id: string | null) => (id ? (catalog.studios.find((studio) => studio.id === id)?.name ?? "A studio taken off") : "Shared by all studios");

  const card = (item: AdminAddon) => {
    const picture = item.mediaId ? pictures.get(item.mediaId) : undefined;
    const upcoming = reservations.get(item.id) ?? [];
    const counted = item.category !== "included";
    const away = item.awayFrom && item.awayTo && item.awayTo >= today;
    return (
      <div className="admin-card prop-card" key={item.id} id={`item-${item.slug}`}>
        <div className="prop-card-main">
          <div className="prop-card-picture">
            {picture ? (
              <Image src={picture.url} width={picture.width} height={picture.height} alt={picture.alt} sizes="220px" />
            ) : (
              <div className="prop-card-none">No picture yet: a placeholder is shown. Upload your own photo to the media library, then choose it here.</div>
            )}
            <ChoosePictures
              label={picture ? `Choose another picture of ${item.name}` : `Choose a picture of ${item.name}`}
              action={setEquipmentPictureAction}
              fields={{ addonId: item.id, slug: item.slug }}
              multiple={false}
            />
            {picture && (
              <form action={removeEquipmentPictureAction}>
                <input type="hidden" name="addonId" value={item.id} />
                <input type="hidden" name="slug" value={item.slug} />
                <button type="submit" className="btn btn-outline btn-small">
                  Remove the picture of {item.name}
                </button>
              </form>
            )}
          </div>
          <div className="prop-card-body">
            <h3>{item.name}</h3>
            <p className="prop-card-description" title={item.description || undefined}>
              {item.description || "No description yet."}
            </p>
            <dl className="detail-list">
              {item.brandModel && (
                <>
                  <dt>Brand and model</dt>
                  <dd>{item.brandModel}</dd>
                </>
              )}
              {item.dimensions && (
                <>
                  <dt>Dimensions</dt>
                  <dd>{item.dimensions}</dd>
                </>
              )}
              <dt>Price</dt>
              <dd>{item.category === "premium" ? `${formatCents(item.priceCents)} per appointment` : item.category === "complimentary" ? "Complimentary" : "Included"}</dd>
              {counted && (
                <>
                  <dt>How many you have</dt>
                  <dd>{item.stock}</dd>
                </>
              )}
              <dt>Studio</dt>
              <dd>{studioName(item.studioId)}</dd>
              <dt>Heading on the website</dt>
              <dd>{item.groupName || CATEGORY_HEADINGS[item.category!]}</dd>
              <dt>Status</dt>
              <dd>
                {item.active ? "Offered" : "Hidden: not offered for now"}
                {away && `. Out ${item.awayFrom === item.awayTo ? "on" : "from"} ${awayText(item.awayFrom!, item.awayTo!)}`}
              </dd>
            </dl>
            <div className="equipment-admin-actions">
              <form action={item.active ? stopOfferingAddonAction : offerAddonAgainAction}>
                <input type="hidden" name="back" value="/admin/equipment" />
                <input type="hidden" name="addonId" value={item.id} />
                <button type="submit" className="btn btn-outline btn-small">
                  {item.active ? `Stop offering ${item.name}` : `Offer ${item.name}`}
                </button>
              </form>
              <form action={duplicateEquipmentAction}>
                <input type="hidden" name="addonId" value={item.id} />
                <button type="submit" className="btn btn-outline btn-small">
                  Duplicate {item.name}
                </button>
              </form>
            </div>
            <details className="prop-edit">
              <summary>Edit {item.name}</summary>
              <form action={saveAddonAction}>
                <input type="hidden" name="back" value="/admin/equipment" />
                <input type="hidden" name="addonId" value={item.id} />
                <AddonFields id={item.slug} addon={item} studios={catalog.studios} equipment />
                <button type="submit" className="btn btn-dark btn-small">
                  Save {item.name}
                </button>
              </form>
            </details>
          </div>
        </div>

        {counted && (
          <>
            <h4>Out for maintenance or repairs</h4>
            {away ? (
              <form action={clearEquipmentAwayAction} className="prop-away">
                <p style={{ fontSize: ".875rem" }}>
                  Out {item.awayFrom === item.awayTo ? "on" : "from"} {awayText(item.awayFrom!, item.awayTo!)}: it can&apos;t be reserved then.
                </p>
                <input type="hidden" name="addonId" value={item.id} />
                <input type="hidden" name="slug" value={item.slug} />
                <button type="submit" className="btn btn-outline btn-small">
                  {item.name}: available again
                </button>
              </form>
            ) : (
              <form action={setEquipmentAwayAction} className="prop-away">
                <input type="hidden" name="addonId" value={item.id} />
                <input type="hidden" name="slug" value={item.slug} />
                <div className="form-grid">
                  <div className="form-group">
                    <label className="form-label" htmlFor={`away-from-${item.id}`}>
                      First day out
                    </label>
                    <input id={`away-from-${item.id}`} name="from" type="date" className="form-control" min={today} required />
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor={`away-to-${item.id}`}>
                      Last day out (empty for one day)
                    </label>
                    <input id={`away-to-${item.id}`} name="to" type="date" className="form-control" min={today} />
                  </div>
                </div>
                <button type="submit" className="btn btn-dark btn-small">
                  Block {item.name}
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
          </>
        )}
      </div>
    );
  };

  return (
    <AdminFrame active="/admin/equipment" title="Equipment" query={await searchParams}>
      <div className="admin-card">
        <p style={{ fontSize: ".9rem", marginBottom: 0 }}>
          All your equipment in one place. <strong>Included</strong> equipment comes with every booking of its studio (or of every studio).{" "}
          <strong>Complimentary</strong> and <strong>premium</strong> equipment is reserved by clients when they book, for free or for its price per
          appointment. Bookings at the same time in any studio share it, with {catalog.settings.equipmentTurnaroundMinutes} minutes of turnaround
          between them (<Link href="/admin/settings#booking">Settings</Link>). Clients see it on the booking page and the{" "}
          <Link href="/equipment">Equipment &amp; Add-ons</Link> page. See what is reserved on a day in the{" "}
          <Link href="/admin/equipment-calendar">Equipment calendar</Link>. Extra guests, pets and props stay under{" "}
          <Link href="/admin/addons">Add-ons</Link> and <Link href="/admin/props">Props &amp; Resources</Link>.
        </p>
      </div>
      <div className="admin-card" id="new-equipment">
        <h3>Add equipment</h3>
        <form action={saveAddonAction}>
          <input type="hidden" name="back" value="/admin/equipment" />
          <AddonFields id="new-equipment" studios={catalog.studios} equipment />
          <button type="submit" className="btn btn-dark btn-small">
            Add equipment
          </button>
        </form>
      </div>
      {ORDER.map((category) => {
        const mine = items.filter((item) => item.category === category);
        return (
          <section key={category} id={`category-${category}`} aria-labelledby={`category-${category}-title`}>
            <h2 className="equipment-admin-heading" id={`category-${category}-title`}>
              {EQUIPMENT_CATEGORIES[category]}
            </h2>
            {mine.length === 0 ? (
              <div className="admin-card">
                <p style={{ marginBottom: 0 }}>None yet.</p>
              </div>
            ) : (
              mine.map(card)
            )}
          </section>
        );
      })}
    </AdminFrame>
  );
}
