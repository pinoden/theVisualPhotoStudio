-- Every refund by hand (the owners' answers of 2026-12-08, 20; question 178): a refund the site works out is kept on the
-- booking for an owner to make, change or decline, under Overview -> Refunds -> Action required.
ALTER TABLE "bookings" ADD COLUMN "refund_suggested_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "refund_suggested_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "refund_suggested_at" timestamp with time zone;