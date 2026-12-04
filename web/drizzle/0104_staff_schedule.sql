-- The owners, 2026-12-03 (question 163): a Staff Schedule, apart from what clients can book. When each staff member
-- can't work (a whole day, or some hours, with a note), and the shifts the owners assign. Two new tables; nothing else changes.

CREATE TABLE "staff_schedule_shifts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"day" date NOT NULL,
	"start_minute" integer NOT NULL,
	"end_minute" integer NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_by" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_schedule_shifts_minutes_ck" CHECK ("staff_schedule_shifts"."start_minute" >= 0 and "staff_schedule_shifts"."end_minute" <= 1440 and "staff_schedule_shifts"."start_minute" < "staff_schedule_shifts"."end_minute")
);
--> statement-breakpoint
CREATE TABLE "staff_unavailable" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"day" date NOT NULL,
	"start_minute" integer,
	"end_minute" integer,
	"note" text DEFAULT '' NOT NULL,
	"created_by" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_unavailable_minutes_ck" CHECK (("staff_unavailable"."start_minute" is null and "staff_unavailable"."end_minute" is null) or ("staff_unavailable"."start_minute" >= 0 and "staff_unavailable"."end_minute" <= 1440 and "staff_unavailable"."start_minute" < "staff_unavailable"."end_minute"))
);
--> statement-breakpoint
ALTER TABLE "staff_schedule_shifts" ADD CONSTRAINT "staff_schedule_shifts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_unavailable" ADD CONSTRAINT "staff_unavailable_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "staff_schedule_shifts_day_idx" ON "staff_schedule_shifts" USING btree ("day");--> statement-breakpoint
CREATE INDEX "staff_unavailable_day_idx" ON "staff_unavailable" USING btree ("day");