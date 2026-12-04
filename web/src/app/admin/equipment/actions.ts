"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { formText } from "@/lib/parse";
import { CATALOG_TAG } from "@/server/cached";
import { duplicateEquipment } from "@/server/equipment";
import { setPropAway, setPropPicture, type PropChangeResult } from "@/server/props";
import { requireOwner } from "@/server/session";

/**
 * Admin → Equipment's own buttons (questions 155 and 156). Saving an item, and offering it or not, are the add-ons'
 * actions (`saveAddonAction`, with `back` this page): equipment is kept with the add-ons.
 */

const PAGE = "/admin/equipment";
const text = (formData: FormData, name: string) => formText(formData.get(name));

/** Back to the item on the page, with the answer as the page's message. */
function answer(result: PropChangeResult, slug: string): never {
  if (result.ok) updateTag(CATALOG_TAG); // the booking page and the Equipment & Add-ons page read it with the catalog
  const anchor = /^[a-z0-9-]{1,80}$/.test(slug) ? `#item-${slug}` : "";
  redirect(`${PAGE}?${result.ok ? "notice" : "error"}=${encodeURIComponent(result.message)}${anchor}`);
}

export async function duplicateEquipmentAction(formData: FormData): Promise<void> {
  const viewer = await requireOwner(PAGE);
  const result = await duplicateEquipment(await getDb(), viewer, text(formData, "addonId"));
  if (!result.ok) answer(result, "");
  answer({ ok: true, message: `Copied as ${result.name}. It is not offered yet: change it, then press "Offer" when it is ready.` }, result.slug);
}

/** Its picture from the media library. `mediaIds` is the chooser's answer: one id. */
export async function setEquipmentPictureAction(formData: FormData): Promise<void> {
  const viewer = await requireOwner(PAGE);
  const result = await setPropPicture(await getDb(), viewer, text(formData, "addonId"), text(formData, "mediaIds").split(",")[0] ?? "");
  answer(result, text(formData, "slug"));
}

export async function removeEquipmentPictureAction(formData: FormData): Promise<void> {
  const viewer = await requireOwner(PAGE);
  answer(await setPropPicture(await getDb(), viewer, text(formData, "addonId"), ""), text(formData, "slug"));
}

/** Out for maintenance or repairs, from one day to another, both included. */
export async function setEquipmentAwayAction(formData: FormData): Promise<void> {
  const viewer = await requireOwner(PAGE);
  const away = { from: text(formData, "from"), to: text(formData, "to") || text(formData, "from") };
  answer(await setPropAway(await getDb(), viewer, text(formData, "addonId"), away, new Date()), text(formData, "slug"));
}

export async function clearEquipmentAwayAction(formData: FormData): Promise<void> {
  const viewer = await requireOwner(PAGE);
  answer(await setPropAway(await getDb(), viewer, text(formData, "addonId"), null, new Date()), text(formData, "slug"));
}
