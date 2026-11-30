-- The owners' Website Fixes of 2026-11-30 (ProjectLibrary.md, questions 113 to 116 and 118), in a database that
-- already has the website's pages and menu:
--   1. "Seasonal Setups" in the main header menu, after Memberships (or before Info), and no longer under Info; the
--      footer's "Styled Setups" link says "Seasonal Setups" too. Only where the menu has no main item for
--      /styled-setups yet and room for one more (8 main items).
--   6. Rates only in the main menu: a link to /rates under a dropdown goes, where the main menu links to /rates.
--   2. The Our Studios page's introduction: "Explore Our Studios" and the owners' paragraph, where the banner still
--      has the words the site started with.
--   3. Studio Blanche's description, where it is still the one migration 0069 gave it.
--   4. No long dashes: an em dash or an en dash becomes a hyphen, in the pages (draft and published), the photography
--      sessions' "includes", and the studios' and add-ons' words. Published versions already in the history stay.
-- The draft and the published frame and pages are each changed only where they need it; a republished one gets a
-- version in its history, by "the site".
CREATE FUNCTION pg_temp.fixed_frame(frame jsonb) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  menu jsonb;
  item jsonb;
  result jsonb := '[]'::jsonb;
  setups jsonb := '{"label": "Seasonal Setups", "href": "/styled-setups", "children": []}'::jsonb;
  has_setups boolean;
  has_rates boolean;
  placed boolean := false;
BEGIN
  IF frame IS NULL OR jsonb_typeof(frame->'menu') <> 'array' THEN
    RETURN frame;
  END IF;
  menu := frame->'menu';
  has_setups := EXISTS (SELECT 1 FROM jsonb_array_elements(menu) AS m(i) WHERE i->>'href' = '/styled-setups' AND coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(i->'children') = 'array' THEN i->'children' END), 0) = 0);
  has_rates := EXISTS (SELECT 1 FROM jsonb_array_elements(menu) AS m(i) WHERE i->>'href' = '/rates' AND coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(i->'children') = 'array' THEN i->'children' END), 0) = 0);
  IF NOT has_setups AND jsonb_array_length(menu) >= 8 THEN
    has_setups := true; -- no room: the menu stays as it is, the link under Info too
  ELSIF NOT has_setups THEN
    -- Under Memberships if the menu has it, else before Info, else before the last item.
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(menu) AS m(i) WHERE i->>'href' = '/memberships')
      AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(menu) AS m(i) WHERE i->>'label' = 'Info') THEN
      menu := CASE WHEN jsonb_array_length(menu) = 0 THEN jsonb_build_array(setups)
        ELSE (SELECT jsonb_agg(x ORDER BY o) FROM (
          SELECT i AS x, o * 2 AS o FROM jsonb_array_elements(menu) WITH ORDINALITY AS m(i, o)
          UNION ALL SELECT setups, jsonb_array_length(menu) * 2 - 1) AS t) END;
      placed := true;
    END IF;
  END IF;
  FOR item IN SELECT i FROM jsonb_array_elements(menu) AS m(i) LOOP
    IF NOT has_setups AND NOT placed AND item->>'label' = 'Info' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(menu) AS m(i) WHERE i->>'href' = '/memberships') THEN
      result := result || jsonb_build_array(setups);
      placed := true;
    END IF;
    IF jsonb_typeof(item->'children') = 'array' AND jsonb_array_length(item->'children') > 0 THEN
      item := jsonb_set(item, '{children}', coalesce((
        SELECT jsonb_agg(c ORDER BY o) FROM jsonb_array_elements(item->'children') WITH ORDINALITY AS e(c, o)
        WHERE NOT (c->>'href' = '/styled-setups' AND NOT has_setups)
          AND NOT (c->>'href' = '/rates' AND has_rates)
      ), '[]'::jsonb));
    END IF;
    result := result || jsonb_build_array(item);
    IF NOT has_setups AND NOT placed AND item->>'href' = '/memberships' THEN
      result := result || jsonb_build_array(setups);
      placed := true;
    END IF;
  END LOOP;
  frame := jsonb_set(frame, '{menu}', result);
  IF jsonb_typeof(frame #> '{footer,columns}') = 'array' THEN
    frame := jsonb_set(frame, '{footer,columns}', (
      SELECT coalesce(jsonb_agg(
        CASE WHEN jsonb_typeof(col->'links') = 'array' THEN jsonb_set(col, '{links}', (
          SELECT coalesce(jsonb_agg(
            CASE WHEN l->>'href' = '/styled-setups' AND l->>'label' = 'Styled Setups' THEN jsonb_set(l, '{label}', '"Seasonal Setups"') ELSE l END
            ORDER BY lo), '[]'::jsonb)
          FROM jsonb_array_elements(col->'links') WITH ORDINALITY AS f(l, lo)))
        ELSE col END ORDER BY o), '[]'::jsonb)
      FROM jsonb_array_elements(frame #> '{footer,columns}') WITH ORDINALITY AS g(col, o)));
  END IF;
  RETURN frame;
END
$$;
--> statement-breakpoint
CREATE FUNCTION pg_temp.fixed_page(slug text, page jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN page IS NULL THEN NULL WHEN slug <> 'studios' THEN translate(page::text, '—–', '--')::jsonb
  ELSE translate(replace(replace(page::text,
    '"title": "The Studios"', '"title": "Explore Our Studios"'),
    '"Three natural-light studios on the third floor at 7457 Aloma Ave. Book one, or several together."',
    '"Discover three unique natural-light studios, each with its own style, character, and endless possibilities. Whether you''re planning a portrait session, creating content, or working on your next creative project, you can book one studio or combine multiple spaces for your shoot."'),
    '—–', '--')::jsonb END
$$;
--> statement-breakpoint
WITH changes AS (
  SELECT id,
    CASE WHEN kind = 'frame' THEN pg_temp.fixed_frame(draft) ELSE pg_temp.fixed_page(slug, draft) END AS draft,
    CASE WHEN kind = 'frame' THEN pg_temp.fixed_frame(published) ELSE pg_temp.fixed_page(slug, published) END AS published
  FROM site_documents
  WHERE deleted_at IS NULL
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
SELECT applied.id, coalesce(max(versions.number), 0) + 1, applied.published, 'the site', 'The owners'' Website Fixes of November 30: menu and words'
FROM applied
LEFT JOIN site_versions AS versions ON versions.document_id = applied.id
WHERE applied.republished
GROUP BY applied.id, applied.published;
--> statement-breakpoint
UPDATE studios SET description = 'Studio Blanche is a bright, all-white space featuring a large cyclorama wall, beautiful natural light, and modern custom-designed furniture. Its clean, minimalist interior gives you the freedom to get creative and make the space your own.'
WHERE slug = 'blanche' AND description = 'A bright, modern canvas for creative work. Featuring a white cyclorama wall, natural light, and a minimalist aesthetic designed for portraits, branding sessions, and editorial work.';
--> statement-breakpoint
UPDATE studios SET description = translate(description, '—–', '--'), tagline = translate(tagline, '—–', '--'), facts = translate(facts::text, '—–', '--')::jsonb
WHERE description ~ '[—–]' OR tagline ~ '[—–]' OR facts::text ~ '[—–]';
--> statement-breakpoint
UPDATE addons SET name = translate(name, '—–', '--'), description = translate(description, '—–', '--')
WHERE name ~ '[—–]' OR description ~ '[—–]';
--> statement-breakpoint
UPDATE photo_packages SET includes = translate(includes, '—–', '--') WHERE includes ~ '[—–]';
--> statement-breakpoint
DROP FUNCTION pg_temp.fixed_page(text, jsonb);
--> statement-breakpoint
DROP FUNCTION pg_temp.fixed_frame(jsonb);
