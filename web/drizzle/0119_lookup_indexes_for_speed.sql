CREATE INDEX "bookings_pending_hold_idx" ON "bookings" USING btree ("hold_expires_at") WHERE "bookings"."status" = 'pending_payment';--> statement-breakpoint
CREATE INDEX "bookings_promo_code_idx" ON "bookings" USING btree ("promo_code_id") WHERE "bookings"."promo_code_id" is not null;--> statement-breakpoint
CREATE INDEX "email_outbox_unsent_idx" ON "email_outbox" USING btree ("created_at") WHERE "email_outbox"."sent_at" is null;--> statement-breakpoint
CREATE INDEX "photographer_holds_active_idx" ON "photographer_holds" USING gist ("photographer_id","occupied") WHERE "photographer_holds"."active";--> statement-breakpoint
CREATE INDEX "studio_holds_active_occupied_idx" ON "studio_holds" USING gist ("occupied") WHERE "studio_holds"."active";