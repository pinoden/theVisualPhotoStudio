import { shownLengths } from "@/lib/catalog-view";
import { formatCents } from "@/lib/domain/pricing";
import type { Service } from "@/lib/domain/services";
import { durationLabel } from "@/lib/domain/time";
import type { CatalogPhotoPackage } from "@/server/catalog";

/**
 * How long the booking is, on the date step. A rental's lengths are buttons: the owners' first lengths, and the rest
 * behind "More" (the owner, 2026-11-25: "remove 5 hours so 1, 2, 3, 4, 6 more"; `shownLengths`). A session's are the
 * chosen studio's packages, each with its price and what it includes.
 */
export function LengthChoice({
  photography,
  service,
  packages,
  durations,
  firstShown,
  open,
  duration,
  onChoose,
  onMore,
}: {
  photography: boolean;
  service: Service;
  /** The sessions of the chosen studio, shortest first: in a session's flow. */
  packages: CatalogPhotoPackage[];
  /** Every length that can be chosen. */
  durations: number[];
  /** The lengths the owners show first. */
  firstShown: number[];
  /** Whether the client opened "More". */
  open: boolean;
  /** The length chosen, or 0. */
  duration: number;
  onChoose: (minutes: number) => void;
  onMore: (open: boolean) => void;
}) {
  const { shown, more } = shownLengths(durations, firstShown);
  /** A length chosen from behind "More" keeps them shown. */
  const moreChosen = more.includes(duration);
  const moreOpen = open || moreChosen;
  return photography ? (
    <div className="form-group">
      <span className="form-label">Session</span>
      <div className="package-list">
        {packages.map((pack) => (
          <button
            type="button"
            key={pack.id}
            className={`package-btn${duration === pack.durationMinutes ? " selected" : ""}`}
            aria-pressed={duration === pack.durationMinutes}
            onClick={() => onChoose(pack.durationMinutes)}
          >
            <strong>
              {durationLabel(pack.durationMinutes)} · {formatCents(pack.priceCents)}
            </strong>
            <span>Studio included. {pack.includes}.</span>
          </button>
        ))}
        {packages.length === 0 && <p style={{ fontSize: ".85rem" }}>No sessions are offered in this studio.</p>}
      </div>
      {service === "photography" && (
        <p style={{ fontSize: ".8rem", margin: ".75rem 0 0" }}>
          Every session is shot on a professional camera by our in-house photographer. Your edited images are delivered
          within 7 to 14 days.
        </p>
      )}
    </div>
  ) : (
    <div className="form-group">
      <span className="form-label">Duration</span>
      <div className="duration-grid">
        {/* With "More" open, every length in order, the shortest first: not the first ones and then the rest. */}
        {(moreOpen ? durations : shown).map((minutes) => (
          <button
            type="button"
            key={minutes}
            className={`duration-btn${duration === minutes ? " selected" : ""}`}
            aria-pressed={duration === minutes}
            onClick={() => onChoose(minutes)}
          >
            {durationLabel(minutes).replace(" hours", " hr").replace(" hour", " hr").replace(/ minutes?/, " min")}
          </button>
        ))}
        {more.length > 0 && !moreChosen && (
          <button type="button" className="duration-btn duration-more" aria-expanded={moreOpen} onClick={() => onMore(!moreOpen)}>
            {moreOpen ? "Fewer Durations" : "More Durations"}
          </button>
        )}
        {durations.length === 0 && <p style={{ fontSize: ".85rem" }}>No durations are offered for this selection.</p>}
      </div>
    </div>
  );
}
