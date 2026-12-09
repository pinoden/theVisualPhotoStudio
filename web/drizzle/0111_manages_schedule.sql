-- Who manages the Staff Schedule is chosen person by person (the owners' answers of 2026-12-08, 19: question 179 in
-- ProjectLibrary.md), no longer by a switch for all Studio Attendants and one for all Photographers. Whoever a switch
-- let manage it keeps that, and the two switches go.
ALTER TABLE "users" ADD COLUMN "manages_schedule" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE "users" SET "manages_schedule" = true
WHERE ("role" IN ('manager', 'staff') AND EXISTS (SELECT 1 FROM "settings" WHERE "key" = 'managerSchedulesStaff' AND "value" = 'true'::jsonb))
   OR ("role" = 'photographer' AND EXISTS (SELECT 1 FROM "settings" WHERE "key" = 'photographerSchedulesStaff' AND "value" = 'true'::jsonb));
--> statement-breakpoint
DELETE FROM "settings" WHERE "key" IN ('managerSchedulesStaff', 'photographerSchedulesStaff');
