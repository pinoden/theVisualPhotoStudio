"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { formText } from "@/lib/parse";
import { CATALOG_TAG, WEBSITE_TAG } from "@/server/cached";
import { requireOwner } from "@/server/session";
import { addSetupPhotos, deleteSetup, moveSetupPhoto, removeSetupPhoto, saveSetup } from "@/server/setups";

/**
 * Admin → Seasonal setups (question 101). Owners only: each action starts with `requireOwner`, and the server's own
 * functions check the viewer again, because a server action can be called directly. A change shows at once on the
 * Styled Setups page and on the booking screen.
 */

const PAGE = "/admin/setups";
const text = (formData: FormData, name: string) => formText(formData.get(name));

function back(kind: "notice" | "error", words: string, anchor?: string): never {
  redirect(`${PAGE}?${kind}=${encodeURIComponent(words)}${anchor ? `#${anchor}` : ""}`);
}

function changed() {
  updateTag(WEBSITE_TAG);
  updateTag(CATALOG_TAG);
}

export async function saveSetupAction(formData: FormData): Promise<void> {
  const viewer = await requireOwner(PAGE);
  const setupId = text(formData, "setupId") || null;
  const result = await saveSetup(await getDb(), viewer, setupId, {
    name: text(formData, "name"),
    studioId: text(formData, "studioId"),
    startsOn: text(formData, "startsOn"),
    endsOn: text(formData, "endsOn"),
    description: text(formData, "description"),
    highlights: text(formData, "highlights").split("\n"),
    fixed: formData.get("fixed") === "on",
  });
  if (!result.ok) back("error", result.message, setupId ? undefined : "new-setup");
  changed();
  back("notice", setupId ? "Setup saved." : "Setup added. Add its pictures below.", `setup-${result.slug}`);
}

export async function deleteSetupAction(formData: FormData): Promise<void> {
  const viewer = await requireOwner(PAGE);
  const result = await deleteSetup(await getDb(), viewer, text(formData, "setupId"));
  if (!result.ok) back("error", result.message);
  changed();
  back("notice", "Setup deleted. Its pictures are still in the media library.");
}

export async function addSetupPhotosAction(formData: FormData): Promise<void> {
  const viewer = await requireOwner(PAGE);
  const slug = text(formData, "slug");
  const result = await addSetupPhotos(await getDb(), viewer, text(formData, "setupId"), text(formData, "mediaIds").split(","));
  if (!result.ok) back("error", result.message, `setup-${slug}`);
  changed();
  back("notice", "Pictures added. The website shows them now.", `setup-${slug}`);
}

export async function removeSetupPhotoAction(formData: FormData): Promise<void> {
  const viewer = await requireOwner(PAGE);
  const slug = text(formData, "slug");
  const result = await removeSetupPhoto(await getDb(), viewer, text(formData, "setupId"), text(formData, "mediaId"));
  if (!result.ok) back("error", result.message, `setup-${slug}`);
  changed();
  back("notice", "The picture was taken off. It is still in the media library.", `setup-${slug}`);
}

async function moveBy(formData: FormData, by: -1 | 1): Promise<void> {
  const viewer = await requireOwner(PAGE);
  const slug = text(formData, "slug");
  const result = await moveSetupPhoto(await getDb(), viewer, text(formData, "setupId"), text(formData, "mediaId"), by);
  if (!result.ok) back("error", result.message, `setup-${slug}`);
  changed();
  back("notice", "Order saved.", `setup-${slug}`);
}

export async function moveSetupPhotoEarlierAction(formData: FormData): Promise<void> {
  await moveBy(formData, -1);
}

export async function moveSetupPhotoLaterAction(formData: FormData): Promise<void> {
  await moveBy(formData, 1);
}
