import { createHmac, timingSafeEqual } from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { DbLike } from "@/db/client";
import { emailOutbox } from "@/db/schema";
import { MAX_EMAIL_ATTEMPTS } from "./email";

/**
 * What the email service (Resend) says about an email after it was sent: delivered, opened, bounced. It calls
 * `/api/email-events` with each event, signed the way Svix signs (Resend's webhooks are sent through Svix), with the
 * secret Resend shows for that webhook, set here as RESEND_WEBHOOK_SECRET. The appointment's "Show All Emails Sent"
 * shows what came of each email (the owners, 2026-12-03).
 */

/** How old a signed event may be, either way: an old one replayed is refused. */
const TOLERANCE_SECONDS = 5 * 60;

/**
 * Whether an event's signature is right: an HMAC-SHA256 of "<svix-id>.<svix-timestamp>.<body>" with the secret's bytes
 * (the base64 after "whsec_"), in base64, among the "v1,<signature>" the `svix-signature` header lists.
 */
export function verifyEmailEvent(
  secret: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  body: string,
  now: Date,
): boolean {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(now.getTime() / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) return false;
  const key = Buffer.from(secret.startsWith("whsec_") ? secret.slice(6) : secret, "base64");
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest();
  return signature.split(" ").some((part) => {
    const [version, value] = part.split(",");
    if (version !== "v1" || !value) return false;
    const given = Buffer.from(value, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/** Resend's events that say something about delivery, and what each records. */
const RECORDED = {
  "email.delivered": "delivered",
  "email.opened": "opened",
  "email.bounced": "bounced",
  "email.complained": "complained",
  "email.failed": "failed",
} as const;

/**
 * Record one event on the email it is about, found by the service's id. An event about an email not sent from here, or
 * one that tells nothing new (a second opening), changes nothing. Answers whether anything changed.
 */
export async function recordEmailEvent(db: DbLike, event: unknown, now: Date): Promise<boolean> {
  if (typeof event !== "object" || event === null) return false;
  const { type, data, created_at: createdAt } = event as { type?: unknown; data?: { email_id?: unknown }; created_at?: unknown };
  if (typeof type !== "string" || !(type in RECORDED) || typeof data?.email_id !== "string") return false;
  const what = RECORDED[type as keyof typeof RECORDED];
  const at = typeof createdAt === "string" && !Number.isNaN(Date.parse(createdAt)) ? new Date(createdAt) : now;
  const mine = eq(emailOutbox.providerId, data.email_id);
  const changed =
    what === "delivered"
      ? await db.update(emailOutbox).set({ deliveredAt: at }).where(and(mine, isNull(emailOutbox.deliveredAt))).returning({ id: emailOutbox.id })
      : what === "opened"
        ? await db.update(emailOutbox).set({ openedAt: at }).where(and(mine, isNull(emailOutbox.openedAt))).returning({ id: emailOutbox.id })
        : await db
            .update(emailOutbox)
            .set({ failedAt: at, error: FAILED_WORDS[what], attempts: MAX_EMAIL_ATTEMPTS })
            .where(and(mine, isNull(emailOutbox.failedAt)))
            .returning({ id: emailOutbox.id });
  return changed.length > 0;
}

const FAILED_WORDS = {
  bounced: "Bounced: the recipient's mail server refused it.",
  complained: "Marked as spam by the recipient.",
  failed: "The email service could not send it.",
} as const;

/** One email about a booking, as the appointment's pop-up lists it. */
export interface BookingEmail {
  id: string;
  kind: string;
  subject: string;
  to: string;
  createdAt: Date;
  sentAt: Date | null;
  deliveredAt: Date | null;
  openedAt: Date | null;
  failed: string | null;
  /** Still to be sent (or to be tried again). */
  waiting: boolean;
}

/** The emails about a booking, oldest first: to the client and to the studio. */
export async function emailsOfBooking(db: DbLike, ref: string): Promise<BookingEmail[]> {
  const rows = await db.select().from(emailOutbox).where(eq(emailOutbox.bookingRef, ref)).orderBy(asc(emailOutbox.createdAt));
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    subject: row.subject,
    to: row.toEmail,
    createdAt: row.createdAt,
    sentAt: row.sentAt,
    deliveredAt: row.deliveredAt,
    openedAt: row.openedAt,
    failed: row.failedAt || (!row.sentAt && row.attempts >= MAX_EMAIL_ATTEMPTS) ? (row.error ?? "Not sent.") : null,
    waiting: !row.sentAt && row.attempts < MAX_EMAIL_ATTEMPTS,
  }));
}
