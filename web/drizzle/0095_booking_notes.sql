CREATE TABLE "booking_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"body" text NOT NULL,
	"author_id" uuid,
	"author_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"edited_at" timestamp with time zone,
	"edited_by" text
);
--> statement-breakpoint
ALTER TABLE "booking_notes" ADD CONSTRAINT "booking_notes_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_notes" ADD CONSTRAINT "booking_notes_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "booking_notes_booking_idx" ON "booking_notes" USING btree ("booking_id","created_at");--> statement-breakpoint
-- The owners' Website Fixes of 2026-11-30, item 8: the team's internal notes, apart from the client's. What a staff
-- member wrote under "Notes" when booking for a client (a booking with `made_by`) was theirs, not the client's: it
-- becomes an internal note by them, at the booking's making, and the booking's own notes are left for the client's.
INSERT INTO "booking_notes" ("booking_id", "body", "author_id", "author_name", "created_at")
SELECT b."id", b."notes", u."id", coalesce(nullif(trim(u."name"), '') || ' (' || b."made_by" || ')', b."made_by"), b."created_at"
FROM "bookings" b
LEFT JOIN "users" u ON lower(u."email") = lower(b."made_by")
WHERE b."made_by" IS NOT NULL AND trim(b."notes") <> '';
--> statement-breakpoint
UPDATE "bookings" SET "notes" = '' WHERE "made_by" IS NOT NULL AND trim("notes") <> '';
