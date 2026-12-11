import { SalePrice } from "@/components/SalePrice";
import type { AppliedCode } from "@/lib/booking-progress";
import { formatCents, promoMisfitText, studioPriceLines, taxLabel, type Quote } from "@/lib/domain/pricing";
import type { BookingSale } from "@/lib/domain/sale";
import type { ServiceWords } from "@/lib/domain/services";
import { durationLabel, longDateLabel, minutesToLabel, type DayType } from "@/lib/domain/time";
import { hoursInWords } from "@/lib/words";
import type { CatalogPhotoPackage } from "@/server/catalog";
import type { Settings } from "@/server/settings";

/** "Studio Blanche or Studio Paris". */
const orList = (names: string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`);

/** A price's studios as lines, by name: studios with one price together are one line (`studioPriceLines`). */
function linesOf(studios: Quote["studioLines"], price: Quote, studioName: (id: string) => string) {
  return studioPriceLines(studios.map((line) => ({ name: studioName(line.studioId), priceCents: line.priceCents })), price.multiStudioDiscountCents);
}

/** The sales tax, where the owners charge one: a line of its own, as the prices leave it out. */
function TaxLine({ price }: { price: Quote }) {
  if (price.taxCents <= 0) return null;
  return (
    <div className="price-row price-tax">
      <span>{taxLabel(price.taxBasisPoints)}</span>
      <span>{formatCents(price.taxCents)}</span>
    </div>
  );
}

interface Booked {
  /** The price as the browser works it out. The server works it out again: this one is only shown. */
  price: Quote;
  duration: number;
  studioName: (id: string) => string;
  /** The session chosen, in photography's and content creation's flows. */
  session: CatalogPhotoPackage | null;
  words: ServiceWords;
}

/**
 * What the chosen studios cost for the chosen length, on the date step of the studio-first flow: an estimate, as the
 * add-ons and a code come after it. Those already chosen are listed with it.
 */
export function PriceEstimate({ price, duration, studioName, session, words, dayType }: Booked & { /** The kind of day, where the price depends on it. */ dayType: DayType | null }) {
  return (
    <div className="price-summary">
      {linesOf(price.studioLines, price, studioName).map((line) => (
        <div className="price-row" key={line.name}>
          <span>
            {session && `${words.Session}, `}
            {line.name}, {durationLabel(duration)}
            {dayType && !session ? ` (${dayType})` : ""}
          </span>
          <span>{formatCents(line.priceCents)}</span>
        </div>
      ))}
      {price.multiStudioDiscountCents > 0 && (
        <div className="price-row price-discount">
          <span>Multi-studio discount ({price.multiStudioPercent}%)</span>
          <span>{formatCents(-price.multiStudioDiscountCents)}</span>
        </div>
      )}
      {/* Add-ons and a code already chosen (Back from a later step, or a reschedule's link) count in the total: shown, so
          that the lines add up to it (the tester's pass A of 2026-12-11, F5). */}
      {price.addonLines.map((line) => (
        <div className="price-row" key={line.addonId}>
          <span>
            {line.name}
            {line.quantity > 1 ? ` × ${line.quantity}` : ""}
          </span>
          <span>{line.totalCents === 0 ? "Complimentary" : formatCents(line.totalCents)}</span>
        </div>
      ))}
      {price.membershipCents > 0 && (
        <div className="price-row price-discount">
          <span>Membership hours</span>
          <span>{formatCents(-price.membershipCents)}</span>
        </div>
      )}
      {price.promoDiscountCents > 0 && (
        <div className="price-row price-discount">
          <span>Code</span>
          <span>{formatCents(-price.promoDiscountCents)}</span>
        </div>
      )}
      <TaxLine price={price} />
      <div className="price-row total">
        <span>Estimated total</span>
        <span>{formatCents(price.totalCents)}</span>
      </div>
    </div>
  );
}

/**
 * The booking as it will be paid, on the details and the payment steps: when, each studio, a sale, the add-ons, a code
 * or a membership's hours, the tax and what is left to pay; under them, what is said of a code that was not used.
 */
export function PriceSummary({
  price,
  date,
  start,
  duration,
  studioName,
  session,
  words,
  photography,
  ownSale,
  promo,
  member,
  memberApplied,
  settings,
  special,
}: Booked & {
  date: string;
  start: number;
  photography: boolean;
  /** The sale the chosen studios are in on the chosen day. */
  ownSale: BookingSale | null;
  /** The code applied, when it is a discount, a reward or credit. */
  promo: AppliedCode | null;
  /** The membership's code applied, when its hours can pay for these studios: `memberApplied` is it whether or not they can. */
  member: AppliedCode | null;
  memberApplied: AppliedCode | null;
  settings: Pick<Settings, "photoRefundWindowHours" | "refundFeePercent">;
  /** Whether the owners priced the day by itself, as a weekday or a weekend. */
  special: boolean;
}) {
  const studioLines = linesOf(price.studioLines, price, studioName);
  // Under a sale, the same lines at the usual prices, to cross out beside them.
  const usualLines = price.usualStudioLines ? linesOf(price.usualStudioLines, price, studioName) : null;
  const codeLine = promo && price.promoDiscountCents > 0 && (
    <div className="price-row price-discount">
      <span>
        {promo.kind === "percent"
          ? `Code ${promo.code} (${promo.value}% off ${photography ? "session" : "rental"})`
          : promo.kind === "free_hour"
            ? `Free hour, code ${promo.code}`
            : promo.source === "reschedule" || promo.source === undefined
              ? `Reschedule code ${promo.code}`
              : `Studio credit, code ${promo.code}`}
      </span>
      <span>{formatCents(-price.promoDiscountCents)}</span>
    </div>
  );

  return (
    <div className="price-summary">
      <div className="price-row">
        <span>When</span>
        <span>
          {longDateLabel(date)}, {minutesToLabel(start)} - {minutesToLabel(start + duration)}
        </span>
      </div>
      {studioLines.map((line, index) => (
        <div className="price-row" key={line.name}>
          <span>
            {session && `${words.Session}, `}
            {line.name}, {durationLabel(duration)}
            {session && (
              <>
                <br />
                <small>Studio included. {session.includes}.</small>
              </>
            )}
          </span>
          <span>
            <SalePrice cents={line.priceCents} usual={usualLines?.[index]?.priceCents} />
          </span>
        </div>
      ))}
      {price.saleCents !== undefined && ownSale && (
        <div className="price-row price-sale-note">
          <span>
            {ownSale.name}: {formatCents(price.saleCents)} off the usual price
          </span>
        </div>
      )}
      {price.multiStudioDiscountCents > 0 && (
        <div className="price-row price-discount">
          <span>Multi-studio discount ({price.multiStudioPercent}%)</span>
          <span>{formatCents(-price.multiStudioDiscountCents)}</span>
        </div>
      )}
      {price.addonLines.map((line) => (
        <div className="price-row" key={line.addonId}>
          <span>
            {line.name}
            {line.quantity > 1 ? ` × ${line.quantity}` : ""}
          </span>
          <span>{line.totalCents === 0 ? "Complimentary" : formatCents(line.totalCents)}</span>
        </div>
      ))}
      {/* A discount comes off before the tax. Credit is money paid before: it pays the total, tax included. */}
      {promo?.kind !== "amount" && codeLine}
      {member && price.membershipCents > 0 && (
        <div className="price-row price-discount">
          <span>
            Membership hours, code {member.code} ({durationLabel(price.membershipMinutes)})
          </span>
          <span>{formatCents(-price.membershipCents)}</span>
        </div>
      )}
      <TaxLine price={price} />
      {promo?.kind === "amount" && codeLine}
      <div className="price-row total">
        <span>{promo || member ? "To pay" : "Total"}</span>
        <span>{formatCents(price.totalCents)}</span>
      </div>
      {session && (
        <p style={{ fontSize: ".8rem", margin: ".75rem 0 0" }}>
          A {words.session} is refunded when it is cancelled {hoursInWords(settings.photoRefundWindowHours)} or more
          before it starts{settings.refundFeePercent > 0 ? `, less the ${settings.refundFeePercent}% payment processing fee` : ""}.
        </p>
      )}
      {/* A sale and a discount code are not combined (the owner, 2026-11-28): the one that leaves less to pay is used. */}
      {promo && price.saleSetAside && ownSale && (
        <p className="price-sale-note" role="status" style={{ margin: ".75rem 0 0" }}>
          Code {promo.code} takes more off than the {ownSale.name} price would, so the code is used and the usual prices are shown: a discount code is not used on top of a
          sale&rsquo;s price.
        </p>
      )}
      {promo && price.promoMisfit && (
        <p className="field-error" role="status" style={{ margin: ".75rem 0 0" }}>
          {promoMisfitText(price.promoMisfit, promo, date ? { date, special: special } : null)} Code {promo.code} is not used on this booking and stays yours.
        </p>
      )}
      {memberApplied && !member && (
        <p className="field-error" role="status" style={{ margin: ".75rem 0 0" }}>
          {photography
            ? `Membership hours are for studio rentals: they cannot pay for a ${words.session}.`
            : `The hours of membership ${memberApplied.code} are for ${orList(memberApplied.membership!.studioNames)}: they cannot pay for these studios.`}{" "}
          They are not used on this booking and stay yours.
        </p>
      )}
    </div>
  );
}
