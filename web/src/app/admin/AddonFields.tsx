import { ADDON_KINDS } from "@/lib/addon-kinds";
import { EQUIPMENT_CATEGORIES } from "@/lib/equipment";
import { centsToInput, PRICE_FIELD } from "@/lib/parse";
import type { AdminAddon } from "@/server/admin";
import type { CatalogStudio } from "@/server/catalog";

/**
 * The fields of one add-on. `id` keeps the field ids on the page apart: the add-on's slug, or "new". With `equipment`, a
 * piece of equipment (Admin → Equipment): its category, brand and model, dimensions and heading on the website, and no
 * "What it is for".
 */
export function AddonFields({ id, addon, studios, prop = false, equipment = false }: { id: string; addon?: AdminAddon; studios: CatalogStudio[]; prop?: boolean; equipment?: boolean }) {
  return (
    <>
      {equipment && (
        <div className="admin-form-row">
          <div className="form-group">
            <label className="form-label" htmlFor={`addon-${id}-category`}>
              Category
            </label>
            <select id={`addon-${id}-category`} name="category" className="form-control" defaultValue={addon?.category ?? "premium"}>
              {Object.entries(EQUIPMENT_CATEGORIES).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor={`addon-${id}-brand`}>
              Brand and model
            </label>
            <input id={`addon-${id}-brand`} name="brandModel" className="form-control" maxLength={80} defaultValue={addon?.brandModel ?? ""} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor={`addon-${id}-dimensions`}>
              Dimensions
            </label>
            <input id={`addon-${id}-dimensions`} name="dimensions" className="form-control" maxLength={80} defaultValue={addon?.dimensions ?? ""} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor={`addon-${id}-group`}>
              Heading on the website
            </label>
            <input
              id={`addon-${id}-group`}
              name="groupName"
              className="form-control"
              maxLength={80}
              defaultValue={addon?.groupName ?? ""}
              placeholder="Premium Lighting"
              aria-describedby={`addon-${id}-group-hint`}
            />
          </div>
        </div>
      )}
      {equipment && (
        <p className="avail-hint" id={`addon-${id}-group-hint`}>
          Included equipment comes with every booking of its studio: it has no price or number. Complimentary equipment is
          free. Items with the same heading are listed together on the Equipment &amp; Add-ons page; leave it empty to list
          an item under its category.
        </p>
      )}
      <div className="admin-form-row">
        <div className="form-group" style={{ flex: "2 1 14rem" }}>
          <label className="form-label" htmlFor={`addon-${id}-name`}>
            Name
          </label>
          <input
            id={`addon-${id}-name`}
            name="name"
            className="form-control"
            maxLength={80}
            defaultValue={addon?.name ?? ""}
            required
          />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor={`addon-${id}-price`}>
            {equipment ? "Price per appointment ($)" : "Price ($)"}
          </label>
          <input
            id={`addon-${id}-price`}
            name="price"
            className="form-control price-input"
            {...PRICE_FIELD}
            defaultValue={addon ? centsToInput(addon.priceCents) : equipment ? "0" : ""}
            required
          />
        </div>
        {!equipment && (
        <div className="form-group">
          <label className="form-label" htmlFor={`addon-${id}-kind`}>
            What it is for
          </label>
          <select id={`addon-${id}-kind`} name="kind" className="form-control" defaultValue={addon?.kind ?? "other"}>
            {Object.entries(ADDON_KINDS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        )}
        <div className="form-group">
          <label className="form-label" htmlFor={`addon-${id}-studio`}>
            {equipment ? "Studio" : "Offered with"}
          </label>
          <select id={`addon-${id}-studio`} name="studioId" className="form-control" defaultValue={addon?.studioId ?? ""}>
            <option value="">{equipment ? "Shared by all studios" : "Any booking"}</option>
            {studios.map((studio) => (
              <option key={studio.id} value={studio.id}>
                {studio.name} only
              </option>
            ))}
          </select>
        </div>
        {/* In the same row as the others, of their height (the owners' Website Fixes of 2026-11-30, item 14: "make the
            text boxes consistent in width and height"). */}
        <div className="form-group">
          <label className="form-label" htmlFor={`addon-${id}-stock`}>
            How many you have
          </label>
          <input
            id={`addon-${id}-stock`}
            name="stock"
            type="number"
            min={1}
            max={100}
            step={1}
            className="form-control stock-input"
            defaultValue={addon?.stock ?? (prop || equipment ? 1 : "")}
            required={prop}
            aria-describedby={`addon-${id}-stock-hint`}
          />
        </div>
      </div>
      <p className="avail-hint addon-stock-hint" id={`addon-${id}-stock-hint`}>
        {equipment
          ? "Bookings at the same time, in any studio, share them, with the turnaround between them (Settings). Not counted for included equipment."
          : prop
          ? "Bookings at the same time share them. Once all are reserved, no one else can add it."
          : "For a limited prop, such as one pair of angel wings: bookings at the same time share them. Leave empty for no limit."}
      </p>
      <div className="admin-form-row">
        <div className="form-group" style={{ flex: "1 1 100%" }}>
          <label className="form-label" htmlFor={`addon-${id}-description`}>
            Description
          </label>
          <input
            id={`addon-${id}-description`}
            name="description"
            className="form-control"
            maxLength={300}
            defaultValue={addon?.description ?? ""}
          />
        </div>
      </div>
    </>
  );
}
