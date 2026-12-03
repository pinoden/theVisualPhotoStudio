import type { NextRequest } from "next/server";
import { getDb } from "@/db/client";
import { recordEmailEvent, verifyEmailEvent } from "@/server/email-events";

/**
 * POST /api/email-events: Resend's webhook, with what became of each email sent (delivered, opened, bounced), for the
 * appointment's "Show All Emails Sent". Set up in Resend (Webhooks → this address, with those events), with the
 * webhook's signing secret set on the host as RESEND_WEBHOOK_SECRET. Without the secret, nothing is taken.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return Response.json({ ok: false }, { status: 503 });
  const body = await request.text();
  if (body.length > 100_000) return Response.json({ ok: false }, { status: 413 });
  const now = new Date();
  const signed = verifyEmailEvent(
    secret,
    { id: request.headers.get("svix-id"), timestamp: request.headers.get("svix-timestamp"), signature: request.headers.get("svix-signature") },
    body,
    now,
  );
  if (!signed) return Response.json({ ok: false }, { status: 401 });
  let event: unknown;
  try {
    event = JSON.parse(body);
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }
  await recordEmailEvent(await getDb(), event, now);
  // Answered 200 whatever it was about, so the service does not send it again.
  return Response.json({ ok: true });
}
