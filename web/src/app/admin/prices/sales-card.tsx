import Link from "next/link";
import { formatCents } from "@/lib/domain/pricing";
import { bookableOn, saleCodesWords, salePriceCents, saleWords, SALE_DAYS, SALE_DAYS_WORDS, SALE_PERCENT_MAX, type Sale } from "@/lib/domain/sale";
import { longDateLabel, type IsoDate } from "@/lib/domain/time";
import type { Catalog } from "@/server/catalog";
import { saleAction, saveSaleAction } from "../actions";

/** "On now", "Starts Friday, November 27, 2026", "Ended Saturday, November 28, 2026". */
function saleStatus(sale: Sale, today: IsoDate): string {
  if (bookableOn(sale, today)) return "On now";
  return sale.bookFrom > today ? `Starts ${longDateLabel(sale.bookFrom)}` : `Ended ${longDateLabel(sale.bookUntil)}`;
}

/**
 * Sales (the owner, 2026-11-27; question 87 in ProjectLibrary.md): the studios' prices lowered for some days, by the
 * owners, with no deployment. On the Rates page, the studios' pages and the booking screen the usual price is crossed
 * out beside the sale's. The card lists the sales, newest first, and adds or changes one.
 */
export function SalesCard({ sales, catalog, today, editing }: { sales: Sale[]; catalog: Pick<Catalog, "studios" | "rules">; today: IsoDate; editing: Sale | null }) {
  // What an hour costs today, for the example under the form: the first studio's weekday hour.
  const example = catalog.rules.find((rule) => rule.studioId === catalog.studios[0]?.id && rule.dayType === "weekday" && rule.durationMinutes === 60 && !rule.between);
  const shown = sales.filter((sale) => sale.bookUntil >= today || sale.id === editing?.id).concat(sales.filter((sale) => sale.bookUntil < today && sale.id !== editing?.id).slice(0, 5));
  return (
    <>
      <div className="admin-card" id="sales">
        <h3>Sales</h3>
        <p style={{ fontSize: ".875rem" }}>
          Lower studio prices for certain days, like a Black Friday weekend or a slow week. During a sale, the Rates page, studio pages and booking page
          show the regular price crossed out next to the sale price. Sales start and end automatically at midnight. Photography and content sessions,
          add-ons and memberships aren&rsquo;t included.
        </p>
        {shown.length === 0 ? (
          <p>No sales yet.</p>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Sale</th>
                  <th>What clients read</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {shown.map((sale) => (
                  <tr key={sale.id}>
                    <td>{sale.name}</td>
                    <td>
                      {saleWords(sale, catalog.studios)}.{saleCodesWords(sale)} Booked from {longDateLabel(sale.bookFrom)}.
                    </td>
                    <td>{saleStatus(sale, today)}</td>
                    <td>
                      <form action={saleAction} className="forms-row-actions">
                        <input type="hidden" name="id" value={sale.id} />
                        <Link href={`/admin/prices?sale=${sale.id}#sale-form`} className="btn btn-outline btn-small">
                          Edit
                        </Link>
                        {bookableOn(sale, today) && (
                          <button type="submit" name="intent" value="end" className="btn btn-outline btn-small" aria-label={`End now: ${sale.name}`}>
                            End now
                          </button>
                        )}
                        <button type="submit" name="intent" value="delete" className="btn btn-outline btn-small" aria-label={`Delete: ${sale.name}`}>
                          Delete
                        </button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="avail-hint">Bookings keep the price they were made at, even if the sale ends, changes or is deleted.</p>
      </div>

      {/* A form of its own for each sale changed: one already on screen keeps what its fields held, not their new defaults. */}
      <form action={saveSaleAction} className="admin-card" id="sale-form" key={`sale-${editing?.id ?? "new"}`}>
        <h3>{editing ? `Change ${editing.name}` : "Add a sale"}</h3>
        {editing && <input type="hidden" name="id" value={editing.id} />}
        <div className="admin-form-row">
          <div className="form-group" style={{ flex: "2 1 14rem" }}>
            <label className="form-label" htmlFor="sale-name">
              Name (shown to clients)
            </label>
            <input id="sale-name" name="name" className="form-control" maxLength={60} defaultValue={editing?.name ?? ""} placeholder="Black Friday" required />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="sale-percent">
              Percent off
            </label>
            <input id="sale-percent" name="percent" className="form-control" inputMode="numeric" pattern="[0-9]{1,2}" maxLength={2} defaultValue={editing?.percent ?? ""} required />
          </div>
        </div>
        {example && (
          <p className="avail-hint">
            Sale prices are rounded to whole dollars. Example, {catalog.studios[0].name} weekday hour ({formatCents(example.priceCents)}): {[10, 15, 17, 20, 25].map((percent) => `${percent}% off = ${formatCents(salePriceCents(example.priceCents, percent))}`).join(", ")}. Up to {SALE_PERCENT_MAX}%.
          </p>
        )}
        <fieldset className="admin-fieldset">
          <legend className="form-label">Studios on sale</legend>
          {catalog.studios.map((studio) => (
            <label key={studio.id} className="avail-check">
              <input type="checkbox" name="studio" value={studio.id} defaultChecked={editing?.studioIds.includes(studio.id) ?? false} /> {studio.name}
            </label>
          ))}
          <p className="avail-hint">None checked = all studios. Bundles are on sale when all of their studios are.</p>
          <div className="form-group" style={{ margin: ".75rem 0 0" }}>
            <label className="form-label" htmlFor="sale-days">
              Applies on
            </label>
            <select id="sale-days" name="days" className="form-control" defaultValue={editing?.days ?? "any"} aria-describedby="sale-days-help">
              {SALE_DAYS.map((days) => (
                <option key={days} value={days}>
                  {SALE_DAYS_WORDS[days].choice}
                </option>
              ))}
            </select>
          </div>
          <p className="avail-hint" id="sale-days-help">
            Holidays are the ones checked under &ldquo;Holidays&rdquo; below. On the Rates page, weekday sales lower weekday prices and weekend sales lower weekend
            prices. Bundle prices (the same every day) show a sale there only if it applies every day, but are always discounted at checkout.
          </p>
        </fieldset>
        <div className="admin-form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="sale-book-from">
              Booked from
            </label>
            <input id="sale-book-from" name="bookFrom" type="date" className="form-control" defaultValue={editing?.bookFrom ?? today} required />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="sale-book-until">
              Booked until (last day)
            </label>
            <input id="sale-book-until" name="bookUntil" type="date" className="form-control" defaultValue={editing?.bookUntil ?? today} required />
          </div>
        </div>
        <p className="avail-hint">When clients can book at the sale price, for any studio date.</p>
        <div className="admin-form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="sale-visit-from">
              Studio dates from (optional)
            </label>
            <input id="sale-visit-from" name="visitFrom" type="date" className="form-control" defaultValue={editing?.visitFrom ?? ""} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="sale-visit-until">
              Studio dates until (optional)
            </label>
            <input id="sale-visit-until" name="visitUntil" type="date" className="form-control" defaultValue={editing?.visitUntil ?? ""} />
          </div>
        </div>
        <p className="avail-hint">Limit the sale to studio time on certain dates, such as this weekend or until Christmas. Leave empty for any date.</p>
        <label className="avail-check">
          <input type="checkbox" name="withCodes" defaultChecked={editing?.withCodes ?? false} /> Allow discount codes on top of this sale
        </label>
        <p className="avail-hint">
          If unchecked, clients get either the sale price or their code&rsquo;s discount, whichever is lower, never both. Unused codes stay valid. This applies to
          discount codes (percent off or free hour). Studio credit, reschedule codes and membership hours count as payment and can always be used.
        </p>
        <div className="avail-actions">
          <button type="submit" className="btn btn-dark btn-small">
            {editing ? "Save sale" : "Add sale"}
          </button>
          {editing && (
            <Link href="/admin/prices#sales" className="btn btn-outline btn-small">
              Cancel
            </Link>
          )}
        </div>
      </form>
    </>
  );
}
