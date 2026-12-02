"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { formText } from "@/lib/parse";
import { CATALOG_TAG } from "@/server/cached";
import { moveEquipment, removeEquipment, saveEquipment, setEquipmentPicture, type EquipmentResult } from "@/server/equipment";
import { requireOwner } from "@/server/session";

const PAGE = "/admin/equipment";
const text = (formData: FormData, name: string) => formText(formData.get(name));

/** Back to the page with what happened, and to the item it was about. */
function answer(result: EquipmentResult): never {
  if (!result.ok) redirect(`${PAGE}?error=${encodeURIComponent(result.message)}`);
  updateTag(CATALOG_TAG); // the Equipment & Add-ons page reads the list with the catalog
  redirect(`${PAGE}?notice=${encodeURIComponent(result.message)}#item-${result.id}`);
}

export async function saveEquipmentAction(formData: FormData): Promise<void> {
  const viewer = await requireOwner(PAGE);
  answer(await saveEquipment(await getDb(), viewer, text(formData, "id") || null, { name: text(formData, "name"), description: text(formData, "description") }));
}

export async function removeEquipmentAction(formData: FormData): Promise<void> {
  const viewer = await requireOwner(PAGE);
  const result = await removeEquipment(await getDb(), viewer, text(formData, "id"));
  if (!result.ok) answer(result);
  updateTag(CATALOG_TAG);
  redirect(`${PAGE}?notice=${encodeURIComponent(result.message)}`);
}

export async function moveEquipmentUpAction(formData: FormData): Promise<void> {
  const viewer = await requireOwner(PAGE);
  answer(await moveEquipment(await getDb(), viewer, text(formData, "id"), -1));
}

export async function moveEquipmentDownAction(formData: FormData): Promise<void> {
  const viewer = await requireOwner(PAGE);
  answer(await moveEquipment(await getDb(), viewer, text(formData, "id"), 1));
}

export async function setEquipmentPictureAction(formData: FormData): Promise<void> {
  const viewer = await requireOwner(PAGE);
  answer(await setEquipmentPicture(await getDb(), viewer, text(formData, "id"), text(formData, "mediaIds").split(",")[0] ?? ""));
}

export async function removeEquipmentPictureAction(formData: FormData): Promise<void> {
  const viewer = await requireOwner(PAGE);
  answer(await setEquipmentPicture(await getDb(), viewer, text(formData, "id"), ""));
}
