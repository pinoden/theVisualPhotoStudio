CREATE TABLE "in_person_signatures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"what" text NOT NULL,
	"when" text NOT NULL,
	"documents" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"initialed" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"signature" text NOT NULL,
	"signed_at" timestamp with time zone NOT NULL,
	"opened_by" text NOT NULL,
	"user_agent" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "signing_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"booking_id" uuid NOT NULL,
	"created_by" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "signing_sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "agreements" ADD COLUMN "in_person" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "intake_questions" ADD COLUMN "in_person" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "in_person_signatures" ADD CONSTRAINT "in_person_signatures_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signing_sessions" ADD CONSTRAINT "signing_sessions_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "in_person_signatures_booking_idx" ON "in_person_signatures" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "signing_sessions_booking_idx" ON "signing_sessions" USING btree ("booking_id");--> statement-breakpoint
-- To start with, the statements about the time at the studio and about damage are also initialed in person: they
-- concern the visit itself (the owners' example: "it does not make sense for them to sign the cancellation clause since
-- they already arrived in person"). The owners tick or untick each one under Booking Forms & Agreements.
UPDATE "intake_questions" SET "in_person" = true
WHERE "kind" = 'initials'
  AND ("label" LIKE 'I understand that my booked time includes setup and cleanup%' OR "label" LIKE 'I agree to pay for any damage%');
