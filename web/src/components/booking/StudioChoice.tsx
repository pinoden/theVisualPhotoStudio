import Image from "next/image";
import { SalePrice } from "@/components/SalePrice";
import type { BookingMode } from "@/lib/booking-progress";
import { findPrice, formatCents, type PriceRule } from "@/lib/domain/pricing";
import { sessionsOf, type Service } from "@/lib/domain/services";
import { durationLabel, type DayType } from "@/lib/domain/time";
import type { CatalogPhotoPackage, CatalogStudio } from "@/server/catalog";

/**
 * The studios to choose from, each a card with its cover, its name and what it costs: an hour's price before a time is
 * chosen, the chosen length's in the time-first flow, a session's lowest in a session's flow. A studio that cannot be
 * chosen says why: taken at the chosen time, or without sessions.
 */
export function StudioChoice({
  studios,
  packages,
  photography,
  service,
  mode,
  chosen,
  freeAtStart,
  pricedStudioIds,
  dayType,
  duration,
  rules,
  saleRules,
  onToggle,
}: {
  studios: CatalogStudio[];
  /** The sessions on sale, of every studio. */
  packages: CatalogPhotoPackage[];
  photography: boolean;
  service: Service;
  mode: BookingMode;
  /** The studios chosen. */
  chosen: string[];
  /** The studios free at the chosen time: read in the time-first flow. */
  freeAtStart: string[];
  /** The studios with a price for the chosen length on this kind of day, their own or a bundle's. */
  pricedStudioIds: string[];
  dayType: DayType;
  duration: number;
  /** The studios' prices, and the same under the sale in force. */
  rules: PriceRule[];
  saleRules: PriceRule[];
  onToggle: (studioId: string) => void;
}) {
  return (
    <div className="studio-selector">
      {studios.map((studio) => {
        const sessions = photography ? sessionsOf(packages, service).filter((p) => p.studioId === studio.id) : [];
        const unavailable = photography ? sessions.length === 0 : mode === "time" && !freeAtStart.includes(studio.id);
        const cents = photography
          ? sessions.length > 0
            ? Math.min(...sessions.map((p) => p.priceCents))
            : null
          : mode === "time"
            ? findPrice(studio.id, dayType, duration, saleRules)
            : findPrice(studio.id, "weekday", 60, saleRules);
        // What it costs without the sale, to cross out.
        const usual = photography ? null : mode === "time" ? findPrice(studio.id, dayType, duration, rules) : findPrice(studio.id, "weekday", 60, rules);
        return (
          <label className={`studio-option${unavailable ? " disabled" : ""}`} key={studio.id}>
            <input
              type={photography ? "radio" : "checkbox"}
              name={photography ? "session-studio" : undefined}
              checked={chosen.includes(studio.id)}
              disabled={unavailable}
              onChange={() => onToggle(studio.id)}
            />
            <div className="studio-option-card">
              {studio.photos[0] && (
                // The studio's cover (the first of its photos), so that a client recognises it at a glance.
                <Image
                  className="studio-option-picture"
                  src={studio.photos[0].url}
                  width={studio.photos[0].width}
                  height={studio.photos[0].height}
                  alt=""
                  sizes="(min-width: 700px) 260px, 96px"
                />
              )}
              <div className="studio-option-text">
              <div className="studio-check-mark">✓</div>
              <h4>{studio.name}</h4>
              <p style={{ fontSize: ".82rem", margin: ".35rem 0 .6rem" }}>{studio.tagline}</p>
              <div className="studio-option-rate">
                {photography
                  ? cents === null
                    ? "No sessions in this studio"
                    : `Sessions from ${formatCents(cents)}`
                  : unavailable
                    ? "Not available at this time"
                    : cents === null
                      ? mode === "time" && pricedStudioIds.includes(studio.id)
                        ? `For ${durationLabel(duration)}, in a bundle only`
                        : ""
                      : mode === "time" ? (
                        <>
                          <SalePrice cents={cents} usual={usual} /> for {durationLabel(duration)}
                        </>
                      ) : (
                        <>
                          From <SalePrice cents={cents} usual={usual} /> / hour
                        </>
                      )}
              </div>
              </div>
            </div>
          </label>
        );
      })}
    </div>
  );
}
