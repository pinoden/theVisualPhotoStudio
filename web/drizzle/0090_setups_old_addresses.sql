-- The old website's pages of its seasonal setups (question 101): /styled-setups is now a page of this site (the
-- built-in page "Styled Setups"), which a page's own address always is, so the old address that sent it to the
-- studios is taken away; each Christmas 2026 page leads to its setup there. Only where the destinations are still the
-- ones migration 0074 gave: one the owners changed is theirs.
DELETE FROM "site_redirects" WHERE "from_path" = '/styled-setups' AND "to_path" = '/studios';
--> statement-breakpoint
UPDATE "site_redirects" SET "to_path" = '/styled-setups#christmas-2026-paris' WHERE "from_path" = '/christmas-2026-paris' AND "to_path" = '/';
--> statement-breakpoint
UPDATE "site_redirects" SET "to_path" = '/styled-setups#christmas-2026-dayglow' WHERE "from_path" = '/christmas-2026-dayglow' AND "to_path" = '/';
