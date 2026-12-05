import type { NextRequest } from "next/server";
import { getDb } from "@/db/client";
import { appointmentPath } from "@/lib/booking-ref";
import { cardReceiptOf } from "@/server/appointments";
import { teamMemberOr } from "@/server/downloads";
import { resolvePayments } from "@/server/payments";

/**
 * GET /admin/appointments/<ref>/receipt/<payment id>: opens the card processor's receipt of one card payment of the
 * booking (follow-up 5), for whoever sees the booking's payments on its page. Square is asked when the link is
 * followed; when it cannot answer, the appointment's page says why. Someone who is not signed in is sent to sign in;
 * anyone else who may not see the payment is answered as for a payment that does not exist.
 */
export async function GET(request: NextRequest, context: RouteContext<"/admin/appointments/[ref]/receipt/[paymentId]">) {
  const { ref, paymentId } = await context.params;
  const user = await teamMemberOr(request, ref);
  if (user instanceof Response) return user;
  const result = await cardReceiptOf(await getDb(), user, ref, paymentId, resolvePayments().provider, new Date());
  if (result.ok) return Response.redirect(result.url, 303);
  const back = new URL(appointmentPath(ref, "/admin"), request.url);
  back.searchParams.set("error", result.message);
  back.hash = "payment";
  return Response.redirect(back, 303);
}
