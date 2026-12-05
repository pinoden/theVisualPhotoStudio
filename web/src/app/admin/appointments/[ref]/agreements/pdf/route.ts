import type { NextRequest } from "next/server";
import { appointmentOr, pdfResponse } from "@/server/downloads";
import { signedPdf } from "@/server/receipt-pdf";
import { signedRecordOf } from "@/server/signed-record";
import { loadBusiness } from "@/server/website";

/**
 * GET /admin/appointments/<ref>/agreements/pdf: everything the appointment's client signed at checkout, in one PDF
 * (the owners' Website Fixes of 2026-11-30, item 9: "so I can easily submit the signed agreement to Square in case of a
 * dispute"), for whoever may see the appointment, whatever has become of it. Anyone else is answered as for an
 * appointment that does not exist.
 */
export async function GET(request: NextRequest, context: RouteContext<"/admin/appointments/[ref]/agreements/pdf">) {
  const { ref } = await context.params;
  const found = await appointmentOr(request, ref);
  if (found instanceof Response) return found;
  const { db, appointment, now } = found;
  const record = await signedRecordOf(db, appointment.ref, appointment.studios, now);
  if (!record) return new Response("Not found", { status: 404 });
  return pdfResponse(await signedPdf(record, await loadBusiness(db)), `signed-agreements-${record.ref}.pdf`);
}
