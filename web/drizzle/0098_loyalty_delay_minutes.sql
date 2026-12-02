-- The owners' Website Fixes of 2026-12-01, item 8: a visit counts for loyalty 30 minutes after it ends. The setting is
-- now kept in minutes (`loyaltyDelayMinutes`, 30 unless saved otherwise); the old one in hours is dropped, since the
-- owners asked for 30 minutes whatever it was.
DELETE FROM "settings" WHERE "key" = 'loyaltyDelayHours';
