import { asc, eq, sql } from "drizzle-orm";
import type { Db, DbLike } from "@/db/client";
import { equipmentItems, media } from "@/db/schema";
import type { AuthUser } from "./auth";

/**
 * The equipment that comes with every rental (the owners' Website Fixes of 2026-12-01, item 1: "Complimentary
 * Equipment: All lighting equipment, modifiers, backdrops, and other resources included with studio rentals"), listed
 * on the Equipment & Add-ons page. The owners add, change, order and remove the items, each with a picture of the media
 * library, under Admin → Equipment.
 */
export interface EquipmentItem {
  id: string;
  name: string;
  description: string;
  mediaId: string | null;
}

export const EQUIPMENT_LIMITS = { name: 80, description: 600, items: 60 } as const;

export type EquipmentResult = { ok: true; id: string; message: string } | { ok: false; message: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const refuse = (message: string): EquipmentResult => ({ ok: false, message });

/** Every item, in the owners' order. */
export async function listEquipment(db: DbLike): Promise<EquipmentItem[]> {
  return db
    .select({ id: equipmentItems.id, name: equipmentItems.name, description: equipmentItems.description, mediaId: equipmentItems.mediaId })
    .from(equipmentItems)
    .orderBy(asc(equipmentItems.sortOrder), asc(equipmentItems.createdAt));
}

/** Add an item (`id` null) at the end, or change one. Owners only. */
export async function saveEquipment(db: Db, viewer: AuthUser, id: string | null, input: { name: string; description: string }): Promise<EquipmentResult> {
  if (viewer.role !== "owner") return refuse("Only an owner can change the equipment.");
  const name = input.name.trim();
  const description = input.description.replace(/\r\n?/g, "\n").trim();
  if (name === "") return refuse("Give the item a name.");
  if (name.length > EQUIPMENT_LIMITS.name) return refuse(`A name can be ${EQUIPMENT_LIMITS.name} characters at most.`);
  if (description.length > EQUIPMENT_LIMITS.description) return refuse(`A description can be ${EQUIPMENT_LIMITS.description} characters at most.`);
  if (id === null) {
    const [{ count, last }] = await db
      .select({ count: sql<number>`count(*)::int`, last: sql<number>`coalesce(max(${equipmentItems.sortOrder}), -1)::int` })
      .from(equipmentItems);
    if (count >= EQUIPMENT_LIMITS.items) return refuse(`The list holds ${EQUIPMENT_LIMITS.items} items at most.`);
    const [row] = await db.insert(equipmentItems).values({ name, description, sortOrder: last + 1 }).returning({ id: equipmentItems.id });
    return { ok: true, id: row.id, message: `${name} added. Choose its picture below.` };
  }
  if (!UUID.test(id)) return refuse("That item was not found.");
  const changed = await db.update(equipmentItems).set({ name, description }).where(eq(equipmentItems.id, id)).returning({ id: equipmentItems.id });
  return changed.length === 1 ? { ok: true, id, message: `${name} saved.` } : refuse("That item was not found.");
}

/** Remove an item. Its picture stays in the media library. */
export async function removeEquipment(db: Db, viewer: AuthUser, id: string): Promise<EquipmentResult> {
  if (viewer.role !== "owner") return refuse("Only an owner can change the equipment.");
  if (!UUID.test(id)) return refuse("That item was not found.");
  const removed = await db.delete(equipmentItems).where(eq(equipmentItems.id, id)).returning({ name: equipmentItems.name });
  return removed.length === 1 ? { ok: true, id, message: `${removed[0].name} removed. Its picture is still in the media library.` } : refuse("That item was not found.");
}

/** Move an item one place up (-1) or down (1). */
export async function moveEquipment(db: Db, viewer: AuthUser, id: string, by: -1 | 1): Promise<EquipmentResult> {
  if (viewer.role !== "owner") return refuse("Only an owner can change the equipment.");
  return db.transaction(async (tx): Promise<EquipmentResult> => {
    const items = await tx.select({ id: equipmentItems.id }).from(equipmentItems).orderBy(asc(equipmentItems.sortOrder), asc(equipmentItems.createdAt)).for("update");
    const at = items.findIndex((item) => item.id === id);
    const to = at + by;
    if (at < 0) return refuse("That item was not found.");
    if (to < 0 || to >= items.length) return { ok: true, id, message: "It is already there." };
    [items[at], items[to]] = [items[to], items[at]];
    for (const [index, item] of items.entries()) await tx.update(equipmentItems).set({ sortOrder: index }).where(eq(equipmentItems.id, item.id));
    return { ok: true, id, message: "Order saved." };
  });
}

/** Give an item a picture of the media library ("" takes it away). A picture must say what it shows first. */
export async function setEquipmentPicture(db: Db, viewer: AuthUser, id: string, mediaId: string): Promise<EquipmentResult> {
  if (viewer.role !== "owner") return refuse("Only an owner can change the equipment.");
  if (!UUID.test(id)) return refuse("That item was not found.");
  if (mediaId !== "" && !UUID.test(mediaId)) return refuse("Choose a picture.");
  return db.transaction(async (tx): Promise<EquipmentResult> => {
    if (mediaId !== "") {
      const [picture] = await tx.select({ alt: media.alt, filename: media.filename }).from(media).where(eq(media.id, mediaId)).limit(1);
      if (!picture) return refuse("That picture is no longer in the library.");
      if (picture.alt.trim() === "") return refuse(`Say what the picture ${picture.filename} shows first, in the media library. Then choose it here.`);
    }
    const changed = await tx
      .update(equipmentItems)
      .set({ mediaId: mediaId === "" ? null : mediaId })
      .where(eq(equipmentItems.id, id))
      .returning({ name: equipmentItems.name });
    if (changed.length === 0) return refuse("That item was not found.");
    return { ok: true, id, message: mediaId === "" ? `The picture of ${changed[0].name} is taken away.` : `Picture chosen for ${changed[0].name}. Visitors see it now.` };
  });
}
