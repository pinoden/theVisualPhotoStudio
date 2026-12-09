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
import { ADDON_KINDS, isAddonKind } from "@/lib/addon-kinds";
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

export const metadata: Metadata = { title: "Equipment & Add-ons", robots: { index: false } };

export default function EquipmentAdminPage(props: PageProps<"/admin/equipment">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <Equipment searchParams={props.searchParams} />
    </Suspense>
  );
}

const ORDER: EquipmentCategory[] = ["included", "complimentary", "premium"];

/**
 * Admin → Equipment & Add-ons (the owners' inventory of 2026-12-03, questions 155 and 156; one section for everything,
 * question 169, the owners' answer of 2026-12-08: "Let's manage all equipment, props, extra guests, and other add-ons
 * together in one section, with separate categories for easier organization"): every piece of equipment by its
 * category, then the other add-ons (extra guests, pets, props and the rest), each with its details, picture, number,
 * studio, days away, and the bookings that have it reserved. It was three pages: Equipment, Add-ons, and Props &
 * Resources, whose addresses lead here. Equipment is kept with the add-ons (`addons.category`), so it is booked,
 * priced and shared as they are.
 */
async function Equipment({ searchParams }: Pick<PageProps<"/admin/equipment">, "searchParams">) {
  await connection();
  await requireOwner("/admin/equipment");
  const db = await getDb();
  const now = new Date();
  const [catalog, all, reservations] = await Promise.all([loadCatalog(db), listAddons(db), upcomingReservations(db, now)]);
  const items = all.filter((addon) => addon.category !== null);
  // Extra guests, pets, props and the rest: the add-ons that are not equipment.
  const others = all.filter((addon) => addon.category === null);
  const pictures = await loadPictures(db, all.flatMap((item) => (item.mediaId ? [item.mediaId] : [])));
  const today = studioToday(now);
  const studioName = (id: string | null) => (id ? (catalog.studios.find((studio) => studio.id === id)?.name ?? "A studio taken off") : "Shared by all studios");

  const card = (item: AdminAddon) => {
    const picture = item.mediaId ? pictures.get(item.mediaId) : undefined;
    const upcoming = reservations.get(item.id) ?? [];
    const equipment = item.category !== null;
    // Included equipment has no number; an add-on has one when it is a thing in a limited number (a prop).
    const counted = equipment ? item.category !== "included" : item.stock !== null && item.stock !== undefined;
    const away = item.awayFrom && item.awayTo && item.awayTo >= today;
    return (
      <div className="admin-card prop-card" key={item.id} id={`item-${item.slug}`}>
        <div className="prop-card-main">
          <div className="prop-card-picture">
            {picture ? (
              <Image src={picture.url} width={picture.width} height={picture.height} alt={picture.alt} sizes="220px" />
            ) : (
              <div className="prop-card-none">
                {equipment ? "No picture yet: a placeholder is shown." : "No picture yet."} Upload your own photo to the media library, then choose it here.
              </div>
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
              <dd>
                {!equipment
                  ? formatCents(item.priceCents)
                  : item.category === "premium"
                    ? `${formatCents(item.priceCents)} per appointment`
                    : item.category === "complimentary"
                      ? "Complimentary"
                      : "Included"}
              </dd>
              {counted && (
                <>
                  <dt>How many you have</dt>
                  <dd>{item.stock}</dd>
                </>
              )}
              <dt>{equipment ? "Studio" : "Offered with"}</dt>
              <dd>{equipment || item.studioId ? studioName(item.studioId) : "Any booking"}</dd>
              {equipment ? (
                <>
                  <dt>Heading on the website</dt>
                  <dd>{item.groupName || CATEGORY_HEADINGS[item.category!]}</dd>
                </>
              ) : (
                <>
                  <dt>What it is for</dt>
                  <dd>{isAddonKind(item.kind) ? ADDON_KINDS[item.kind] : ADDON_KINDS.other}</dd>
                </>
              )}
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
              {equipment ? (
                <form action={duplicateEquipmentAction}>
                  <input type="hidden" name="addonId" value={item.id} />
                  <button type="submit" className="btn btn-outline btn-small">
                    Duplicate {item.name}
                  </button>
                </form>
              ) : (
                <Link href={`/admin/addons/${item.id}`} className="btn btn-outline btn-small">
                  Bookings with {item.name}
                </Link>
              )}
            </div>
            <details className="prop-edit">
              <summary>Edit {item.name}</summary>
              <form action={saveAddonAction}>
                <input type="hidden" name="back" value="/admin/equipment" />
                <input type="hidden" name="addonId" value={item.id} />
                <AddonFields id={item.slug} addon={item} studios={catalog.studios} equipment={equipment} />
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
    <AdminFrame active="/admin/equipment" title="Equipment & Add-ons" query={await searchParams}>
      <div className="admin-card">
        <p style={{ fontSize: ".9rem", marginBottom: 0 }}>
          All your equipment in one place. <strong>Included</strong> equipment comes with every booking of its studio (or of every studio).{" "}
          <strong>Complimentary</strong> and <strong>premium</strong> equipment is reserved by clients when they book, for free or for its price per
          appointment. Bookings at the same time in any studio share it, with {catalog.settings.equipmentTurnaroundMinutes} minutes of turnaround
          between them (<Link href="/admin/settings#booking">Settings</Link>). Clients see it on the booking page and the{" "}
          <Link href="/equipment">Equipment &amp; Add-ons</Link> page. See what is reserved on a day in the{" "}
          <Link href="/admin/equipment-calendar">Equipment calendar</Link>. <a href="#category-other">Guests, pets and other add-ons</a> are at
          the end: extra guests, a pet, props and the rest, chosen while booking. A change applies to new bookings; bookings already made keep the
          name and price they were made with.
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
      <section id="category-other" aria-labelledby="category-other-title">
        <h2 className="equipment-admin-heading" id="category-other-title">
          Guests, pets and other add-ons
        </h2>
        {others.length === 0 ? (
          <div className="admin-card">
            <p style={{ marginBottom: 0 }}>None yet.</p>
          </div>
        ) : (
          others.map(card)
        )}
        <div className="admin-card" id="new-addon">
          <h3>Add an add-on</h3>
          <p style={{ fontSize: ".875rem" }}>
            Leave &ldquo;How many you have&rdquo; empty for one with no limit (extra guests, a pet); give it for a thing in a limited number, such as one
            pair of angel wings: bookings at the same time share them. The Guest Information page uses &ldquo;What it is for&rdquo; to answer whether
            larger groups and pets can be booked.
          </p>
          <form action={saveAddonAction}>
            <input type="hidden" name="back" value="/admin/equipment" />
            <AddonFields id="new" studios={catalog.studios} />
            <button type="submit" className="btn btn-dark btn-small">
              Add add-on
            </button>
          </form>
        </div>
      </section>
    </AdminFrame>
  );
}
