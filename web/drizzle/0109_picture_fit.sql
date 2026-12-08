-- How a picture fills a card of one shape (equipment, add-ons, props): "fit" shows all of it, "fill" crops it with `focus`
-- in view (the owners' answers of 2026-12-08, NEW 5: "For equipment and props, \"Fit\" should be the default").
ALTER TABLE "media" ADD COLUMN "fit" text DEFAULT 'fit' NOT NULL;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "focus" text DEFAULT 'center' NOT NULL;