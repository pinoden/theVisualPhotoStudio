import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db/client";
import { bundleName, bundleTables, priceTable, studioCombinationError } from "@/lib/catalog-view";
import { durationLabel, longDateLabel } from "@/lib/domain/time";
import { centsToInput, PRICE_FIELD } from "@/lib/parse";
import { loadCatalog } from "@/server/catalog";
import { requireOwner } from "@/server/session";
import { LONGEST_BOOKINGS } from "@/server/settings";
import { localDateOf } from "@/server/tz";
import { HOLIDAYS } from "@/lib/domain/holidays";
import { addBundleLengthAction, addDurationAction, holidaysAction, saveLengthsAction, saveBundlePricesAction, saveDiscountAction, savePricesAction, saveSalesTaxAction, specialDateAction } from "../actions";
import { AdminFrame, AdminLoading } from "../frame";
import { SalesCard } from "./sales-card";

export const metadata: Metadata = { title: "Prices", robots: { index: false } };

export default function PricesPage(props: PageProps<"/admin/prices">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <Prices searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Prices({ searchParams }: Pick<PageProps<"/admin/prices">, "searchParams">) {
  await connection();
  await requireOwner("/admin/prices");
  // Read fresh, not from the page cache: the owner must see what is stored.
  const catalog = await loadCatalog(await getDb());
  const today = localDateOf(new Date());
  const special = Object.entries(catalog.specialDates)
    .filter(([day]) => day >= today)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  // The studios that can be booked together: every two or more of them the booking screen takes, the fewest first.
  const tables = bundleTables(catalog, true);
  const bundles = catalog.studios
    .reduce<string[][]>((sets, studio) => [...sets, ...sets.map((set) => [...set, studio.id])], [[]])
    .filter((ids) => ids.length > 1 && !studioCombinationError(catalog.studios, ids))
    .map((ids) => ({ ids, name: bundleName(catalog, ids), prices: tables.find((table) => table.studioIds.length === ids.length && ids.every((id) => table.studioIds.includes(id)))?.prices ?? [] }))
    // As the Rates page lists them: the fewest studios first, then the cheapest; one without prices after those with.
    .sort((a, b) => a.ids.length - b.ids.length || (a.prices[0]?.priceCents ?? Infinity) - (b.prices[0]?.priceCents ?? Infinity));
  const query = await searchParams;
  const editingSale = typeof query.sale === "string" ? (catalog.sales.find((sale) => sale.id === query.sale) ?? null) : null;
  const between = catalog.settings.betweenLengthsMinutes;
  const longest = catalog.settings.longestBookingMinutes;

  return (
    <AdminFrame active="/admin/prices" title="Prices" query={query}>
      <div className="admin-card" id="how-prices-work">
        <h3>How prices work</h3>
        <p style={{ fontSize: ".875rem", margin: 0 }}>
          Each studio has a price for every duration it offers, once for Monday to Friday and once for Saturday and
          Sunday. Studios booked together have a price list of their own, further down, the same on every day. Clear a
          price to take that duration off the list.
        </p>
        <form action={saveLengthsAction} className="admin-form-row" style={{ marginTop: "1rem", marginBottom: 0 }}>
          <div className="form-group">
            <label className="form-label" htmlFor="between-lengths">
              Lengths besides the listed ones
            </label>
            <select id="between-lengths" name="betweenLengthsMinutes" className="form-control" defaultValue={between}>
              <option value={30}>Can be booked, every half hour</option>
              <option value={60}>Can be booked, every whole hour</option>
              <option value={0}>Cannot be booked: only the durations listed</option>
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="longest-booking">
              Every studio and bundle up to
            </label>
            <select id="longest-booking" name="longestBookingMinutes" className="form-control" defaultValue={longest}>
              {LONGEST_BOOKINGS.filter((minutes) => minutes > 0).map((minutes) => (
                <option key={minutes} value={minutes}>
                  {durationLabel(minutes)}
                </option>
              ))}
              <option value={0}>The longest duration each one lists</option>
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="shown-lengths">
              Shown before &ldquo;More&rdquo; (hours)
            </label>
            <input
              id="shown-lengths"
              name="shownLengths"
              className="form-control"
              defaultValue={catalog.settings.shownLengthsMinutes.map((minutes) => minutes / 60).join(", ")}
              aria-describedby="shown-lengths-help"
            />
          </div>
          <button type="submit" className="btn btn-dark btn-small">
            Save
          </button>
        </form>
        <p style={{ fontSize: ".8rem", margin: ".75rem 0 0" }}>
          A length you did not list is priced from the ones you did, and rounded to a whole dollar. Between two durations,
          between their prices: with 2 hours at $230 and 3 hours at $320, 2.5 hours costs $275. Past the longest duration
          listed, the price goes on rising as it rose between the last two: with 4 hours at $400 and 5 hours at $490, 6
          hours costs $580. Nothing is shorter than the shortest duration listed. A duration you list always costs what you
          typed.
        </p>
        <p id="shown-lengths-help" style={{ fontSize: ".8rem", margin: ".5rem 0 0" }}>
          The booking screen shows the lengths above as buttons, those a studio or bundle can be booked for, and every
          other length behind &ldquo;More&rdquo;.
        </p>
        <p style={{ fontSize: ".8rem", margin: ".5rem 0 0" }}>
          With &ldquo;every whole hour&rdquo;, a duration you listed that is not a whole hour, such as 1.5 hours, is not
          offered or shown on the website. Its price stays in the list below, and comes back with &ldquo;every half
          hour&rdquo;.
        </p>
      </div>

      <SalesCard sales={catalog.sales} catalog={catalog} today={today} editing={editingSale} />

      <div className="admin-card" id="sales-tax-card">
        <h3>Sales tax</h3>
        <p style={{ fontSize: ".875rem" }}>
          Every price on the website is shown without tax. With a rate here, the tax is added as a line of its own on
          the booking screen, on the booking and on its receipt, and the client pays the total with it.
        </p>
        <form action={saveSalesTaxAction}>
          <div className="admin-form-row" style={{ marginBottom: ".75rem" }}>
            <div className="form-group">
              <label className="form-label" htmlFor="sales-tax">
                Sales tax (%)
              </label>
              <input
                id="sales-tax"
                name="salesTaxPercent"
                className="form-control"
                inputMode="decimal"
                pattern="\d{1,2}(\.\d{1,2})?"
                title="A percentage with at most two decimals, such as 6.5. 0 charges none."
                required
                defaultValue={catalog.settings.salesTaxBasisPoints / 100}
                aria-describedby="sales-tax-help"
              />
            </div>
          </div>
          <fieldset style={{ border: 0, padding: 0, margin: "0 0 .75rem" }}>
            <legend className="form-label">Charged on</legend>
            <label style={{ display: "block", marginBottom: ".4rem", fontSize: ".9rem" }}>
              <input type="checkbox" name="taxStudioTime" defaultChecked={catalog.settings.taxStudioTime} /> Studio time
            </label>
            <label style={{ display: "block", marginBottom: ".4rem", fontSize: ".9rem" }}>
              <input type="checkbox" name="taxSessions" defaultChecked={catalog.settings.taxSessions} /> Photography and content
              creation sessions
            </label>
            <label style={{ display: "block", marginBottom: ".4rem", fontSize: ".9rem" }}>
              <input type="checkbox" name="taxAddons" defaultChecked={catalog.settings.taxAddons} /> Add-ons, extra guests and
              fees chosen with the booking
            </label>
          </fieldset>
          <button type="submit" className="btn btn-dark btn-small">
            Save
          </button>
        </form>
        <p id="sales-tax-help" style={{ fontSize: ".8rem", margin: ".75rem 0 0" }}>
          0 charges no tax and shows no tax line. The tax is worked out on the price after a discount code, a free hour
          or membership hours, and rounded to a cent. A reschedule code and studio credit pay the total, tax included. A
          booking keeps the rate it was made at: a change here applies to bookings made afterwards. Not taxed by the
          website: memberships, extra charges added after a visit, and the fee for a further reschedule.
        </p>
      </div>

      {catalog.studios.map((studio) => (
        <div className="admin-card" key={studio.id}>
          <h3>{studio.name}</h3>
          <form action={savePricesAction}>
            <input type="hidden" name="studioId" value={studio.id} />
            <div className="data-table-wrap">
            <table className="data-table" style={{ maxWidth: 520 }}>
              <thead>
                <tr>
                  <th>Duration</th>
                  <th>Mon-Fri ($)</th>
                  <th>Sat-Sun ($)</th>
                </tr>
              </thead>
              <tbody>
                {priceTable(catalog, studio.id, true).map((row) => (
                  <tr key={row.durationMinutes}>
                    <td>{durationLabel(row.durationMinutes)}</td>
                    <td>
                      <input
                        name={`price:weekday:${row.durationMinutes}`}
                        className="price-input"
                        {...PRICE_FIELD}
                        aria-label={`${studio.name} ${durationLabel(row.durationMinutes)} weekday price`}
                        defaultValue={row.weekdayCents === null ? "" : centsToInput(row.weekdayCents)}
                      />
                    </td>
                    <td>
                      <input
                        name={`price:weekend:${row.durationMinutes}`}
                        className="price-input"
                        {...PRICE_FIELD}
                        aria-label={`${studio.name} ${durationLabel(row.durationMinutes)} weekend price`}
                        defaultValue={row.weekendCents === null ? "" : centsToInput(row.weekendCents)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            <button type="submit" className="btn btn-dark btn-small" style={{ marginTop: "1rem" }}>
              Save {studio.name} prices
            </button>
          </form>

          <form action={addDurationAction} className="admin-form-row" style={{ marginTop: "1.5rem", marginBottom: 0 }}>
            <input type="hidden" name="studioId" value={studio.id} />
            <div className="form-group">
              <label className="form-label" htmlFor={`minutes-${studio.id}`}>
                Add a duration (minutes)
              </label>
              <input id={`minutes-${studio.id}`} name="minutes" className="form-control" type="number" min={15} max={1440} step={15} placeholder="360" required />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor={`weekday-${studio.id}`}>
                Mon-Fri ($)
              </label>
              <input id={`weekday-${studio.id}`} name="weekday" className="form-control" {...PRICE_FIELD} required />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor={`weekend-${studio.id}`}>
                Sat-Sun ($)
              </label>
              <input id={`weekend-${studio.id}`} name="weekend" className="form-control" {...PRICE_FIELD} placeholder="same" />
            </div>
            <button type="submit" className="btn btn-outline btn-small">
              Add
            </button>
          </form>
        </div>
      ))}

      {bundles.map((bundle) => (
        <div className="admin-card" key={bundle.ids.join("+")}>
          <h3>{bundle.name}</h3>
          <p style={{ fontSize: ".875rem" }}>
            {bundle.ids.map((id) => catalog.studios.find((studio) => studio.id === id)?.name).join(" + ")}, booked together.{" "}
            {bundle.prices.length > 0
              ? "One price for each duration, the same on every day of the week."
              : "No prices of their own yet: together they cost each studio's own price, less the discount below. Add a duration to give them a price list."}
          </p>
          {bundle.prices.length > 0 && (
            <form action={saveBundlePricesAction}>
              <input type="hidden" name="studioIds" value={bundle.ids.join(",")} />
              <div className="data-table-wrap">
                <table className="data-table" style={{ maxWidth: 360 }}>
                  <thead>
                    <tr>
                      <th>Duration</th>
                      <th>Price ($)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bundle.prices.map((row) => (
                      <tr key={row.durationMinutes}>
                        <td>{durationLabel(row.durationMinutes)}</td>
                        <td>
                          <input
                            name={`price:${row.durationMinutes}`}
                            className="price-input"
                            {...PRICE_FIELD}
                            aria-label={`${bundle.name} ${durationLabel(row.durationMinutes)} price`}
                            defaultValue={centsToInput(row.priceCents)}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button type="submit" className="btn btn-dark btn-small" style={{ marginTop: "1rem" }}>
                Save {bundle.name} prices
              </button>
            </form>
          )}
          <form action={addBundleLengthAction} className="admin-form-row" style={{ marginTop: "1.5rem", marginBottom: 0 }}>
            <input type="hidden" name="studioIds" value={bundle.ids.join(",")} />
            <div className="form-group">
              <label className="form-label" htmlFor={`minutes-${bundle.ids.join("-")}`}>
                Add a duration (minutes)
              </label>
              <input id={`minutes-${bundle.ids.join("-")}`} name="minutes" className="form-control" type="number" min={15} max={1440} step={15} placeholder="360" required />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor={`price-${bundle.ids.join("-")}`}>
                Price ($)
              </label>
              <input id={`price-${bundle.ids.join("-")}`} name="price" className="form-control" {...PRICE_FIELD} required />
            </div>
            <button type="submit" className="btn btn-outline btn-small">
              Add
            </button>
          </form>
        </div>
      ))}

      <div className="admin-card">
        <h3>Studios together without prices of their own</h3>
        <p style={{ fontSize: ".875rem" }}>
          Taken off the studios&rsquo; own prices when studios are booked together that have no price list above.
          {bundles.length > 0 && bundles.every((bundle) => bundle.prices.length > 0) ? " Every bundle has one now, so this is not used." : ""}
        </p>
        <form action={saveDiscountAction} className="admin-form-row" style={{ marginBottom: 0 }}>
          <div className="form-group">
            <label className="form-label" htmlFor="discount-two">
              2 studios (% off)
            </label>
            <input
              id="discount-two"
              name="two"
              className="form-control"
              type="number"
              min={0}
              max={100}
              step={1}
              defaultValue={catalog.settings.multiStudioPercent[2] ?? 0}
              required
            />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="discount-three">
              3 or more (% off)
            </label>
            <input
              id="discount-three"
              name="three"
              className="form-control"
              type="number"
              min={0}
              max={100}
              step={1}
              defaultValue={catalog.settings.multiStudioPercent[3] ?? 0}
              required
            />
          </div>
          <button type="submit" className="btn btn-dark btn-small">
            Save discount
          </button>
        </form>
      </div>

      <div className="admin-card" id="holidays">
        <h3>Holidays</h3>
        <p style={{ fontSize: ".875rem" }}>
          The days a sale &ldquo;on weekends and holidays&rdquo; is for too, and a sale &ldquo;on weekdays&rdquo; is not. Tick the holidays the studio keeps,
          and add days of your own. A holiday is its own day: Independence Day on a Saturday is that Saturday. To charge weekend prices on a holiday, add it
          under &ldquo;Holidays and special dates&rdquo; below.
        </p>
        <form action={holidaysAction}>
          <fieldset className="admin-fieldset holiday-list">
            <legend className="form-label">The holidays, with this year&rsquo;s or next year&rsquo;s day</legend>
            {HOLIDAYS.map((holiday) => {
              const year = Number(today.slice(0, 4));
              const next = holiday.on(year) >= today ? holiday.on(year) : holiday.on(year + 1);
              return (
                <label key={holiday.id} className="holiday-option">
                  <input type="checkbox" name="holiday" value={holiday.id} defaultChecked={catalog.settings.holidays.includes(holiday.id)} />
                  <span>
                    {holiday.name}
                    <span className="holiday-date">{longDateLabel(next)}</span>
                  </span>
                </label>
              );
            })}
          </fieldset>
          <button type="submit" name="intent" value="save" className="btn btn-dark btn-small">
            Save the holidays
          </button>
        </form>
        <form action={holidaysAction} className="admin-form-row" style={{ marginTop: "1rem" }}>
          <input type="hidden" name="intent" value="add" />
          <div className="form-group">
            <label className="form-label" htmlFor="own-holiday-day">
              A day of your own
            </label>
            <input id="own-holiday-day" name="day" type="date" className="form-control" required />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="own-holiday-name">
              Its name
            </label>
            <input id="own-holiday-name" name="name" className="form-control" maxLength={60} required />
          </div>
          <button type="submit" className="btn btn-dark btn-small">
            Add the day
          </button>
        </form>
        {catalog.settings.ownHolidays.map((day) => (
          <form action={holidaysAction} key={day.day} className="chip">
            <input type="hidden" name="intent" value="remove" />
            <input type="hidden" name="day" value={day.day} />
            {longDateLabel(day.day)}: {day.name}
            <button type="submit" aria-label={`Take off ${day.name}, ${longDateLabel(day.day)}`}>
              ×
            </button>
          </form>
        ))}
      </div>

      <div className="admin-card" id="special-dates">
        <h3>Holidays and special dates</h3>
        <p style={{ fontSize: ".875rem" }}>Charge weekend prices on a weekday (a holiday), or weekday prices on a weekend day.</p>
        <form action={specialDateAction} className="admin-form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="special-day">
              Date
            </label>
            <input id="special-day" name="day" type="date" className="form-control" min={today} required />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="special-type">
              Price as
            </label>
            <select id="special-type" name="dayType" className="form-control" defaultValue="weekend">
              <option value="weekend">Weekend</option>
              <option value="weekday">Weekday</option>
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="special-note">
              Note
            </label>
            <input id="special-note" name="note" className="form-control" maxLength={200} />
          </div>
          <button type="submit" className="btn btn-dark btn-small">
            Save
          </button>
        </form>
        {special.map(([day, dayType]) => (
          <form action={specialDateAction} key={day} className="chip">
            <input type="hidden" name="day" value={day} />
            <input type="hidden" name="dayType" value="clear" />
            {longDateLabel(day)}: {dayType} prices
            <button type="submit" aria-label={`Clear ${longDateLabel(day)}`}>
              ×
            </button>
          </form>
        ))}
      </div>
    </AdminFrame>
  );
}
