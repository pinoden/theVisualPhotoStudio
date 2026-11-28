-- The statements a photography session and a content creation session initial, of their own (question 91; the
-- builder's draft, which the owner approved on 2026-11-28: "Yes everything OK"). A photography session initials
-- three new statements, a content creation session two new ones, both the one about arriving late; then, as before,
-- the cancellation, rescheduling and damage statements. They go before the first statement sessions already
-- initial, and the rows from there on move down by three. Only into a database that has none of them yet; the
-- owners change, take off or add to them under Booking Forms & Agreements.
UPDATE "intake_questions" SET "sort_order" = "sort_order" + 3
WHERE "sort_order" >= (SELECT min("sort_order") FROM "intake_questions" WHERE "kind" = 'initials' AND ("for_photography" OR "for_content"))
  AND NOT EXISTS (SELECT 1 FROM "intake_questions" WHERE "kind" = 'initials' AND "label" LIKE 'I understand that my session starts and ends at the booked times%');
--> statement-breakpoint
INSERT INTO "intake_questions" ("label", "kind", "required", "active", "for_rentals", "for_photography", "for_content", "sort_order")
SELECT v."label", 'initials', true, true, false, v."photography", v."content",
  coalesce(
    (SELECT min("sort_order") - 3 FROM "intake_questions" WHERE "kind" = 'initials' AND ("for_photography" OR "for_content")),
    (SELECT coalesce(max("sort_order"), 0) + 1 FROM "intake_questions")
  ) + v."place"
FROM (VALUES
  (0, 'I understand that I am booking a session with the studio''s photographer: the studio for the session''s time and the edited pictures of the session I chose are included in the price.', true, false),
  (1, 'I understand that my edited pictures are delivered within 7 to 14 days after the session.', true, false),
  (0, 'I understand that I am booking a content creation session: the studio''s content creator films reels and stories for me with an iPhone, in the studio I chose, which is included in the price. No photographer and no edited photographs are included.', false, true),
  (1, 'I understand that I receive what the session I booked lists as included.', false, true),
  (2, 'I understand that my session starts and ends at the booked times: if I arrive late, the time is not added at the end.', true, true)
) AS v("place", "label", "photography", "content")
WHERE NOT EXISTS (SELECT 1 FROM "intake_questions" WHERE "kind" = 'initials' AND "label" LIKE 'I understand that my session starts and ends at the booked times%');
--> statement-breakpoint
-- The reschedule cut-off is 48 hours (it was 24; the owner, 2026-11-28), so that a client cannot release a booking
-- for a reschedule code in the last 48 hours, when a cancellation gives nothing (question 93). Only a value still
-- as the site set it; a booking already made keeps its own terms.
UPDATE "settings" SET "value" = '48'::jsonb WHERE "key" = 'rescheduleCutoffHours' AND "value" = '24'::jsonb;
