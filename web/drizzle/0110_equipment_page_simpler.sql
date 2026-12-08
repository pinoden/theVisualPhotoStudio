-- The Equipment & Add-ons page and an appointment's equipment, simpler (the owners' answers of 2026-12-08, NEW 1, 4 and
-- 6). What comes with every rental is one lighting kit: "One continuous LED light (Godox or Neewer 60W) with a 22-inch
-- softbox and light stand." The general amenities (paper backdrops, clothing rack and steamer, makeup area, Alexa
-- speaker, Wi-Fi) are the studios' own pages' to list, so they are taken off the equipment: hidden, not deleted.
UPDATE "addons"
SET "name" = 'Standard Lighting Kit',
  "brand_model" = '',
  "description" = 'One continuous LED light (Godox or Neewer 60W) with a 22-inch softbox and light stand.',
  "dimensions" = ''
WHERE "slug" = 'studio-led-light' AND "category" = 'included' AND "name" = 'Continuous LED light';
--> statement-breakpoint
UPDATE "addons" SET "active" = false
WHERE "category" = 'included'
  AND ("slug" IN ('studio-softbox', 'studio-light-stand')
    OR ("slug" LIKE 'equipment-%' AND "name" IN ('Paper backdrops', 'Clothing rack', 'Clothing steamer', 'Makeup area', 'Alexa speaker', 'Free Wi-Fi')));
--> statement-breakpoint
-- The page's fourth section, "Creative Props & Equipment": the projector's group, and the angel wings, a prop until now,
-- among the premium equipment (answer 5: "manage all equipment, props, extra guests, and other add-ons together").
UPDATE "addons" SET "group_name" = 'Creative Props & Equipment' WHERE "category" = 'premium' AND "group_name" = 'Creative Equipment';
--> statement-breakpoint
UPDATE "addons" SET "category" = 'premium', "group_name" = 'Creative Props & Equipment', "sort_order" = 950
WHERE "slug" = 'angel-wings' AND "category" IS NULL AND "kind" = 'other';
--> statement-breakpoint
-- In the order of the owners' four sections: Premium Lighting, then Lighting Modifiers, then Creative Props & Equipment.
UPDATE "addons" AS item SET "sort_order" = wanted.position
FROM (VALUES ('amaran-150c', 904), ('amaran-200x-s', 905), ('lantern-softbox-20', 906), ('octagonal-softbox-35', 907)) AS wanted(slug, position)
WHERE item."slug" = wanted.slug AND item."sort_order" BETWEEN 904 AND 907;
--> statement-breakpoint
-- The page: one title, no small headings over the equipment ("Included and Extra", "Included and Reserved"), and no
-- section of the add-ons, whose extra guests and pet fees stay on Rates and in booking. Draft and published, where they
-- still hold what the site built.
CREATE FUNCTION pg_temp.simpler_equipment_page(doc jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN doc IS NULL OR jsonb_typeof(doc->'blocks') <> 'array' THEN doc
    ELSE jsonb_set(doc, '{blocks}', coalesce((
      SELECT jsonb_agg(
        CASE
          WHEN block->>'type' = 'Banner' AND block #>> '{props,eyebrow}' = 'Included and Extra'
            THEN jsonb_set(block, '{props,eyebrow}', '""'::jsonb)
          WHEN block->>'type' = 'Section' AND jsonb_typeof(block #> '{props,content}') = 'array'
            THEN jsonb_set(block, '{props,content}', coalesce((
              SELECT jsonb_agg(inner_block ORDER BY n)
              FROM jsonb_array_elements(block #> '{props,content}') WITH ORDINALITY AS c(inner_block, n)
              WHERE NOT (inner_block->>'type' = 'Heading' AND inner_block #>> '{props,eyebrow}' = 'Included and Reserved'
                AND inner_block #>> '{props,text}' = 'Lighting & Equipment')
            ), '[]'::jsonb))
          ELSE block
        END
        ORDER BY o)
      FROM jsonb_array_elements(doc->'blocks') WITH ORDINALITY AS b(block, o)
      WHERE NOT (
        block->>'type' = 'Section'
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(block #> '{props,content}') = 'array' THEN block #> '{props,content}' ELSE '[]'::jsonb END) AS c(x) WHERE x->>'type' = 'AddonCards')
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(block #> '{props,content}') = 'array' THEN block #> '{props,content}' ELSE '[]'::jsonb END) AS c(x) WHERE x->>'type' = 'Heading' AND x #>> '{props,eyebrow}' = 'Extras')
      )
    ), '[]'::jsonb))
  END
$$;
--> statement-breakpoint
WITH changes AS (
  -- And the words under the equipment, where they are still the site's own: the owners' new words (NEW 4).
  SELECT id,
    pg_temp.simpler_equipment_page(replace(draft::text, '"All our continuous lights and lighting modifiers feature a standard Bowens mount, making it easy to mix and match equipment based on your creative needs. Additional equipment must be reserved when you book and is subject to availability. All equipment prices are per appointment, not per hour."', '"All our continuous lights feature a standard Bowens mount and are compatible with our lighting modifiers. Additional equipment can be reserved when booking or added to an existing appointment, subject to availability. All equipment prices are per appointment, not per hour."')::jsonb) AS draft,
    pg_temp.simpler_equipment_page(replace(published::text, '"All our continuous lights and lighting modifiers feature a standard Bowens mount, making it easy to mix and match equipment based on your creative needs. Additional equipment must be reserved when you book and is subject to availability. All equipment prices are per appointment, not per hour."', '"All our continuous lights feature a standard Bowens mount and are compatible with our lighting modifiers. Additional equipment can be reserved when booking or added to an existing appointment, subject to availability. All equipment prices are per appointment, not per hour."')::jsonb) AS published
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
SELECT applied.id, coalesce(max(versions.number), 0) + 1, applied.published, 'the site', 'The owners'' answers of December 8: one title, four sections'
FROM applied
LEFT JOIN site_versions AS versions ON versions.document_id = applied.id
WHERE applied.republished
GROUP BY applied.id, applied.published;
--> statement-breakpoint
DROP FUNCTION pg_temp.simpler_equipment_page(jsonb);
