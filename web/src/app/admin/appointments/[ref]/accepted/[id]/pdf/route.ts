import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { bookings } from "@/db/schema";
import { acceptedDownload } from "@/server/accepted-download";
import { appointmentOr } from "@/server/downloads";

/**
 * GET /admin/appointments/<ref>/accepted/<id>/pdf: what an appointment's client accepted at checkout, as a PDF, for
 * whoever may see the appointment. Anyone else is answered as for an appointment that does not exist.
 */
export async function GET(request: NextRequest, context: RouteContext<"/admin/appointments/[ref]/accepted/[id]/pdf">) {
  const { ref, id } = await context.params;
  const found = await appointmentOr(request, ref);
  if (found instanceof Response) return found;
  const { db, appointment, now } = found;
  const [booking] = await db.select({ id: bookings.id, ref: bookings.ref, customerName: bookings.customerName }).from(bookings).where(eq(bookings.ref, appointment.ref)).limit(1);
  if (!booking) return new Response("Not found", { status: 404 });
  return acceptedDownload(db, booking, id, now);
}
