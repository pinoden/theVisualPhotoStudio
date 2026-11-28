import { inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import { media, seasonalSetups, studios } from "@/db/schema";
import type { AuthUser } from "./auth";
import { addSetupPhotos, saveSetup } from "./setups";

/**
 * The old website's seasonal setups (its /styled-setups, /christmas-2026-paris and /christmas-2026-dayglow pages, read
 * on 2026-11-28; question 101), in its words, with the pictures it showed for each. Those pictures came into the media
 * library with the old site's photos (src/server/old-site-import.ts) and are found by their names there; which is
 * which was matched picture by picture against the old page.
 *
 * The old site gave days only for the current and the upcoming ones. The past ones' days are the builder's (their
 * season), which the page does not show: a past setup shows its name, studio and picture.
 */
interface OldSetup {
  name: string;
  studio: string;
  startsOn: string;
  endsOn: string;
  description: string;
  highlights: string[];
  /** The start of the library pictures' names, in order: "christmas-2026-studio-paris-" takes all six. */
  pictures: string[];
}

const CHRISTMAS_CLOSING = (studio: string) =>
  `The holiday decor will remain in Studio ${studio} for the entire season, making it the perfect space for Christmas family sessions, branding shoots, maternity, couples, portraits, and more.`;

export const OLD_SETUPS: OldSetup[] = [
  {
    name: "Christmas 2026",
    studio: "paris",
    startsOn: "2026-10-05",
    endsOn: "2027-01-02",
    description: `Starting October 5th through January 2nd, Studio Paris will transform into a warm, romantic Christmas space inspired by timeless holiday elegance, rich textures, and vintage details.\n\n${CHRISTMAS_CLOSING("Paris")}`,
    highlights: [
      "A classic Christmas fireplace moment featuring our signature mantel styled with beautiful holiday tree, warm seasonal details, and a cozy, timeless feel, perfect for family portraits, couples, maternity sessions, and elegant holiday photos.",
      "A rich red holiday corner featuring deep red velvet draping, delicate lace details, and vintage-inspired Christmas decor, creating a romantic, slightly nostalgic look that feels straight out of a classic Christmas story.",
    ],
    pictures: ["christmas-2026-studio-paris-"],
  },
  {
    name: "Christmas 2026",
    studio: "dayglow",
    startsOn: "2026-10-01",
    endsOn: "2027-01-02",
    description: `Starting October 1st through January 2nd, Studio Dayglow will transform into a cozy, light-filled Christmas space inspired by soft neutral tones, natural textures, and whimsical holiday details.\n\n${CHRISTMAS_CLOSING("Dayglow")}`,
    highlights: [
      "A warm Christmas living room featuring a beautiful holiday tree, cozy couch, soft textures, and timeless seasonal details, creating the perfect setting for family portraits, couples, maternity sessions, and classic holiday photos.",
      "A whimsical children’s holiday corner featuring a neutral storybook-inspired tent, cozy textures, and magical Christmas details, creating a soft fairytale feel that’s especially perfect for little ones and family sessions.",
    ],
    pictures: ["christmas-2026-studio-dayglow-"],
  },
  {
    name: "Summer 2026",
    studio: "paris",
    startsOn: "2026-06-20",
    endsOn: "2026-09-29",
    description: "Designed with a clean and refined aesthetic, this seasonal installation features graceful calla lilies, flowing white drapery, pedestal stands, and a deep green backdrop.",
    highlights: [],
    pictures: ["seasonal-setup-01."],
  },
  { name: "Spring 2026", studio: "dayglow", startsOn: "2026-03-01", endsOn: "2026-06-19", description: "", highlights: [], pictures: ["seasonal-setup-02."] },
  { name: "Spring 2026", studio: "paris", startsOn: "2026-03-01", endsOn: "2026-06-19", description: "", highlights: [], pictures: ["seasonal-setup-03."] },
  { name: "Valentine's Day 2026", studio: "paris", startsOn: "2026-01-15", endsOn: "2026-02-28", description: "", highlights: [], pictures: ["seasonal-setup-04."] },
  { name: "Valentine's Day 2026", studio: "dayglow", startsOn: "2026-01-15", endsOn: "2026-02-28", description: "", highlights: [], pictures: ["seasonal-setup-05."] },
  { name: "Christmas 2025", studio: "dayglow", startsOn: "2025-10-01", endsOn: "2026-01-02", description: "", highlights: [], pictures: ["christmas-2025-setup-01."] },
  { name: "Christmas 2025", studio: "paris", startsOn: "2025-10-05", endsOn: "2026-01-02", description: "", highlights: [], pictures: ["christmas-2025-setup-02."] },
];

/**
 * Put the old setups in, once: a database that has any setup already is left as it is (the owners' own come first).
 * Returns what was done, in words.
 */
export async function importOldSetups(db: Db, viewer: AuthUser): Promise<string[]> {
  const report: string[] = [];
  if ((await db.select({ id: seasonalSetups.id }).from(seasonalSetups).limit(1)).length > 0) return ["Setups are there already: nothing imported."];
  const studioRows = await db.select({ id: studios.id, slug: studios.slug }).from(studios).where(inArray(studios.slug, [...new Set(OLD_SETUPS.map((setup) => setup.studio))]));
  const library = await db.select({ id: media.id, filename: media.filename }).from(media);
  for (const old of OLD_SETUPS) {
    const studio = studioRows.find((row) => row.slug === old.studio);
    if (!studio) {
      report.push(`${old.name} (${old.studio}): no such studio, left out.`);
      continue;
    }
    const saved = await saveSetup(db, viewer, null, { name: old.name, studioId: studio.id, startsOn: old.startsOn, endsOn: old.endsOn, description: old.description, highlights: old.highlights, fixed: true });
    if (!saved.ok) {
      report.push(`${old.name} (${old.studio}): ${saved.message}`);
      continue;
    }
    const pictures = old.pictures.flatMap((start) =>
      library
        .filter((picture) => picture.filename.startsWith(start))
        .sort((a, b) => a.filename.localeCompare(b.filename))
        .map((picture) => picture.id),
    );
    const added = pictures.length > 0 ? await addSetupPhotos(db, viewer, saved.id, pictures) : { ok: true as const };
    report.push(
      `${old.name}, ${old.studio}: added as ${saved.slug}, ${added.ok ? `${pictures.length} picture${pictures.length === 1 ? "" : "s"}` : `pictures not added: ${added.message}`}.`,
    );
  }
  return report;
}
