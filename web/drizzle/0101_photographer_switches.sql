-- The owner, 2026-12-02 (question 153): the Staff page's switches "separate them into two", one set for Studio
-- Attendants and one for Photographers. Photographers had the attendants' set until now, so theirs starts as a copy of
-- whatever the owners saved there; a switch never saved keeps the default, which is the same for both.
INSERT INTO "settings" ("key", "value")
SELECT 'photographer' || substr("key", 8), "value" FROM "settings"
WHERE "key" IN ('managerSeesPrices', 'managerRecordsPayments', 'managerRefunds', 'managerSeesCustomers',
  'managerCorrectsLoyalty', 'managerBlocksTime', 'managerEditsDesign', 'managerEditsPages', 'managerPublishesWebsite')
ON CONFLICT ("key") DO NOTHING;
