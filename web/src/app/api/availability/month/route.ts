import type { NextRequest } from "next/server";
import { isService, type Service } from "@/lib/domain/services";
import { getDb } from "@/db/client";
import { releaseExpiredHolds } from "@/server/availability";
import { loadCatalog } from "@/server/catalog";
import { loadMonthFits } from "@/server/month-availability";
import { bookingMovedBy } from "@/server/promos";

/**
 * GET /api/availability/month?month=YYYY-MM&studios=<id>,<id>&duration=<minutes>[&photography=1]
 * GET /api/availability/month?month=YYYY-MM&any=1&duration=<minutes>: booking by date, any studio.
 * The days of a month on which a booking of these studios and this length fits, for the booking page's month
 * calendar (src/server/month-availability.ts). With `&code=` a reschedule code, the booking it moves is left out. Read live on every request; never cached.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const now = new Date();
  const db = await getDb();
  const code = params.get("code");
  // At once: only the read of taken time in `loadMonthFits` must wait for the release of unpaid holds.
  const [catalog, moved] = await Promise.all([loadCatalog(db), code ? bookingMovedBy(db, code) : null, releaseExpiredHolds(db, now)]);
  const result = await loadMonthFits(
    db,
    catalog,
    {
      month: params.get("month") ?? "",
      studioIds: (params.get("studios") ?? "").split(",").filter(Boolean).slice(0, 10),
      durationMinutes: Number(params.get("duration")),
      photography: params.get("photography") === "1",
      anyStudio: params.get("any") === "1",
      service: isService(params.get("service")) ? (params.get("service") as Service) : "photography",
      excludeBookingId: moved,
    },
    now,
  );
  return Response.json(result, { status: result.ok ? 200 : 400, headers: { "Cache-Control": "no-store" } });
}
