CREATE TABLE "seasonal_setup_photos" (
	"setup_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "seasonal_setup_photos_setup_id_media_id_pk" PRIMARY KEY("setup_id","media_id")
);
--> statement-breakpoint
CREATE TABLE "seasonal_setups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"studio_id" uuid NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"highlights" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"fixed" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "seasonal_setups_slug_unique" UNIQUE("slug"),
	CONSTRAINT "seasonal_setups_days" CHECK ("seasonal_setups"."ends_on" >= "seasonal_setups"."starts_on")
);
--> statement-breakpoint
ALTER TABLE "seasonal_setup_photos" ADD CONSTRAINT "seasonal_setup_photos_setup_id_seasonal_setups_id_fk" FOREIGN KEY ("setup_id") REFERENCES "public"."seasonal_setups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seasonal_setup_photos" ADD CONSTRAINT "seasonal_setup_photos_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seasonal_setups" ADD CONSTRAINT "seasonal_setups_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE cascade ON UPDATE no action;