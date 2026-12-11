import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Quote } from "@/lib/domain/pricing";
import { SERVICE_WORDS } from "@/lib/domain/services";
import { PriceEstimate } from "./PriceSummary";

/** The lines' amounts of a summary, as dollars and cents, in order. */
function amounts(html: string): number[] {
  return [...html.matchAll(/<span>(-?)\$([\d,]+(?:\.\d\d)?)<\/span>/g)].map((match) => Number(`${match[1]}${match[2].replace(/,/g, "")}`));
}

describe("the date step's estimate", () => {
  it("lists the add-ons already chosen, so that its lines add up to its total (the tester's pass A of 2026-12-11, F5)", () => {
    // Back from the details step with a pet fee and a projector chosen: $78 + $40 + $10, tax on $88 (no tax on pets).
    const price = {
      studioLines: [{ studioId: "blanche", priceCents: 7800 }],
      studiosSubtotalCents: 7800,
      multiStudioDiscountCents: 0,
      multiStudioPercent: 0,
      addonLines: [
        { addonId: "pet", name: "Pet fee", quantity: 1, unitCents: 4000, totalCents: 4000 },
        { addonId: "projector", name: "Projector", quantity: 1, unitCents: 1000, totalCents: 1000 },
      ],
      addonsCents: 5000,
      promoDiscountCents: 0,
      promoMisfit: null,
      membershipMinutes: 0,
      membershipCents: 0,
      taxCents: 572,
      taxBasisPoints: 650,
      totalCents: 13372,
    } as unknown as Quote;
    const html = renderToStaticMarkup(
      <PriceEstimate price={price} duration={60} studioName={() => "Studio Blanche"} session={null} words={SERVICE_WORDS.photography} dayType="weekday" />,
    );
    expect(html).toContain("Pet fee");
    expect(html).toContain("Projector");
    const lines = amounts(html);
    const total = lines.at(-1)!;
    expect(total).toBe(133.72);
    expect(Math.round(lines.slice(0, -1).reduce((sum, value) => sum + value, 0) * 100)).toBe(13372);
  });
});
