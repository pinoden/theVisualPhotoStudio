-- The owners, 2026-12-03 (question 158): "Show All Emails Sent" in the appointment's pop-up, with each email's delivery.
-- Each email names the booking it is about by its reference; those already written get theirs from their subject or
-- text (the first VS- and six letters or digits standing alone: a code such as VS-AB12-CD34 is not one).
ALTER TABLE "email_outbox" ADD COLUMN "booking_ref" text;--> statement-breakpoint
ALTER TABLE "email_outbox" ADD COLUMN "provider_id" text;--> statement-breakpoint
ALTER TABLE "email_outbox" ADD COLUMN "delivered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "email_outbox" ADD COLUMN "opened_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "email_outbox" ADD COLUMN "failed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "email_outbox_booking_ref_idx" ON "email_outbox" USING btree ("booking_ref");--> statement-breakpoint
CREATE INDEX "email_outbox_provider_id_idx" ON "email_outbox" USING btree ("provider_id");--> statement-breakpoint
UPDATE "email_outbox"
SET "booking_ref" = coalesce(substring("subject" from 'VS-[0-9A-Z]{6}(?![0-9A-Z-])'), substring("body" from 'VS-[0-9A-Z]{6}(?![0-9A-Z-])'))
WHERE "booking_ref" IS NULL;