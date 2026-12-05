import { priceWords, QuantityRow, TickRow } from "@/components/AddonRows";
import { specsOf } from "@/lib/equipment";
import { count } from "@/lib/words";
import type { CatalogAddon } from "@/server/catalog";
import type { Settings } from "@/server/settings";

/**
 * One add-on or piece of equipment on the booking screen's details step: taken in a number when more than one can be
 * (extra guests, a light), else ticked. What limits it is said under its name: how many are free at the chosen time,
 * and for extra guests how many the chosen studios can take.
 */
export function AddonChoice({
  addon,
  chosen,
  most,
  free,
  takenText,
  guestsAllowed,
  studioCount,
  settings,
  onCount,
}: {
  addon: CatalogAddon;
  /** How many the client chose. */
  chosen: number;
  /** The most this booking can take. */
  most: number;
  /** How many are free at the chosen time: undefined for an add-on with no limit, or before the answer is read. */
  free: number | undefined;
  /** Why it cannot be taken, or fewer of it, at the chosen time. */
  takenText: string;
  /** The extra guests the chosen studios can take. */
  guestsAllowed: number;
  /** How many studios are chosen. */
  studioCount: number;
  settings: Pick<Settings, "twoStudioGuestLimit" | "threeStudioGuestLimit">;
  onCount: (many: number) => void;
}) {
  const item = { name: addon.name, specs: specsOf(addon), description: addon.description, picture: addon.picture, blank: addon.category !== null };
  if (addon.maxQuantity <= 1) {
    return <TickRow item={{ ...item, price: priceWords(addon, false) }} checked={Math.min(chosen, most) > 0} disabled={most === 0} taken={free === 0 ? takenText : ""} onChange={(checked) => onCount(checked ? 1 : 0)} />;
  }
  // Taken in a quantity: how many, from none to what this booking can take.
  const limit =
    free !== undefined && free < addon.maxQuantity
      ? free === 0
        ? takenText
        : `Up to ${free}: the others are reserved at this time.`
      : addon.kind !== "people"
        ? `Up to ${addon.maxQuantity}.`
        : guestsAllowed > 0
          ? `Up to ${count(guestsAllowed, "extra guest")} with ${studioCount > 1 ? "these studios" : "this studio"}.`
          : studioCount > 1
            ? `No extra guests with these studios together: ${count(studioCount === 2 ? settings.twoStudioGuestLimit : settings.threeStudioGuestLimit, "guest")} at most in all, and their prices include that many.`
            : "No extra guests with this studio.";
  return <QuantityRow id={`addon-${addon.id}`} item={{ ...item, price: priceWords(addon, true) }} value={Math.min(chosen, most)} most={most} limit={limit} onChange={onCount} />;
}
