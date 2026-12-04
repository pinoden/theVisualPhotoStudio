-- The owners, 2026-12-03 (questions 155 and 156): one equipment inventory, kept with the add-ons. An add-on with a
-- category is a piece of equipment: "included" with every rental of its studio (or of every studio), "complimentary"
-- (reserved for free) or "premium" (reserved for its price), with a brand and model, dimensions, and the heading it is
-- shown under on the Equipment & Add-ons page. Every add-on there was stays as it was (no category).
ALTER TABLE "addons" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "addons" ADD COLUMN "brand_model" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "addons" ADD COLUMN "dimensions" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "addons" ADD COLUMN "group_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "addons" ADD CONSTRAINT "addons_category" CHECK ("addons"."category" is null or "addons"."category" in ('included', 'complimentary', 'premium'));--> statement-breakpoint
-- The list Admin → Equipment kept until now (migration 0099: what comes with every rental, as the owners changed it)
-- becomes included equipment of every studio, in its order and with its pictures. Then its table goes.
INSERT INTO "addons" ("slug", "name", "description", "price_cents", "studio_id", "kind", "sort_order", "active", "media_id", "category")
SELECT
  'equipment-' || coalesce(nullif(trim(both '-' from regexp_replace(lower(item.name), '[^a-z0-9]+', '-', 'g')), ''), 'item') || '-' || item.position,
  item.name, item.description, 0, NULL, 'other',
  1000 + item.position, true, item.media_id, 'included'
FROM (SELECT *, row_number() OVER (ORDER BY sort_order, created_at) AS position FROM "equipment_items") AS item;--> statement-breakpoint
DROP TABLE "equipment_items" CASCADE;--> statement-breakpoint
-- The owners' list of 2026-12-03 ("Lighting & Equipment"), each item once: one of each, no picture yet (a placeholder
-- until the owners upload their own). The quantities are the builder's guess, for the owners to correct.
INSERT INTO "addons" ("slug", "name", "brand_model", "description", "dimensions", "group_name", "price_cents", "studio_id", "max_quantity", "stock", "kind", "sort_order", "active", "category")
SELECT item.slug, item.name, item.brand_model, item.description, item.dimensions, item.group_name, item.price_cents, NULL, 1, item.stock, 'other', 900 + item.position, true, item.category
FROM (VALUES
  ('studio-led-light', 'Continuous LED light', 'Godox or Neewer 60W series', 'Adjustable brightness and daylight-balanced color temperature (5600K).', '', '', 0, NULL::integer, 'included', 1),
  ('studio-softbox', 'Softbox', '', 'A compact softbox for the light.', '22″', '', 0, NULL::integer, 'included', 2),
  ('studio-light-stand', 'Light stand', '', '', '', '', 0, NULL::integer, 'included', 3),
  ('lantern-softbox-20', '20″ Lantern Softbox', '', 'Provides soft, evenly distributed light in multiple directions.', '20″', 'Lighting Modifiers', 0, 1, 'complimentary', 4),
  ('octagonal-softbox-35', '35″ Octagonal Softbox', '', 'Creates soft, flattering light, ideal for portraits, fashion and branding photography.', '35″', 'Lighting Modifiers', 0, 1, 'complimentary', 5),
  ('amaran-150c', 'Amaran 150c', 'Amaran 150c', '150W full-color RGB continuous light with adjustable brightness, color temperature and creative color options.', '', 'Premium Lighting', 1500, 1, 'premium', 6),
  ('amaran-200x-s', 'Amaran 200x S', 'Amaran 200x S', '200W bi-color continuous light with adjustable brightness and warm-to-cool color temperature, ideal for setups that require more powerful lighting.', '', 'Premium Lighting', 2000, 1, 'premium', 7),
  ('spotlight-gobos', 'Spotlight Attachment with Gobos', '', 'Perfect for creating dramatic shadows, defined light beams and creative lighting patterns.', '', 'Lighting Modifiers', 1000, 1, 'premium', 8),
  ('projector', 'Projector', '', 'Add creative visuals, patterns and artistic backgrounds to your photoshoot.', '', 'Creative Equipment', 1000, 1, 'premium', 9)
) AS item(slug, name, brand_model, description, dimensions, group_name, price_cents, stock, category, position)
WHERE NOT EXISTS (SELECT 1 FROM "addons" WHERE "addons"."slug" = item.slug);--> statement-breakpoint
-- The Equipment & Add-ons page, where its words are still those it was built with: the equipment section shows the
-- whole inventory now, and the paid add-ons are the props and accessories. Draft and published, each where it needs it.
WITH changes AS (
  SELECT id,
    replace(replace(replace(replace(draft::text,
      '"text": "What comes with every studio rental, and the props and extras you can add when you book."', '"text": "What comes with every studio rental, the equipment you can reserve, and the props and extras you can add when you book."'),
      '"text": "Complimentary Equipment"', '"text": "Lighting & Equipment"'),
      '"text": "Paid Add-ons"', '"text": "Additional Props & Accessories"'),
      '"eyebrow": "Included"', '"eyebrow": "Included and Reserved"')::jsonb AS draft,
    replace(replace(replace(replace(published::text,
      '"text": "What comes with every studio rental, and the props and extras you can add when you book."', '"text": "What comes with every studio rental, the equipment you can reserve, and the props and extras you can add when you book."'),
      '"text": "Complimentary Equipment"', '"text": "Lighting & Equipment"'),
      '"text": "Paid Add-ons"', '"text": "Additional Props & Accessories"'),
      '"eyebrow": "Included"', '"eyebrow": "Included and Reserved"')::jsonb AS published
  FROM site_documents
  WHERE kind = 'page' AND built_in = 'equipment' AND deleted_at IS NULL
),
applied AS (
  UPDATE site_documents AS document
  SET draft = changes.draft,
    draft_revision = document.draft_revision + CASE WHEN changes.draft IS DISTINCT FROM original.draft THEN 1 ELSE 0 END,
    published = changes.published,
    published_by = CASE WHEN changes.published IS DISTINCT FROM original.published THEN 'the site' ELSE document.published_by END,
    published_at = CASE WHEN changes.published IS DISTINCT FROM original.published THEN now() ELSE document.published_at END
  FROM changes
  JOIN site_documents AS original ON original.id = changes.id
  WHERE document.id = changes.id
    AND (changes.published IS DISTINCT FROM original.published OR changes.draft IS DISTINCT FROM original.draft)
  RETURNING document.id, document.published, changes.published IS DISTINCT FROM original.published AS republished
)
INSERT INTO site_versions (document_id, number, content, published_by, note)
SELECT applied.id, coalesce(max(versions.number), 0) + 1, applied.published, 'the site', 'The owners'' equipment of December 3: the page''s headings'
FROM applied
LEFT JOIN site_versions AS versions ON versions.document_id = applied.id
WHERE applied.republished
GROUP BY applied.id, applied.published;
