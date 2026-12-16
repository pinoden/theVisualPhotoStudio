CREATE TABLE "loyalty_members" (
	"email" text PRIMARY KEY NOT NULL,
	"program" text NOT NULL,
	"since" timestamp with time zone NOT NULL,
	"actor" text NOT NULL
);
