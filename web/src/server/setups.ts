import { asc, eq, inArray, max, sql } from "drizzle-orm";
import { media, seasonalSetupPhotos, seasonalSetups, studios } from "@/db/schema";
import type { Db, DbLike } from "@/db/client";
import { SETUP_LIMITS, type Setup } from "@/lib/domain/setups";
import { isIsoDate } from "@/lib/domain/time";
import type { StoredBlock } from "@/lib/site/blocks/fields";
import { eachBlock } from "@/lib/site/page";
import type { AuthUser } from "./auth";

/**
 * The studio's seasonal decor setups (question 101): kept under Admin → Seasonal setups by the owners, shown on the
 * Styled Setups page (the block "Seasonal setups") and named on the booking screen for a studio and a day they are in.
 * Each function that changes something checks the viewer itself: owners only, as for a studio's photos.
 */

const OWNERS_ONLY = "Only an owner can change the seasonal setups.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

export type SetupResult = { ok: true; id: string; slug: string } | { ok: false; message: string };
export type SetupPhotoResult = { ok: true } | { ok: false; message: string };

export interface SetupInput {
  name: string;
  studioId: string;
  startsOn: string;
  endsOn: string;
  description: string;
  /** One line each; empty lines are dropped. */
  highlights: string[];
  fixed: boolean;
}

/** Every setup with its pictures' ids in order, by its first day. */
export async function listSetups(db: DbLike): Promise<Setup[]> {
  const rows = await db.select().from(seasonalSetups).orderBy(asc(seasonalSetups.startsOn), asc(seasonalSetups.name));
  if (rows.length === 0) return [];
  const photos = await db
    .select({ setupId: seasonalSetupPhotos.setupId, mediaId: seasonalSetupPhotos.mediaId })
    .from(seasonalSetupPhotos)
    .where(
      inArray(
        seasonalSetupPhotos.setupId,
        rows.map((row) => row.id),
      ),
    )
    .orderBy(asc(seasonalSetupPhotos.position), asc(seasonalSetupPhotos.mediaId));
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    studioId: row.studioId,
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    description: row.description,
    highlights: row.highlights,
    fixed: row.fixed,
    photos: photos.filter((photo) => photo.setupId === row.id).map((photo) => photo.mediaId),
  }));
}

const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();

/** Add a setup (`setupId` null) or change one. Its address (`slug`) is made from its name and studio, once. */
export async function saveSetup(db: Db, viewer: AuthUser, setupId: string | null, input: SetupInput): Promise<SetupResult> {
  if (viewer.role !== "owner") return { ok: false, message: OWNERS_ONLY };
  const name = oneLine(input.name);
  const description = input.description.replace(/\r\n/g, "\n").trim();
  const highlights = input.highlights.map(oneLine).filter(Boolean);
  if (name.length < 1 || name.length > SETUP_LIMITS.name) return { ok: false, message: `Give the setup a name of up to ${SETUP_LIMITS.name} characters.` };
  if (description.length > SETUP_LIMITS.description) return { ok: false, message: `Keep the description under ${SETUP_LIMITS.description} characters.` };
  if (highlights.length > SETUP_LIMITS.highlights) return { ok: false, message: `A setup takes ${SETUP_LIMITS.highlights} highlights at most.` };
  if (highlights.some((line) => line.length > SETUP_LIMITS.highlight)) return { ok: false, message: `Keep each highlight under ${SETUP_LIMITS.highlight} characters.` };
  if (!isIsoDate(input.startsOn) || !isIsoDate(input.endsOn)) return { ok: false, message: "Choose the first and the last day of the setup." };
  if (input.endsOn < input.startsOn) return { ok: false, message: "The last day comes before the first." };
  const [studio] = isUuid(input.studioId) ? await db.select({ id: studios.id, slug: studios.slug }).from(studios).where(eq(studios.id, input.studioId)) : [];
  if (!studio) return { ok: false, message: "Choose the studio the setup is in." };
  const values = { name, studioId: studio.id, startsOn: input.startsOn, endsOn: input.endsOn, description, highlights, fixed: input.fixed };

  if (setupId !== null) {
    const updated = isUuid(setupId)
      ? await db.update(seasonalSetups).set(values).where(eq(seasonalSetups.id, setupId)).returning({ id: seasonalSetups.id, slug: seasonalSetups.slug })
      : [];
    return updated.length === 1 ? { ok: true, ...updated[0] } : { ok: false, message: "That setup was not found." };
  }
  // "christmas-2026-paris", as the old website's address for it.
  const base = `${name}-${studio.slug}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "setup";
  const taken = new Set((await db.select({ slug: seasonalSetups.slug }).from(seasonalSetups)).map((row) => row.slug));
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  const [row] = await db.insert(seasonalSetups).values({ ...values, slug }).returning({ id: seasonalSetups.id, slug: seasonalSetups.slug });
  return { ok: true, ...row };
}

export async function deleteSetup(db: Db, viewer: AuthUser, setupId: string): Promise<SetupPhotoResult> {
  if (viewer.role !== "owner") return { ok: false, message: OWNERS_ONLY };
  const deleted = isUuid(setupId) ? await db.delete(seasonalSetups).where(eq(seasonalSetups.id, setupId)).returning({ id: seasonalSetups.id }) : [];
  return deleted.length === 1 ? { ok: true } : { ok: false, message: "That setup was not found." };
}

/** Add pictures at the end. A picture that does not say what it shows is refused, as for a studio's photos. */
export async function addSetupPhotos(db: Db, viewer: AuthUser, setupId: string, mediaIds: string[]): Promise<SetupPhotoResult> {
  if (viewer.role !== "owner") return { ok: false, message: OWNERS_ONLY };
  if (!isUuid(setupId)) return { ok: false, message: "That setup was not found." };
  const wanted = [...new Set(mediaIds.filter(isUuid))];
  if (wanted.length === 0) return { ok: false, message: "Choose at least one picture." };
  return db.transaction(async (tx): Promise<SetupPhotoResult> => {
    const [setup] = await tx.select({ id: seasonalSetups.id }).from(seasonalSetups).where(eq(seasonalSetups.id, setupId)).for("update");
    if (!setup) return { ok: false, message: "That setup was not found." };
    const pictures = await tx.select({ id: media.id, alt: media.alt, filename: media.filename }).from(media).where(inArray(media.id, wanted));
    const undescribed = pictures.filter((picture) => picture.alt.trim() === "");
    if (undescribed.length > 0) {
      return {
        ok: false,
        message: `Say what ${undescribed.length === 1 ? `the picture ${undescribed[0].filename} shows` : `these pictures show (${undescribed.map((picture) => picture.filename).join(", ")})`} first, in the media library. Then add ${undescribed.length === 1 ? "it" : "them"} here.`,
      };
    }
    const [last] = await tx
      .select({ position: max(seasonalSetupPhotos.position), count: sql<number>`count(*)::int` })
      .from(seasonalSetupPhotos)
      .where(eq(seasonalSetupPhotos.setupId, setupId));
    const already = new Set((await tx.select({ mediaId: seasonalSetupPhotos.mediaId }).from(seasonalSetupPhotos).where(eq(seasonalSetupPhotos.setupId, setupId))).map((row) => row.mediaId));
    const toAdd = wanted.filter((id) => pictures.some((picture) => picture.id === id) && !already.has(id));
    if ((last?.count ?? 0) + toAdd.length > SETUP_LIMITS.photos) return { ok: false, message: `A setup takes ${SETUP_LIMITS.photos} pictures at most.` };
    let position = (last?.position ?? -1) + 1;
    for (const mediaId of toAdd) await tx.insert(seasonalSetupPhotos).values({ setupId, mediaId, position: position++ });
    return { ok: true };
  });
}

export async function removeSetupPhoto(db: Db, viewer: AuthUser, setupId: string, mediaId: string): Promise<SetupPhotoResult> {
  if (viewer.role !== "owner") return { ok: false, message: OWNERS_ONLY };
  if (!isUuid(setupId) || !isUuid(mediaId)) return { ok: false, message: "That picture was not found." };
  await db.delete(seasonalSetupPhotos).where(sql`${seasonalSetupPhotos.setupId} = ${setupId} and ${seasonalSetupPhotos.mediaId} = ${mediaId}`);
  return { ok: true };
}

/** Move a picture one place towards the start (`by` -1) or the end (1). */
export async function moveSetupPhoto(db: Db, viewer: AuthUser, setupId: string, mediaId: string, by: -1 | 1): Promise<SetupPhotoResult> {
  if (viewer.role !== "owner") return { ok: false, message: OWNERS_ONLY };
  if (!isUuid(setupId) || !isUuid(mediaId)) return { ok: false, message: "That picture was not found." };
  return db.transaction(async (tx): Promise<SetupPhotoResult> => {
    const rows = await tx
      .select({ mediaId: seasonalSetupPhotos.mediaId })
      .from(seasonalSetupPhotos)
      .where(eq(seasonalSetupPhotos.setupId, setupId))
      .orderBy(asc(seasonalSetupPhotos.position), asc(seasonalSetupPhotos.mediaId))
      .for("update");
    const order = rows.map((row) => row.mediaId);
    const from = order.indexOf(mediaId);
    if (from === -1) return { ok: false, message: "That picture was not found." };
    const to = from + by;
    if (to >= 0 && to < order.length) [order[from], order[to]] = [order[to], order[from]];
    for (const [position, entry] of order.entries()) {
      await tx.update(seasonalSetupPhotos).set({ position }).where(sql`${seasonalSetupPhotos.setupId} = ${setupId} and ${seasonalSetupPhotos.mediaId} = ${entry}`);
    }
    return { ok: true };
  });
}

/** Whether these blocks hold the block "Seasonal setups", at any depth. */
export function showsSetups(blocks: StoredBlock[]): boolean {
  let found = false;
  eachBlock(blocks, (block) => {
    if (block.type === "SeasonalSetups") found = true;
  });
  return found;
}
