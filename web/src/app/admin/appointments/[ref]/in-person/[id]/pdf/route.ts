import type { NextRequest } from "next/server";
import { appointmentOr, pdfResponse } from "@/server/downloads";
import { signedInPerson } from "@/server/in-person";
import { inPersonPdf } from "@/server/receipt-pdf";
import { loadBusiness } from "@/server/website";

/**
 * GET /admin/appointments/<ref>/in-person/<id>/pdf: one agreement signed in person on the studio's iPad, with the
 * signature as drawn (the owners' Website Fixes of 2026-12-01, item 5: "Allow staff to view and download signed
 * agreements as PDFs"), for whoever may see the appointment. Anyone else is answered as for one that does not exist.
 */
export async function GET(request: NextRequest, context: RouteContext<"/admin/appointments/[ref]/in-person/[id]/pdf">) {
  const { ref, id } = await context.params;
  const found = await appointmentOr(request, ref);
  if (found instanceof Response) return found;
  const { db, appointment } = found;
  const record = (await signedInPerson(db, appointment.ref)).find((signed) => signed.id === id);
  if (!record) return new Response("Not found", { status: 404 });
  return pdfResponse(await inPersonPdf(record, appointment.ref, await loadBusiness(db)), `signed-in-person-${appointment.ref}.pdf`);
}
