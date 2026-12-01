import type { NextRequest } from "next/server";
import { getDb } from "@/db/client";
import { calendarFile } from "@/lib/ics";
import { getBookingByToken, isUpcomingVisit } from "@/server/bookings";
import { siteUrl } from "@/server/runtime";
import { siteFrame } from "@/server/site";

/**
 * GET /booking/<ref>/calendar?t=…: the booking as a calendar file, for "Add to Calendar" on its page. Only for a
 * confirmed booking that has not ended, with its private link: on an iPhone Safari opens it in Calendar.
 */
export async function GET(request: NextRequest, context: RouteContext<"/booking/[ref]/calendar">) {
  const { ref } = await context.params;
  const token = request.nextUrl.searchParams.get("t") ?? "";
  const db = await getDb();
  const booking = await getBookingByToken(db, ref, token);
  const now = new Date();
  if (!booking || !isUpcomingVisit(booking, now)) return new Response("Not found", { status: 404 });
  const [{ frame }, base] = await Promise.all([siteFrame(), siteUrl()]);
  const { business } = frame;
  const link = `${base}/booking/${booking.ref}?t=${encodeURIComponent(token)}`;
  const studios = booking.studios.map((studio) => studio.name).join(" + ");
  const what = booking.photography ? (booking.photography.service === "content" ? "Content creation session" : "Photography session") : studios;
  const file = calendarFile({
    uid: `${booking.ref}@${new URL(base).hostname}`,
    startAt: new Date(booking.startAt),
    endAt: new Date(booking.endAt),
    summary: `${what}, ${business.name}`,
    location: [business.addressLine1, business.addressLine2].filter(Boolean).join(", "),
    description: `Booking ${booking.ref}${booking.photography ? ` in ${studios}` : ""}. Please arrive no more than five minutes early.\nSee or change your booking: ${link}`,
    url: link,
    stamp: now,
    alarmMinutes: 60,
  });
  return new Response(file, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `inline; filename="${booking.ref}.ics"`,
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex",
    },
  });
}
