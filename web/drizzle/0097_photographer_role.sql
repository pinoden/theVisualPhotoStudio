ALTER TYPE "public"."user_role" ADD VALUE 'photographer';--> statement-breakpoint
-- The owners' levels of 2026-12-01 (question 141): the limited Studio Attendant of assigned days is retired, and
-- every such person becomes a Studio Attendant as the owners now mean it (the role `manager`). Their assigned days
-- stay on record and are no longer read.
UPDATE "users" SET "role" = 'manager' WHERE "role" = 'staff';
