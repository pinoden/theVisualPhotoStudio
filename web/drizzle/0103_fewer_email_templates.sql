-- The owners, 2026-12-03 (question 162), "Automated Emails - Simplification": the staff's move and change of a booking
-- are one "Booking updated" email, the client's and the staff's cancellation one "Booking canceled", the refund notices
-- one "Refund update", and the pet fee's credit a general "Studio credit update". The owners' own wording of an email
-- that is no more goes with it (none was saved on staging); the one kept keeps theirs. Routine notices to the studio
-- of a refund sent or still on its way are shown on the Overview, so their emails start switched off.
DELETE FROM "email_templates"
WHERE "key" IN ('booking_moved', 'booking_changed', 'booking_cancelled_by_studio', 'refund_not_yet', 'reschedule_code_refund', 'late_payment_refunded', 'late_payment_due', 'pet_credit');
--> statement-breakpoint
INSERT INTO "settings" ("key", "value") VALUES ('emailsOff', '[]'::jsonb) ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
-- What was switched off stays off; "Refund update" is off only when both notices it takes the place of were.
UPDATE "settings" AS s
SET "value" = (
  SELECT coalesce(jsonb_agg(k ORDER BY k), '[]'::jsonb)
  FROM (
    SELECT DISTINCT k
    FROM (
      SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(s."value") = 'array' THEN s."value" ELSE '[]'::jsonb END) AS k
      UNION ALL
      SELECT 'refund_update' WHERE jsonb_typeof(s."value") = 'array' AND s."value" ? 'refund_not_yet' AND s."value" ? 'reschedule_code_refund'
      UNION ALL
      SELECT 'owner_refund_sent'
      UNION ALL
      SELECT 'owner_refund_waiting'
    ) AS wanted
    WHERE k NOT IN ('refund_not_yet', 'reschedule_code_refund')
  ) AS kept
)
WHERE s."key" = 'emailsOff';
