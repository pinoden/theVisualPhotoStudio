"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { formText, hhmmToMinutes } from "@/lib/parse";
import { count } from "@/lib/words";
import { flushEmailsSoon, siteUrl } from "@/server/runtime";
import { requireStaff } from "@/server/session";
import { assignShifts, markUnavailable, removeShift, removeUnavailable, updateShift, type ScheduleResult } from "@/server/staff-schedule";
import { localDateOf } from "@/server/tz";

/**
 * The Staff Schedule's forms (question 163). Each checks who is asking in `staff-schedule.ts`: anyone who works in the
 * admin changes their own availability; only those who manage the schedule change anyone else's, or the shifts.
 */

const text = (formData: FormData, name: string) => formText(formData.get(name));

/** Back to the month and the person the page showed. */
function back(formData: FormData): string {
  const params = new URLSearchParams();
  const month = text(formData, "month");
  const who = text(formData, "who");
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) params.set("month", month);
  if (/^[0-9a-f-]{36}$/i.test(who)) params.set("who", who);
  const query = params.toString();
  return `/admin/schedule${query ? `?${query}` : ""}`;
}

const scheduleUrl = async () => `${(await siteUrl()).replace(/\/$/, "")}/admin/schedule`;

function finish(path: string, result: ScheduleResult, said: (count: number) => string): never {
  if (result.ok) flushEmailsSoon();
  const join = path.includes("?") ? "&" : "?";
  if (!result.ok) redirect(`${path}${join}error=${encodeURIComponent(result.message)}`);
  redirect(`${path}${join}notice=${encodeURIComponent([said(result.count), ...result.warnings].join(" "))}`);
}

export async function markUnavailableAction(formData: FormData): Promise<void> {
  const viewer = await requireStaff("/admin/schedule");
  const now = new Date();
  const result = await markUnavailable(
    await getDb(),
    viewer,
    {
      userId: text(formData, "offFor") || viewer.id,
      days: formData.getAll("day").map(String),
      wholeDay: formData.get("offAllDay") === "1",
      startMinute: hhmmToMinutes(formData.get("offStart")),
      endMinute: hhmmToMinutes(formData.get("offEnd")),
      note: text(formData, "offNote"),
    },
    { today: localDateOf(now) },
  );
  finish(back(formData), result, (added) => (added === 0 ? "Those days were already marked." : `Marked unavailable: ${count(added, "day")}.`));
}

export async function removeUnavailableAction(formData: FormData): Promise<void> {
  const viewer = await requireStaff("/admin/schedule");
  const removed = await removeUnavailable(await getDb(), viewer, text(formData, "id"));
  finish(back(formData), { ok: true, count: removed ? 1 : 0, warnings: [] }, (done) => (done ? "Removed: available again then." : "That was already removed."));
}

export async function assignShiftsAction(formData: FormData): Promise<void> {
  const viewer = await requireStaff("/admin/schedule");
  const now = new Date();
  const result = await assignShifts(
    await getDb(),
    viewer,
    {
      userId: text(formData, "shiftFor"),
      days: formData.getAll("day").map(String),
      startMinute: hhmmToMinutes(formData.get("shiftStart")),
      endMinute: hhmmToMinutes(formData.get("shiftEnd")),
      note: text(formData, "shiftNote"),
    },
    { today: localDateOf(now), scheduleUrl: await scheduleUrl() },
  );
  finish(back(formData), result, (added) => `Shifts assigned: ${added}.`);
}

export async function updateShiftAction(formData: FormData): Promise<void> {
  const viewer = await requireStaff("/admin/schedule");
  const now = new Date();
  const result = await updateShift(
    await getDb(),
    viewer,
    {
      id: text(formData, "id"),
      userId: text(formData, "shiftFor"),
      day: text(formData, "day"),
      startMinute: hhmmToMinutes(formData.get("shiftStart")),
      endMinute: hhmmToMinutes(formData.get("shiftEnd")),
      note: text(formData, "shiftNote"),
    },
    { today: localDateOf(now), at: now, scheduleUrl: await scheduleUrl() },
  );
  finish(back(formData), result, () => "Shift changed.");
}

export async function removeShiftAction(formData: FormData): Promise<void> {
  const viewer = await requireStaff("/admin/schedule");
  const removed = await removeShift(await getDb(), viewer, text(formData, "id"), { today: localDateOf(new Date()), scheduleUrl: await scheduleUrl() });
  finish(back(formData), { ok: true, count: removed ? 1 : 0, warnings: [] }, (done) => (done ? "Shift removed." : "That shift was already removed."));
}
