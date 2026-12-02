import type { NextRequest } from "next/server";
import { worksInAdmin } from "@/lib/abilities";
import { getDb } from "@/db/client";
import { getAppointment } from "@/server/appointments";
import { signedInPerson } from "@/server/in-person";
import { inPersonPdf } from "@/server/receipt-pdf";
import { getCurrentUser } from "@/server/session";
import { loadBusiness } from "@/server/website";

/**
 * GET /admin/appointments/<ref>/in-person/<id>/pdf: one agreement signed in person on the studio's iPad, with the
 * signature as drawn (the owners' Website Fixes of 2026-12-01, item 5: "Allow staff to view and download signed
 * agreements as PDFs"), for whoever may see the appointment. Anyone else is answered as for one that does not exist.
 */
export async function GET(request: NextRequest, context: RouteContext<"/admin/appointments/[ref]/in-person/[id]/pdf">) {
  const { ref, id } = await context.params;
  const user = await getCurrentUser();
  if (!user) {
    const signIn = new URL("/account/sign-in", request.url);
    signIn.searchParams.set("next", /^VS-[0-9A-Z]{6}$/.test(ref) ? `/admin/appointments/${ref}` : "/admin");
    return Response.redirect(signIn, 303);
  }
  if (!worksInAdmin(user.role)) return new Response("Not found", { status: 404 });
  const db = await getDb();
  const appointment = await getAppointment(db, user, ref, new Date());
  const record = appointment ? (await signedInPerson(db, appointment.ref)).find((signed) => signed.id === id) : undefined;
  if (!appointment || !record) return new Response("Not found", { status: 404 });
  const file = await inPersonPdf(record, appointment.ref, await loadBusiness(db));
  return new Response(Buffer.from(file), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="signed-in-person-${appointment.ref}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
