"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { formText } from "@/lib/parse";
import { CATALOG_TAG } from "@/server/cached";
import { setPropPicture, type PropChangeResult } from "@/server/props";
import { requireOwner } from "@/server/session";

/** Back to the add-on on the Add-ons page, with the answer as the page's message. */
function answer(result: PropChangeResult, slug: string): never {
  const anchor = /^[a-z0-9-]{1,80}$/.test(slug) ? `#addon-${slug}` : "";
  redirect(`/admin/addons?${result.ok ? "notice" : "error"}=${encodeURIComponent(result.message)}${anchor}`);
}

/**
 * An add-on's picture, for the booking page and the Equipment & Add-ons page (the owners' Website Fixes of 2026-12-01,
 * item 1: "photos, descriptions, prices"). Any add-on, a prop or not. `mediaIds` is the chooser's answer: one id.
 */
export async function setAddonPictureAction(formData: FormData): Promise<void> {
  const viewer = await requireOwner("/admin/addons");
  const result = await setPropPicture(await getDb(), viewer, formText(formData.get("addonId")), formText(formData.get("mediaIds")).split(",")[0] ?? "");
  if (result.ok) updateTag(CATALOG_TAG);
  answer(result, formText(formData.get("slug")));
}

export async function removeAddonPictureAction(formData: FormData): Promise<void> {
  const viewer = await requireOwner("/admin/addons");
  const result = await setPropPicture(await getDb(), viewer, formText(formData.get("addonId")), "");
  if (result.ok) updateTag(CATALOG_TAG);
  answer(result, formText(formData.get("slug")));
}
