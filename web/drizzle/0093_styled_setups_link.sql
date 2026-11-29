-- "Styled Setups" in the website's menu, under Info after Photography, and in the footer's column that links to
-- Photography (the owner, 2026-11-29, of the seasonal setups: "Should be available for the customer - no direct link to
-- it from the main page"). Only where the menu does not link to /styled-setups yet, in the published frame and in a
-- draft, and only where a list has room for one more link (8 under a menu item, 10 in a footer column). A list without
-- Photography gets the link at its end. A frame the owners changed otherwise stays as it is.
CREATE FUNCTION pg_temp.with_setups(links jsonb, room int) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN links IS NULL OR jsonb_typeof(links) <> 'array' OR jsonb_array_length(links) >= room
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(links) AS e(l) WHERE l->>'href' = '/styled-setups')
      THEN links
    ELSE (
      SELECT jsonb_agg(x ORDER BY o, s)
      FROM (
        SELECT l AS x, o, 0 AS s FROM jsonb_array_elements(links) WITH ORDINALITY AS e(l, o)
        UNION ALL
        SELECT '{"label": "Styled Setups", "href": "/styled-setups"}'::jsonb,
          coalesce((SELECT min(o) FROM jsonb_array_elements(links) WITH ORDINALITY AS e(l, o) WHERE l->>'href' = '/services'), jsonb_array_length(links)),
          1
      ) AS t
    )
  END
$$;
--> statement-breakpoint
CREATE FUNCTION pg_temp.frame_with_setups(frame jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN frame IS NULL OR jsonb_typeof(frame->'menu') <> 'array'
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements(frame->'menu') AS m(item)
        WHERE item->>'href' = '/styled-setups'
          OR (jsonb_typeof(item->'children') = 'array' AND EXISTS (SELECT 1 FROM jsonb_array_elements(item->'children') AS c(l) WHERE l->>'href' = '/styled-setups'))
      )
      THEN frame
    ELSE jsonb_set(
      CASE WHEN jsonb_typeof(frame #> '{footer,columns}') = 'array' THEN jsonb_set(frame, '{footer,columns}', (
        SELECT coalesce(jsonb_agg(
          CASE WHEN jsonb_typeof(col->'links') = 'array' AND EXISTS (SELECT 1 FROM jsonb_array_elements(col->'links') AS e(l) WHERE l->>'href' = '/services')
            THEN jsonb_set(col, '{links}', pg_temp.with_setups(col->'links', 10)) ELSE col END
          ORDER BY o), '[]'::jsonb)
        FROM jsonb_array_elements(frame #> '{footer,columns}') WITH ORDINALITY AS f(col, o)
      )) ELSE frame END,
      '{menu}',
      (
        SELECT jsonb_agg(
          CASE WHEN item->>'label' = 'Info' AND jsonb_typeof(item->'children') = 'array'
            THEN jsonb_set(item, '{children}', pg_temp.with_setups(item->'children', 8)) ELSE item END
          ORDER BY o)
        FROM jsonb_array_elements(frame->'menu') WITH ORDINALITY AS m(item, o)
      )
    )
  END
$$;
--> statement-breakpoint
WITH changes AS (
  SELECT id, pg_temp.frame_with_setups(draft) AS draft, pg_temp.frame_with_setups(published) AS published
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
SELECT applied.id, coalesce(max(versions.number), 0) + 1, applied.published, 'the site', 'Styled Setups in the menu and the footer'
FROM applied
LEFT JOIN site_versions AS versions ON versions.document_id = applied.id
WHERE applied.republished
GROUP BY applied.id, applied.published;
--> statement-breakpoint
DROP FUNCTION pg_temp.frame_with_setups(jsonb);
--> statement-breakpoint
DROP FUNCTION pg_temp.with_setups(jsonb, int);
