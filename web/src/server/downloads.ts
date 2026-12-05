import { getDb, type Db, type DbLike } from "@/db/client";
import { can, worksInAdmin } from "@/lib/abilities";
import { appointmentPath } from "@/lib/booking-ref";
import { getAppointment, type Appointment } from "./appointments";
import type { AuthUser } from "./auth";
import { getCurrentUser } from "./session";
import { loadSettings } from "./settings";

/**
 * What the routes that hand a reader a file share: who may ask, and how the file is answered. Until the code review of
 * 2026-12-04 each route had its own copy of both.
 */

/** A PDF made for its reader, opened in the browser under `name`. */
export function pdfResponse(file: Uint8Array, name: string): Response {
  return new Response(Buffer.from(file), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${name}"`,
      // A person's booking or payments: never kept by a shared cache.
      "Cache-Control": "private, no-store",
    },
  });
}

/** Sends a visitor who is not signed in to sign in, and from there to `next`. */
export function signInFirst(request: Request, next: string): Response {
  const signIn = new URL("/account/sign-in", request.url);
  signIn.searchParams.set("next", next);
  return Response.redirect(signIn, 303);
}

/**
 * Who asks for something of an appointment in the admin: a signed-in member of the team. Otherwise the answer to give
 * instead: the sign-in page, which leads back to the appointment, or "Not found" for someone who does not work here.
 */
export async function teamMemberOr(request: Request, ref: string): Promise<AuthUser | Response> {
  const user = await getCurrentUser();
  if (!user) return signInFirst(request, appointmentPath(ref, "/admin"));
  return worksInAdmin(user.role) ? user : new Response("Not found", { status: 404 });
}

/**
 * The appointment a file in the admin is of, for whoever may see it. Otherwise the answer to give instead: anyone who
 * may not see it is answered as for an appointment that does not exist.
 */
export async function appointmentOr(request: Request, ref: string): Promise<{ db: Db; appointment: Appointment; now: Date } | Response> {
  const user = await teamMemberOr(request, ref);
  if (user instanceof Response) return user;
  const db = await getDb();
  const now = new Date();
  const appointment = await getAppointment(db, user, ref, now);
  return appointment ? { db, appointment, now } : new Response("Not found", { status: 404 });
}

/** A customer's receipts are for the owners, and for a member of the team who may see both customers and money. */
export async function maySeeReceipts(db: DbLike, user: { role: string }): Promise<boolean> {
  const settings = await loadSettings(db);
  return can(user, "seeCustomers", settings) && can(user, "seePrices", settings);
}
