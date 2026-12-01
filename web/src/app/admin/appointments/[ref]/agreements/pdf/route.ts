import type { NextRequest } from "next/server";
import { worksInAdmin } from "@/lib/abilities";
import { getDb } from "@/db/client";
import { getAppointment } from "@/server/appointments";
import { signedPdf } from "@/server/receipt-pdf";
import { getCurrentUser } from "@/server/session";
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
  const user = await getCurrentUser();
  if (!user) {
    const signIn = new URL("/account/sign-in", request.url);
    signIn.searchParams.set("next", /^VS-[0-9A-Z]{6}$/.test(ref) ? `/admin/appointments/${ref}` : "/admin");
    return Response.redirect(signIn, 303);
  }
  if (!worksInAdmin(user.role)) return new Response("Not found", { status: 404 });
  const db = await getDb();
  const now = new Date();
  const appointment = await getAppointment(db, user, ref, now);
  const record = appointment ? await signedRecordOf(db, appointment.ref, appointment.studios, now) : null;
  if (!record) return new Response("Not found", { status: 404 });
  const file = await signedPdf(record, await loadBusiness(db));
  return new Response(Buffer.from(file), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="signed-agreements-${record.ref}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
