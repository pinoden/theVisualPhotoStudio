import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db/client";
import { adminPriceRows, bundleCalculatedRows, bundleName, bundleTables, studioCombinationError } from "@/lib/catalog-view";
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
          Each studio has a price for each length, one for weekdays (Monday to Friday) and one for weekends. Studio
          bundles have their own price list below, the same every day. Clear a price to remove that length.
        </p>
        <form action={saveLengthsAction} className="admin-form-row" style={{ marginTop: "1rem", marginBottom: 0 }}>
          <div className="form-group">
            <label className="form-label" htmlFor="between-lengths">
              Other lengths
            </label>
            <select id="between-lengths" name="betweenLengthsMinutes" className="form-control" defaultValue={between}>
              <option value={30}>Allowed, in half hours</option>
              <option value={60}>Allowed, in whole hours</option>
              <option value={0}>Not allowed (listed lengths only)</option>
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="longest-booking">
              Longest booking
            </label>
            <select id="longest-booking" name="longestBookingMinutes" className="form-control" defaultValue={longest}>
              {LONGEST_BOOKINGS.filter((minutes) => minutes > 0).map((minutes) => (
                <option key={minutes} value={minutes}>
                  {durationLabel(minutes)}
                </option>
              ))}
              <option value={0}>Longest listed length</option>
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
          Lengths marked &ldquo;calculated&rdquo; in the price lists below show their price in gray. Type a price to set it
          yourself, or leave it empty to keep the calculated one.
        </p>
        <p style={{ fontSize: ".8rem", margin: ".5rem 0 0" }}>
          Unlisted lengths are priced from the listed ones and rounded to the dollar. Between two lengths, the price is in
          between: with 2 hours at $230 and 3 hours at $320, 2.5 hours is $275. Beyond the longest, it keeps rising at the
          same rate: with 4 hours at $400 and 5 hours at $490, 6 hours is $580. Bookings can&rsquo;t be shorter than the
          shortest listed length. Listed lengths always cost exactly what you entered.
        </p>
        <p id="shown-lengths-help" style={{ fontSize: ".8rem", margin: ".5rem 0 0" }}>
          These lengths appear as buttons on the booking page. Other lengths are under &ldquo;More&rdquo;.
        </p>
        <p style={{ fontSize: ".8rem", margin: ".5rem 0 0" }}>
          With &ldquo;in whole hours&rdquo;, listed lengths like 1.5 hours are hidden on the website. Their prices stay
          below and come back with &ldquo;in half hours&rdquo;.
        </p>
      </div>

      <SalesCard sales={catalog.sales} catalog={catalog} today={today} editing={editingSale} />

      <div className="admin-card" id="sales-tax-card">
        <h3>Sales tax</h3>
        <p style={{ fontSize: ".875rem" }}>
          Website prices are shown before tax. If you set a rate, tax is added as a separate line at checkout, on the
          booking and on the receipt.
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
                title="A percentage with up to two decimals, such as 6.5. Use 0 for no tax."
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
              <input type="checkbox" name="taxAddons" defaultChecked={catalog.settings.taxAddons} /> Add-ons and booking fees
            </label>
            <label style={{ display: "block", marginBottom: ".4rem", fontSize: ".9rem" }}>
              <input type="checkbox" name="taxPetFees" defaultChecked={catalog.settings.taxPetFees} /> Pet fees (with the add-ons)
            </label>
            <label style={{ display: "block", marginBottom: ".4rem", fontSize: ".9rem" }}>
              <input type="checkbox" name="taxExtraGuests" defaultChecked={catalog.settings.taxExtraGuests} /> Extra guests (with
              the add-ons)
            </label>
          </fieldset>
          <button type="submit" className="btn btn-dark btn-small">
            Save
          </button>
        </form>
        <p id="sales-tax-help" style={{ fontSize: ".8rem", margin: ".75rem 0 0" }}>
          Set to 0 for no tax. Tax is calculated after discount codes, free hours and membership hours, and rounded to the
          cent. Reschedule codes and studio credit cover the total including tax. Changes apply to new bookings only. Not
          taxed: memberships, charges added after a visit, and reschedule fees.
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
                {adminPriceRows(catalog, studio.id).map((row) => (
                  <tr key={row.durationMinutes} className={row.calculated ? "price-calculated" : undefined}>
                    <td>
                      {durationLabel(row.durationMinutes)}
                      {row.calculated && <span className="price-calculated-note"> calculated</span>}
                    </td>
                    {(["weekday", "weekend"] as const).map((dayType) => {
                      const cents = dayType === "weekday" ? row.weekdayCents : row.weekendCents;
                      return (
                        <td key={dayType}>
                          <input
                            name={`price:${dayType}:${row.durationMinutes}`}
                            className="price-input"
                            {...PRICE_FIELD}
                            aria-label={`${studio.name} ${durationLabel(row.durationMinutes)} ${dayType} price${row.calculated ? " (calculated)" : ""}`}
                            {...(row.calculated
                              ? { defaultValue: "", placeholder: cents === null ? "" : centsToInput(cents) }
                              : { defaultValue: cents === null ? "" : centsToInput(cents) })}
                          />
                        </td>
                      );
                    })}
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
              ? "One price per length, the same every day."
              : "No bundle prices yet, so it costs the studios' own prices minus the discount below. Add a length to set bundle prices."}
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
                    {[
                      ...bundle.prices.map((row) => ({ ...row, calculated: false })),
                      ...bundleCalculatedRows(catalog, bundle.ids).map((row) => ({ ...row, calculated: true })),
                    ]
                      .sort((a, b) => a.durationMinutes - b.durationMinutes)
                      .map((row) => (
                        <tr key={row.durationMinutes} className={row.calculated ? "price-calculated" : undefined}>
                          <td>
                            {durationLabel(row.durationMinutes)}
                            {row.calculated && <span className="price-calculated-note"> calculated</span>}
                          </td>
                          <td>
                            <input
                              name={`price:${row.durationMinutes}`}
                              className="price-input"
                              {...PRICE_FIELD}
                              aria-label={`${bundle.name} ${durationLabel(row.durationMinutes)} price${row.calculated ? " (calculated)" : ""}`}
                              {...(row.calculated ? { defaultValue: "", placeholder: centsToInput(row.priceCents) } : { defaultValue: centsToInput(row.priceCents) })}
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
        <h3>Multi-studio discount</h3>
        <p style={{ fontSize: ".875rem" }}>
          Applied to the studios&rsquo; own prices when they&rsquo;re booked together without bundle prices above.
          {bundles.length > 0 && bundles.every((bundle) => bundle.prices.length > 0) ? " Every bundle has its own prices now, so this isn't used." : ""}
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
          Holidays count for sales set to &ldquo;weekends and holidays&rdquo; and are excluded from &ldquo;weekdays only&rdquo; sales. Check the
          holidays the studio observes and add your own. Holidays aren&rsquo;t moved: Independence Day on a Saturday stays on that Saturday. To charge
          weekend prices on a holiday, add it under &ldquo;Holidays and special dates&rdquo; below.
        </p>
        <form action={holidaysAction}>
          <fieldset className="admin-fieldset holiday-list">
            <legend className="form-label">Holidays (next date shown)</legend>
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
        <p style={{ fontSize: ".875rem" }}>Charge weekend prices on a weekday (such as a holiday), or weekday prices on a weekend.</p>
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
