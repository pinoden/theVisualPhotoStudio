-- Photography in the website's main menu, after Rates (the owners' answers of 2026-12-08, 16: "Yes, let's move
-- Photography to the main menu"), no longer under Info. In the published frame and in a draft, only where the main menu
-- has no link to /services yet, has room for one more item (8), and Info holds the link: it is moved with the label the
-- owners gave it. A menu without Rates gets it just before Info. A frame the owners changed otherwise stays as it is.
CREATE FUNCTION pg_temp.frame_with_photography(frame jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  WITH menu AS (
    SELECT item, o FROM jsonb_array_elements(CASE WHEN jsonb_typeof(frame->'menu') = 'array' THEN frame->'menu' ELSE '[]'::jsonb END) WITH ORDINALITY AS m(item, o)
  ),
  info AS (
    SELECT o, item FROM menu
    WHERE item->>'label' = 'Info' AND jsonb_typeof(item->'children') = 'array'
      AND EXISTS (SELECT 1 FROM jsonb_array_elements(item->'children') AS c(l) WHERE l->>'href' = '/services')
    ORDER BY o LIMIT 1
  ),
  link AS (
    SELECT l FROM info, jsonb_array_elements(info.item->'children') WITH ORDINALITY AS c(l, n) WHERE l->>'href' = '/services' ORDER BY n LIMIT 1
  ),
  place AS (
    SELECT coalesce((SELECT min(o) FROM menu WHERE item->>'href' = '/rates'), (SELECT o - 1 FROM info)) AS after
  )
  SELECT CASE
    WHEN frame IS NULL OR jsonb_typeof(frame->'menu') <> 'array'
      OR NOT EXISTS (SELECT 1 FROM info)
      OR EXISTS (SELECT 1 FROM menu WHERE item->>'href' = '/services')
      OR (SELECT count(*) FROM menu) >= 8
      THEN frame
    ELSE jsonb_set(frame, '{menu}', (
      SELECT jsonb_agg(x ORDER BY o, s)
      FROM (
        SELECT CASE WHEN menu.o = (SELECT o FROM info)
            THEN jsonb_set(menu.item, '{children}', coalesce((
              SELECT jsonb_agg(l ORDER BY n) FROM jsonb_array_elements(menu.item->'children') WITH ORDINALITY AS c(l, n) WHERE l->>'href' <> '/services'
            ), '[]'::jsonb))
            ELSE menu.item END AS x,
          menu.o, 0 AS s
        FROM menu
        UNION ALL
        SELECT jsonb_build_object('label', coalesce(nullif(link.l->>'label', ''), 'Photography'), 'href', '/services', 'children', '[]'::jsonb),
          place.after, 1
        FROM link, place
      ) AS t
    ))
  END
$$;
--> statement-breakpoint
WITH changes AS (
  SELECT id, pg_temp.frame_with_photography(draft) AS draft, pg_temp.frame_with_photography(published) AS published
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
SELECT applied.id, coalesce(max(versions.number), 0) + 1, applied.published, 'the site', 'Photography in the main menu'
FROM applied
LEFT JOIN site_versions AS versions ON versions.document_id = applied.id
WHERE applied.republished
GROUP BY applied.id, applied.published;
--> statement-breakpoint
DROP FUNCTION pg_temp.frame_with_photography(jsonb);
