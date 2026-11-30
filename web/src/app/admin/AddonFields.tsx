import { ADDON_KINDS } from "@/lib/addon-kinds";
import { centsToInput, PRICE_FIELD } from "@/lib/parse";
import type { AdminAddon } from "@/server/admin";
import type { CatalogStudio } from "@/server/catalog";

/** The fields of one add-on. `id` keeps the field ids on the page apart: the add-on's slug, or "new". */
export function AddonFields({ id, addon, studios, prop = false }: { id: string; addon?: AdminAddon; studios: CatalogStudio[]; prop?: boolean }) {
  return (
    <>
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
            Price ($)
          </label>
          <input
            id={`addon-${id}-price`}
            name="price"
            className="form-control price-input"
            {...PRICE_FIELD}
            defaultValue={addon ? centsToInput(addon.priceCents) : ""}
            required
          />
        </div>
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
        <div className="form-group">
          <label className="form-label" htmlFor={`addon-${id}-studio`}>
            Offered with
          </label>
          <select id={`addon-${id}-studio`} name="studioId" className="form-control" defaultValue={addon?.studioId ?? ""}>
            <option value="">Any booking</option>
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
            How many there are
          </label>
          <input
            id={`addon-${id}-stock`}
            name="stock"
            type="number"
            min={1}
            max={100}
            step={1}
            className="form-control stock-input"
            defaultValue={addon?.stock ?? (prop ? 1 : "")}
            required={prop}
            aria-describedby={`addon-${id}-stock-hint`}
          />
        </div>
      </div>
      <p className="avail-hint addon-stock-hint" id={`addon-${id}-stock-hint`}>
        {prop
          ? "How many there are: bookings at the same time share them, and none can add it once all are reserved."
          : "How many there are: for a prop in a limited number, such as one pair of angel wings, bookings at the same time share them. Empty: no limit."}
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
