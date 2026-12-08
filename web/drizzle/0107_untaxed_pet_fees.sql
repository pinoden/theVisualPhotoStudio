-- Whether a booking's pet fee was taxed with its add-ons (the owners' answers of 2026-12-08: "Sales tax should NOT apply to
-- pet fees"). True for every booking made before, so that a move or a change prices it by the rule it was made under.
ALTER TABLE "bookings" ADD COLUMN "tax_pets" boolean DEFAULT true NOT NULL;