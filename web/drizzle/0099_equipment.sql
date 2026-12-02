-- The owners' Website Fixes of 2026-12-01, item 1: an "Equipment & Add-ons" page under Info. A list of the equipment that
-- comes with every rental, which the owners keep under Admin → Equipment; the page itself is built in
-- (src/lib/site/built-in-pages.ts) and stored when the site starts.
CREATE TABLE "equipment_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"media_id" uuid,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "equipment_items" ADD CONSTRAINT "equipment_items_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
-- To start with, what the owners already list under each studio's "Additional amenities" and "Paper backdrops" (Admin →
-- Studios): the studios share them. Lighting and modifiers are theirs to add.
INSERT INTO "equipment_items" ("name", "description", "sort_order") VALUES
	('Paper backdrops', 'Seamless paper backdrops. Colors are rotated periodically, so feel free to reach out to confirm the current selection before your session.', 0),
	('Clothing rack', '', 1),
	('Clothing steamer', '', 2),
	('Makeup area', 'A dedicated makeup area with a makeup mirror with lights.', 3),
	('Alexa speaker', 'For music during your session.', 4),
	('Free Wi-Fi', '', 5);
--> statement-breakpoint
-- "Equipment & Add-ons" in the website's menu, under Info after Guest Information, in the published frame and in a
-- draft, where the Info list has room (8 links) and no link to /equipment yet. A list without Guest Information gets it
-- at its end. A frame the owners changed otherwise stays as it is.
CREATE FUNCTION pg_temp.with_equipment(links jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN links IS NULL OR jsonb_typeof(links) <> 'array' OR jsonb_array_length(links) >= 8
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(links) AS e(l) WHERE l->>'href' = '/equipment')
      THEN links
    ELSE (
      SELECT jsonb_agg(x ORDER BY o, s)
      FROM (
        SELECT l AS x, o, 0 AS s FROM jsonb_array_elements(links) WITH ORDINALITY AS e(l, o)
        UNION ALL
        SELECT '{"label": "Equipment & Add-ons", "href": "/equipment"}'::jsonb,
          coalesce((SELECT min(o) FROM jsonb_array_elements(links) WITH ORDINALITY AS e(l, o) WHERE l->>'href' = '/faq'), jsonb_array_length(links)),
          1
      ) AS t
    )
  END
$$;
--> statement-breakpoint
CREATE FUNCTION pg_temp.frame_with_equipment(frame jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN frame IS NULL OR jsonb_typeof(frame->'menu') <> 'array'
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements(frame->'menu') AS m(item)
        WHERE item->>'href' = '/equipment'
          OR (jsonb_typeof(item->'children') = 'array' AND EXISTS (SELECT 1 FROM jsonb_array_elements(item->'children') AS c(l) WHERE l->>'href' = '/equipment'))
      )
      THEN frame
    ELSE jsonb_set(frame, '{menu}', (
      SELECT jsonb_agg(
        CASE WHEN item->>'label' = 'Info' AND jsonb_typeof(item->'children') = 'array'
          THEN jsonb_set(item, '{children}', pg_temp.with_equipment(item->'children')) ELSE item END
        ORDER BY o)
      FROM jsonb_array_elements(frame->'menu') WITH ORDINALITY AS m(item, o)
    ))
  END
$$;
--> statement-breakpoint
WITH changes AS (
  SELECT id, pg_temp.frame_with_equipment(draft) AS draft, pg_temp.frame_with_equipment(published) AS published
  FROM site_documents
  WHERE kind = 'frame' AND slug = '' AND deleted_at IS NULL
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
SELECT applied.id, coalesce(max(versions.number), 0) + 1, applied.published, 'the site', 'Equipment & Add-ons in the menu'
FROM applied
LEFT JOIN site_versions AS versions ON versions.document_id = applied.id
WHERE applied.republished
GROUP BY applied.id, applied.published;
--> statement-breakpoint
DROP FUNCTION pg_temp.frame_with_equipment(jsonb);
--> statement-breakpoint
DROP FUNCTION pg_temp.with_equipment(jsonb);
