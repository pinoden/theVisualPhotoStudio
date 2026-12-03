import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ChoosePictures } from "@/components/media/PictureChooser";
import { getDb } from "@/db/client";
import { EQUIPMENT_LIMITS, listEquipment } from "@/server/equipment";
import { loadPictures } from "@/server/media";
import { requireOwner } from "@/server/session";
import { AdminFrame, AdminLoading } from "../frame";
import {
  moveEquipmentDownAction,
  moveEquipmentUpAction,
  removeEquipmentAction,
  removeEquipmentPictureAction,
  saveEquipmentAction,
  setEquipmentPictureAction,
} from "./actions";

export const metadata: Metadata = { title: "Equipment", robots: { index: false } };

/**
 * The equipment that comes with every rental, for the Equipment & Add-ons page (the owners' Website Fixes of
 * 2026-12-01, item 1): add, change, order and remove items, each with a picture of the media library.
 */
export default function EquipmentAdminPage(props: PageProps<"/admin/equipment">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <Equipment searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Equipment({ searchParams }: Pick<PageProps<"/admin/equipment">, "searchParams">) {
  await connection();
  await requireOwner("/admin/equipment");
  const db = await getDb();
  const items = await listEquipment(db);
  const pictures = await loadPictures(db, items.flatMap((item) => (item.mediaId ? [item.mediaId] : [])));

  return (
    <AdminFrame active="/admin/equipment" title="Equipment" query={await searchParams}>
      <div className="admin-card">
        <p style={{ fontSize: ".9rem", marginBottom: 0 }}>
          What comes with every studio rental at no charge: lighting, modifiers, backdrops and the rest. Visitors see
          this list, in this order, under &ldquo;Complimentary Equipment&rdquo; on the{" "}
          <Link href="/equipment">Equipment &amp; Add-ons</Link> page. The paid add-ons below it come from{" "}
          <Link href="/admin/addons">Add-ons</Link>.
        </p>
      </div>

      <div className="admin-card" id="new-item">
        <h3>Add an item</h3>
        <form action={saveEquipmentAction}>
          <EquipmentFields id="new" />
          <button type="submit" className="btn btn-dark btn-small">
            Add the item
          </button>
        </form>
      </div>

      {items.length === 0 && (
        <div className="admin-card">
          <p>No items yet. The page shows only the paid add-ons.</p>
        </div>
      )}
      {items.map((item, index) => {
        const picture = item.mediaId ? pictures.get(item.mediaId) : undefined;
        const hidden = { id: item.id };
        return (
          <div className="admin-card prop-card" key={item.id} id={`item-${item.id}`}>
            <div className="prop-card-main">
              <div className="prop-card-picture">
                {picture ? (
                  <Image src={picture.url} width={picture.width} height={picture.height} alt={picture.alt} sizes="220px" />
                ) : (
                  <div className="prop-card-none">No picture yet.</div>
                )}
                <ChoosePictures label={picture ? `Choose another picture of ${item.name}` : `Choose a picture of ${item.name}`} action={setEquipmentPictureAction} fields={hidden} multiple={false} />
                {picture && (
                  <form action={removeEquipmentPictureAction}>
                    <input type="hidden" name="id" value={item.id} />
                    <button type="submit" className="btn btn-outline btn-small">
                      Take the picture of {item.name} away
                    </button>
                  </form>
                )}
              </div>
              <div className="prop-card-body">
                <h3>{item.name}</h3>
                <p className="prop-card-description">{item.description || "No description yet."}</p>
                <details className="prop-edit">
                  <summary>Edit {item.name}</summary>
                  <form action={saveEquipmentAction}>
                    <input type="hidden" name="id" value={item.id} />
                    <EquipmentFields id={item.id} name={item.name} description={item.description} />
                    <button type="submit" className="btn btn-dark btn-small">
                      Save {item.name}
                    </button>
                  </form>
                </details>
                <div className="equipment-order">
                  <form action={moveEquipmentUpAction}>
                    <input type="hidden" name="id" value={item.id} />
                    <button type="submit" className="btn btn-outline btn-small" disabled={index === 0} aria-label={`Move ${item.name} up`}>
                      ↑ Up
                    </button>
                  </form>
                  <form action={moveEquipmentDownAction}>
                    <input type="hidden" name="id" value={item.id} />
                    <button type="submit" className="btn btn-outline btn-small" disabled={index === items.length - 1} aria-label={`Move ${item.name} down`}>
                      ↓ Down
                    </button>
                  </form>
                  <form action={removeEquipmentAction}>
                    <input type="hidden" name="id" value={item.id} />
                    <button type="submit" className="btn btn-outline btn-small">
                      Remove {item.name}
                    </button>
                  </form>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </AdminFrame>
  );
}

function EquipmentFields({ id, name = "", description = "" }: { id: string; name?: string; description?: string }) {
  return (
    <>
      <div className="form-group">
        <label className="form-label" htmlFor={`equipment-${id}-name`}>
          Name
        </label>
        <input id={`equipment-${id}-name`} name="name" className="form-control" maxLength={EQUIPMENT_LIMITS.name} defaultValue={name} required />
      </div>
      <div className="form-group">
        <label className="form-label" htmlFor={`equipment-${id}-description`}>
          Description
        </label>
        <textarea id={`equipment-${id}-description`} name="description" className="form-control" rows={3} maxLength={EQUIPMENT_LIMITS.description} defaultValue={description} />
      </div>
    </>
  );
}
