"use server";

import { headers } from "next/headers";
import { redirect, RedirectType } from "next/navigation";
import { getDb } from "@/db/client";
import { formText } from "@/lib/parse";
import { recordSigning } from "@/server/in-person";

export interface SignState {
  error: string;
}

/**
 * The client signs. The link is used up and the screen goes to a neutral thank-you that names nobody, in place of the
 * signing screen in the iPad's history, so the next client sees nothing of this one.
 */
export async function signAction(_previous: SignState, formData: FormData): Promise<SignState> {
  const token = formText(formData.get("token"));
  const initials: Record<string, string> = {};
  const accepted: boolean[] = [];
  for (const [name, value] of formData.entries()) {
    if (typeof value !== "string") continue;
    if (name.startsWith("initials-")) initials[name.slice("initials-".length)] = value;
    const at = /^accepted-(\d{1,3})$/.exec(name);
    if (at) accepted[Number(at[1])] = value === "on";
  }
  const result = await recordSigning(
    await getDb(),
    token,
    {
      firstName: formText(formData.get("firstName")),
      lastName: formText(formData.get("lastName")),
      email: formText(formData.get("email")),
      phone: formText(formData.get("phone")),
      initials,
      accepted,
      signature: typeof formData.get("signature") === "string" ? (formData.get("signature") as string) : "",
    },
    new Date(),
    (await headers()).get("user-agent") ?? "",
  );
  if (!result.ok) return { error: result.message };
  redirect("/sign/done", RedirectType.replace);
}
