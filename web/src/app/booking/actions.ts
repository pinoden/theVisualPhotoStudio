"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { WEEKDAYS_ONLY_TEXT } from "@/lib/domain/policy";
import { formatCents } from "@/lib/domain/pricing";
import { reserveClientEquipment } from "@/server/client-equipment";
import { cancelBooking, requestRescheduleCode, type Actor } from "@/server/manage";
import { clientPayLink } from "@/server/pay-links";
import { flushEmailsSoon, manageDeps, payLinkDeps } from "@/server/runtime";
import { getCurrentUser } from "@/server/session";
import { formatInstant } from "@/server/tz";

export interface ManageState {
  /** `waiting`: the cancellation or release was asked for, and waits for the card processor (`waitToEnd` in manage.ts). */
  status: "idle" | "cancelled" | "rescheduled" | "waiting" | "error";
  message: string;
  /** The reschedule code, shown once on screen as well as emailed. */
  code?: string;
  /** The booking screen with the booking's choices and the code filled in (question 175). */
  bookPath?: string;
}

/**
 * Who is acting: the holder of the booking's secret link, or the signed-in
 * customer. The services check the actor against the booking again.
 */
async function actorFrom(formData: FormData): Promise<Actor | null> {
  const token = formData.get("token");
  if (typeof token === "string" && token !== "") return { kind: "token", token };
  const user = await getCurrentUser();
  return user ? { kind: "customer", email: user.email } : null;
}

const SIGNED_OUT: ManageState = { status: "error", message: "Please sign in again, or use the link from your confirmation email." };

/**
 * A cancellation or release that waits for the card processor (`waitToEnd` in manage.ts): the owners' notice goes, and
 * the page is drawn again with the request in place of the choices.
 */
function waitingState(message: string, formData: FormData): ManageState {
  flushEmailsSoon();
  if (!formData.get("keepInPlace")) refresh();
  return { status: "waiting", message };
}

export async function cancelBookingAction(_previous: ManageState, formData: FormData): Promise<ManageState> {
  const actor = await actorFrom(formData);
  if (!actor) return SIGNED_OUT;
  const seen = formData.get("seen");
  const result = await cancelBooking(await getDb(), String(formData.get("ref") ?? ""), actor, await manageDeps(), typeof seen === "string" ? seen : undefined);
  if (!result.ok && result.code === "waiting") return waitingState(result.message, formData);
  // Refused because something changed since the page was drawn: it is drawn again, with what can be done now. Not
  // when the booking has ended meanwhile: the page drawn again would have nowhere to say why nothing was done.
  if (!result.ok) {
    if (result.code !== "not_confirmed") refresh();
    return { status: "error", message: result.message };
  }
  flushEmailsSoon();
  if (!formData.get("keepInPlace")) refresh();
  // The whole outcome, as the client was told it before confirming. A card refund that did not go through is not "on its way".
  const late =
    result.refund === "pending" || result.refund === "waiting"
      ? " The refund has not reached your card yet: the studio has been told, and will see that it does."
      : "";
  return { status: "cancelled", message: `Your booking is cancelled. ${result.message}${late}` };
}

export async function rescheduleBookingAction(_previous: ManageState, formData: FormData): Promise<ManageState> {
  const actor = await actorFrom(formData);
  if (!actor) return SIGNED_OUT;
  const seen = formData.get("seen");
  const result = await requestRescheduleCode(await getDb(), String(formData.get("ref") ?? ""), actor, await manageDeps(), typeof seen === "string" ? seen : undefined);
  if (!result.ok && result.code === "waiting") return waitingState(result.message, formData);
  if (!result.ok) {
    if (result.code !== "not_confirmed") refresh();
    return { status: "error", message: result.message };
  }
  flushEmailsSoon();
  if (!formData.get("keepInPlace")) refresh();
  return {
    status: "rescheduled",
    code: result.code,
    bookPath: result.bookPath,
    // The booking keeps its time until the new one is confirmed (question 175).
    message: `Your booking keeps its time until you book the new one: once that is confirmed, this one is released. Your code is worth ${formatCents(result.valueCents)} and is valid until ${formatInstant(result.expiresAt)}.${result.weekdaysOnly ? ` ${WEEKDAYS_ONLY_TEXT}` : ""} We also emailed it to you.`,
  };
}

export interface EquipmentState {
  /** `pay`: the change is paid by card first (`payCents`), and nothing was changed yet. */
  status: "idle" | "saved" | "error" | "pay";
  message: string;
  payCents?: number;
}

/**
 * The client's equipment, as chosen on their booking's page (question 155, part 2): each item's count in `qty-<id>`.
 * The studio's team is told.
 */
export async function reserveEquipmentAction(_previous: EquipmentState, formData: FormData): Promise<EquipmentState> {
  const actor = await actorFrom(formData);
  if (!actor || actor.kind === "owner") return { status: "error", message: SIGNED_OUT.message };
  const wanted: { addonId: string; quantity: number }[] = [];
  for (const [name, value] of formData.entries()) {
    if (!name.startsWith("qty-") || typeof value !== "string") continue;
    wanted.push({ addonId: name.slice(4), quantity: Number(value) });
  }
  // With the card that pays it (question 171): its token, and the amount the client was shown.
  const cardToken = formData.get("cardToken");
  const card = typeof cardToken === "string" && cardToken ? { token: cardToken, expectCents: Number(formData.get("expectCents")) } : undefined;
  const result = await reserveClientEquipment(await getDb(), String(formData.get("ref") ?? ""), actor, wanted, await payLinkDeps(), card);
  if (!result.ok) return result.payCents ? { status: "pay", message: result.message, payCents: result.payCents } : { status: "error", message: result.message };
  flushEmailsSoon();
  refresh();
  return { status: "saved", message: result.message };
}

/** "Pay now": the client pays what their booking owes by card, on the processor's page, through a link of their own. */
export async function payNowAction(_previous: EquipmentState, formData: FormData): Promise<EquipmentState> {
  const actor = await actorFrom(formData);
  if (!actor || actor.kind === "owner") return { status: "error", message: SIGNED_OUT.message };
  const result = await clientPayLink(await getDb(), String(formData.get("ref") ?? ""), actor, await payLinkDeps());
  if (!result.ok) return { status: "error", message: result.message };
  redirect(`/pay/${result.linkId}`);
}
