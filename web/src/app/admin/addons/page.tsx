import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ChoosePictures } from "@/components/media/PictureChooser";
import { getDb } from "@/db/client";
import { listAddons } from "@/server/admin";
import { loadCatalog } from "@/server/catalog";
import { loadPictures } from "@/server/media";
import { requireOwner } from "@/server/session";
import { offerAddonAgainAction, saveAddonAction, stopOfferingAddonAction } from "../actions";
import { AddonFields } from "../AddonFields";
import { removeAddonPictureAction, setAddonPictureAction } from "./actions";
import { AdminFrame, AdminLoading } from "../frame";

export const metadata: Metadata = {
  title: "Add-ons",
  robots: { index: false },
};

/**
 * The add-ons clients choose while booking, on a page of their own above Studios in the menu (the owners' Website
 * Fixes of 2026-12-01, item 2: "we will be updating add-ons more frequently than studio settings"). They were the
 * last card of Studios & add-ons. Props, the add-ons in a limited number, also have Props & Resources.
 */
export default function AddonsAdminPage(props: PageProps<"/admin/addons">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <Addons searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Addons({ searchParams }: Pick<PageProps<"/admin/addons">, "searchParams">) {
  await connection();
  await requireOwner("/admin/addons");
  const db = await getDb();
  const [catalog, everything] = await Promise.all([loadCatalog(db), listAddons(db)]);
  // Equipment has its own page (Admin → Equipment, questions 155 and 156).
  const addons = everything.filter((addon) => addon.category === null);
  const pictures = await loadPictures(
    db,
    addons.flatMap((addon) => (addon.mediaId ? [addon.mediaId] : [])),
  );

  return (
    <AdminFrame active="/admin/addons" title="Add-ons" query={await searchParams}>
      <div className="admin-card" id="addons">
        <h3>Add-ons</h3>
        <p style={{ fontSize: ".875rem" }}>
          Extras a customer can add while booking, once per booking, each with a picture for the booking page and the Equipment &amp; Add-ons page. A
          change applies to new bookings; bookings already made keep the name and price they were made with. The Guest Information page uses
          &ldquo;What it is for&rdquo; to answer whether larger groups and pets can be booked.
        </p>
        {addons.map((addon) => {
          const picture = addon.mediaId ? pictures.get(addon.mediaId) : undefined;
          return (
            <div
              key={addon.id}
              id={`addon-${addon.slug}`}
              className="addon-admin"
              style={{
                borderTop: "1px solid var(--color-border)",
                paddingTop: "1rem",
                marginTop: "1rem",
              }}
            >
              <form action={saveAddonAction}>
                <input type="hidden" name="addonId" value={addon.id} />
                {!addon.active && (
                  <p className="field-error" style={{ margin: "0 0 .75rem" }}>
                    Not offered at the moment.
                  </p>
                )}
                <AddonFields id={addon.slug} addon={addon} studios={catalog.studios} />
                <div style={{ display: "flex", gap: ".75rem", flexWrap: "wrap" }}>
                  <button type="submit" className="btn btn-dark btn-small">
                    Save {addon.name}
                  </button>
                  <button
                    type="submit"
                    formAction={addon.active ? stopOfferingAddonAction : offerAddonAgainAction}
                    className="btn btn-outline btn-small"
                  >
                    {addon.active ? `Stop offering ${addon.name}` : `Offer ${addon.name} again`}
                  </button>
                </div>
              </form>
              {/* Its picture, for the booking page and the Equipment & Add-ons page, and the bookings that have it (the
              owners' Website Fixes of 2026-12-01, items 1 and 3). */}
              <div className="addon-admin-extra">
                {picture ? (
                  <Image
                    src={picture.url}
                    width={picture.width}
                    height={picture.height}
                    alt={picture.alt}
                    sizes="96px"
                    className="addon-admin-picture"
                  />
                ) : (
                  <span className="addon-admin-none">No picture yet.</span>
                )}
                <ChoosePictures
                  label={picture ? `Choose another picture of ${addon.name}` : `Choose a picture of ${addon.name}`}
                  action={setAddonPictureAction}
                  fields={{ addonId: addon.id, slug: addon.slug }}
                  multiple={false}
                />
                {picture && (
                  <form action={removeAddonPictureAction}>
                    <input type="hidden" name="addonId" value={addon.id} />
                    <input type="hidden" name="slug" value={addon.slug} />
                    <button type="submit" className="btn btn-outline btn-small">
                      Take the picture of {addon.name} away
                    </button>
                  </form>
                )}
                <Link href={`/admin/addons/${addon.id}`} className="btn btn-outline btn-small">
                  Bookings with {addon.name}
                </Link>
              </div>
            </div>
          );
        })}

        <form
          action={saveAddonAction}
          style={{
            borderTop: "1px solid var(--color-border)",
            paddingTop: "1rem",
            marginTop: "1rem",
          }}
        >
          <h3>Add an add-on</h3>
          <AddonFields id="new" studios={catalog.studios} />
          <button type="submit" className="btn btn-dark btn-small">
            Add add-on
          </button>
        </form>
      </div>
    </AdminFrame>
  );
}
