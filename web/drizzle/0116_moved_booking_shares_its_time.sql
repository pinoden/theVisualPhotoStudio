-- A booking moved with its reschedule code may overlap the booking it replaces, which keeps its time until the new one
-- is confirmed (question 9 of 2026-12-11: "It should be able to move anywhere if no OTHER appoitments overlap. Its own
-- appoitment shouldn't be an issue."). A hold of the new booking names the old one's group in "hold_group"; the
-- no-overlap constraints let holds of one group overlap, and no others. Every hold there is now has no group, and is
-- compared by its booking (or, for time blocked, by itself), so nothing that was refused before is let through.
ALTER TABLE "photographer_holds" ADD COLUMN "hold_group" uuid;--> statement-breakpoint
ALTER TABLE "studio_holds" ADD COLUMN "hold_group" uuid;--> statement-breakpoint
ALTER TABLE "studio_holds" DROP CONSTRAINT "studio_holds_no_overlap";--> statement-breakpoint
ALTER TABLE "studio_holds"
  ADD CONSTRAINT "studio_holds_no_overlap"
  EXCLUDE USING gist ("studio_id" WITH =, "occupied" WITH &&, (coalesce("hold_group", "booking_id", "id")) WITH <>)
  WHERE ("active" AND NOT "overlap_allowed");--> statement-breakpoint
ALTER TABLE "photographer_holds" DROP CONSTRAINT "photographer_holds_no_overlap";--> statement-breakpoint
ALTER TABLE "photographer_holds"
  ADD CONSTRAINT "photographer_holds_no_overlap"
  EXCLUDE USING gist ("photographer_id" WITH =, "occupied" WITH &&, (coalesce("hold_group", "booking_id", "id")) WITH <>)
  WHERE ("active" AND NOT "overlap_allowed");
