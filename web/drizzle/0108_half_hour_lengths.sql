-- Half hours for studios and bundles, and 1, 1.5, 2 and 3 hours shown first, the rest under "More Durations" (the owners'
-- answers of 2026-12-08, NEW 9: "Please make sure the available durations include 1 hour, 1.5 hours, 2 hours, 2.5
-- hours ... Keep 1 hour, 1.5 hours, 2 hours, and 3 hours visible by default"). The site's defaults say so since; a
-- database that stored other values (the owners' choice under Admin → Prices) takes the owners' new word. The longest
-- length stays as the owners set it.
UPDATE settings SET value = '30'::jsonb WHERE key = 'betweenLengthsMinutes';
--> statement-breakpoint
UPDATE settings SET value = '[60, 90, 120, 180]'::jsonb WHERE key = 'shownLengthsMinutes';
