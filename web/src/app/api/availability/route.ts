import type { NextRequest } from "next/server";
import { isService } from "@/lib/domain/services";
import { getDb } from "@/db/client";
import { loadDayAvailability, releaseExpiredHolds } from "@/server/availability";
import { loadCatalog } from "@/server/catalog";
import { bookingMovedBy } from "@/server/promos";

/**
 * GET /api/availability?date=YYYY-MM-DD[&photography=1[&service=content]][&code=<reschedule code>]
 * Opening hours and taken time for every studio on one day, and with
 * `photography=1` the working hours and taken time of the session's person as well: the photographer's, or with
 * `service=content` the content creator's (question 69). The browser turns
 * With a reschedule code, the booking it moves is left out: the new time may overlap it (question 9 of 2026-12-11).
 * this into time slots with the shared functions in src/lib/domain. Read live
 * on every request; never cached.
 */
export async function GET(request: NextRequest) {
  const date = request.nextUrl.searchParams.get("date") ?? "";
  const now = new Date();
  const db = await getDb();
  const service = request.nextUrl.searchParams.get("service");
  const withPhotographer = request.nextUrl.searchParams.get("photography") === "1" ? (isService(service) ? service : "photography") : false;
  const code = request.nextUrl.searchParams.get("code");
  // At once: only the read of taken time below must wait for the release of unpaid holds.
  const [catalog, moved] = await Promise.all([loadCatalog(db), code ? bookingMovedBy(db, code) : null, releaseExpiredHolds(db, now)]);
  const day = await loadDayAvailability(db, catalog, date, now, { withPhotographer, excludeBookingId: moved ?? undefined });
  return Response.json(day, { headers: { "Cache-Control": "no-store" } });
}
