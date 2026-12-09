"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { DEVICE_COOKIE, passSecondStep } from "@/server/two-factor";
import { pendingSecondStep, safeNextPath } from "@/server/session";

export interface SecondStepState {
  error: string;
  /** Shown once, when the app was just set up: the ten recovery codes, and where to go on. */
  recoveryCodes: string[] | null;
  next: string;
}

/**
 * The admin's second step (question 173): the authenticator app's code, or a recovery code. With "Remember this
 * device", a cookie of its own lets this browser skip it for 30 days.
 */
export async function secondStepAction(previous: SecondStepState, formData: FormData): Promise<SecondStepState> {
  const next = safeNextPath(formData.get("next"));
  const pending = await pendingSecondStep();
  if (!pending) redirect(next);
  const now = new Date();
  const result = await passSecondStep(await getDb(), pending.user, pending.tokenHash, String(formData.get("code") ?? ""), formData.get("remember") === "on", now);
  if (!result.ok) return { error: result.message, recoveryCodes: null, next };
  if (result.deviceToken && result.deviceExpiresAt) {
    (await cookies()).set(DEVICE_COOKIE, result.deviceToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      expires: result.deviceExpiresAt,
    });
  }
  if (result.recoveryCodes) return { error: "", recoveryCodes: result.recoveryCodes, next };
  redirect(next);
}
