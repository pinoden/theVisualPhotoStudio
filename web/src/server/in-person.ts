import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq, gt, isNull } from "drizzle-orm";
import type { Db, DbLike } from "@/db/client";
import { bookings, inPersonSignatures, photographers, signingSessions, studioHolds, studios } from "@/db/schema";
import { worksInAdmin } from "@/lib/abilities";
import { EMAIL_RULE } from "@/lib/parse";
import { durationLabel, type IsoDate } from "@/lib/domain/time";
import type { AuthUser } from "./auth";
import { appliesTo, asClientsRead, listQuestions, publishedAgreements, type FormContext } from "./booking-forms";
import { formatRange, localDateOf } from "./tz";

/**
 * Signing the agreement in person, on the studio's iPad (the owners' Website Fixes of 2026-12-01, item 5, in place of
 * WaiverForever). A member of staff opens it from the appointment ("Sign Agreement"): the site makes a signing link of
 * its own for that booking, good for one signature and for 30 minutes, and the iPad shows a screen of its own with no
 * admin on it. The client reads the agreements and statements the owners marked "Sign in person" (Admin → Booking Forms
 * & Agreements), initials the statements, signs with a finger, and the screen goes back to a neutral thank-you. What
 * they read, their initials, their signature and the time are kept as a record of their own, apart from what was
 * accepted online at checkout, and never changed afterwards.
 */

const SIGNING_MINUTES = 30;
/** A signature drawn on an iPad is some tens of kilobytes; this leaves room and refuses anything else. */
const SIGNATURE_MAX = 600_000;
const NAME_MAX = 80;
const PHONE_MAX = 40;
const INITIALS = /^[\p{L}][\p{L}.\s'-]{0,7}$/u;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export interface SigningScreen {
  ref: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  /** "Studio Paris, 2 hours". */
  what: string;
  /** "Saturday, December 12, 2026, 10:00 AM - 12:00 PM". */
  when: string;
  documents: { title: string; number: number; body: string }[];
  statements: { questionId: string; label: string }[];
}

export type StartSigningResult = { ok: true; token: string } | { ok: false; message: string };

/** A signing link for a booking, for staff who may see it. Bookings cancelled or never completed have none. */
export async function startSigning(db: DbLike, viewer: AuthUser, ref: string, now: Date): Promise<StartSigningResult> {
  if (!worksInAdmin(viewer.role)) return { ok: false, message: "Only the studio's team can open a signing screen." };
  const [booking] = await db.select({ id: bookings.id, status: bookings.status }).from(bookings).where(eq(bookings.ref, ref)).limit(1);
  if (!booking) return { ok: false, message: "Booking not found." };
  if (booking.status !== "confirmed" && booking.status !== "completed") return { ok: false, message: "Only a confirmed booking can be signed for." };
  const token = randomBytes(24).toString("base64url");
  await db.insert(signingSessions).values({ tokenHash: hash(token), bookingId: booking.id, createdBy: viewer.email, expiresAt: new Date(now.getTime() + SIGNING_MINUTES * 60_000) });
  return { ok: true, token };
}

async function openSession(db: DbLike, token: string, now: Date) {
  if (!/^[A-Za-z0-9_-]{20,60}$/.test(token)) return null;
  const [session] = await db
    .select()
    .from(signingSessions)
    .where(and(eq(signingSessions.tokenHash, hash(token)), isNull(signingSessions.usedAt), gt(signingSessions.expiresAt, now)))
    .limit(1);
  return session ?? null;
}

/** What the signing screen shows, or null when the link is unknown, used or out of date. */
export async function signingScreen(db: DbLike, token: string, now: Date): Promise<SigningScreen | null> {
  const session = await openSession(db, token, now);
  if (!session) return null;
  const [booking] = await db.select().from(bookings).where(eq(bookings.id, session.bookingId)).limit(1);
  if (!booking) return null;
  const held = await db
    .select({ id: studios.id, name: studios.name })
    .from(studioHolds)
    .innerJoin(studios, eq(studios.id, studioHolds.studioId))
    .where(eq(studioHolds.bookingId, booking.id))
    .orderBy(asc(studios.sortOrder));
  const [person] = booking.photographerId
    ? await db.select({ service: photographers.service }).from(photographers).where(eq(photographers.id, booking.photographerId)).limit(1)
    : [];
  const context: FormContext = { studioIds: [...new Set(held.map((studio) => studio.id))], service: person?.service ?? null, date: localDateOf(booking.startAt) as IsoDate };
  const [questions, documents] = await Promise.all([listQuestions(db), publishedAgreements(db)]);
  const statements = await asClientsRead(
    db,
    questions.filter((question) => question.kind === "initials" && question.inPerson && appliesTo(question, context)),
  );
  const [first = "", ...rest] = booking.customerName.trim().split(/\s+/);
  const range = formatRange(booking.startAt, booking.endAt);
  return {
    ref: booking.ref,
    firstName: first,
    lastName: rest.join(" "),
    email: booking.customerEmail,
    phone: booking.customerPhone ?? "",
    what: `${[...new Set(held.map((studio) => studio.name))].join(" + ")}, ${durationLabel(booking.durationMinutes)}`,
    when: `${range.day}, ${range.time}`,
    documents: documents.filter((document) => document.inPerson && appliesTo(document, context)).map(({ title, number, body }) => ({ title, number, body })),
    statements: statements.map((question) => ({ questionId: question.id, label: question.label })),
  };
}

export interface SigningInput {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  /** The initials typed beside each statement, by its question's id. */
  initials: Record<string, string>;
  /** Each document ticked as read and accepted, by its position. */
  accepted: boolean[];
  /** The signature as drawn: a PNG data URL. */
  signature: string;
}

export type SigningResult = { ok: true } | { ok: false; message: string };

/** Keep the signature. The link is used up at the same moment, so it never signs twice. */
export async function recordSigning(db: Db, token: string, input: SigningInput, now: Date, userAgent: string): Promise<SigningResult> {
  const screen = await signingScreen(db, token, now);
  if (!screen) return { ok: false, message: "This signing link is no longer valid. Please ask the studio's team to open it again." };
  const firstName = input.firstName.trim().slice(0, NAME_MAX);
  const lastName = input.lastName.trim().slice(0, NAME_MAX);
  const email = input.email.trim().toLowerCase();
  const phone = input.phone.trim().slice(0, PHONE_MAX);
  if (firstName === "" || lastName === "") return { ok: false, message: "Please write your first and last name." };
  if (email !== "" && !EMAIL_RULE.test(email)) return { ok: false, message: "Please check your email address." };
  const initialed = screen.statements.map((statement) => ({ label: statement.label, initials: (input.initials[statement.questionId] ?? "").trim() }));
  if (initialed.some((item) => !INITIALS.test(item.initials))) return { ok: false, message: "Please write your initials beside each statement." };
  if (screen.documents.some((_, index) => !input.accepted[index])) return { ok: false, message: "Please tick that you have read and agree to each agreement." };
  if (!input.signature.startsWith("data:image/png;base64,") || input.signature.length > SIGNATURE_MAX || input.signature.length < 100) {
    return { ok: false, message: "Please sign in the box with your finger." };
  }
  return db.transaction(async (tx): Promise<SigningResult> => {
    const used = await tx
      .update(signingSessions)
      .set({ usedAt: now })
      .where(and(eq(signingSessions.tokenHash, hash(token)), isNull(signingSessions.usedAt)))
      .returning({ bookingId: signingSessions.bookingId, createdBy: signingSessions.createdBy });
    if (used.length !== 1) return { ok: false, message: "This agreement was already signed." };
    await tx.insert(inPersonSignatures).values({
      bookingId: used[0].bookingId,
      firstName,
      lastName,
      email,
      phone,
      what: screen.what,
      when: screen.when,
      documents: screen.documents,
      initialed,
      signature: input.signature,
      signedAt: now,
      openedBy: used[0].createdBy,
      userAgent: userAgent.slice(0, 300),
    });
    return { ok: true };
  });
}

export interface InPersonSigned {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  what: string;
  when: string;
  documents: { title: string; number: number; body: string }[];
  initialed: { label: string; initials: string }[];
  signature: string;
  signedAt: string;
  openedBy: string;
}

/** When and by whom each in-person agreement of a booking was signed, the newest first: for the appointment. */
export async function inPersonSummaries(db: DbLike, bookingId: string): Promise<{ id: string; name: string; signedAt: string }[]> {
  const rows = await db
    .select({ id: inPersonSignatures.id, firstName: inPersonSignatures.firstName, lastName: inPersonSignatures.lastName, signedAt: inPersonSignatures.signedAt })
    .from(inPersonSignatures)
    .where(eq(inPersonSignatures.bookingId, bookingId))
    .orderBy(desc(inPersonSignatures.signedAt));
  return rows.map((row) => ({ id: row.id, name: `${row.firstName} ${row.lastName}`.trim(), signedAt: row.signedAt.toISOString() }));
}

/** Every agreement signed in person for a booking, the newest first. For a caller that may see the booking. */
export async function signedInPerson(db: DbLike, ref: string): Promise<InPersonSigned[]> {
  const rows = await db
    .select({ signature: inPersonSignatures })
    .from(inPersonSignatures)
    .innerJoin(bookings, eq(bookings.id, inPersonSignatures.bookingId))
    .where(eq(bookings.ref, ref))
    .orderBy(desc(inPersonSignatures.signedAt));
  return rows.map(({ signature: row }) => ({
    id: row.id,
    firstName: row.firstName,
    lastName: row.lastName,
    email: row.email,
    phone: row.phone,
    what: row.what,
    when: row.when,
    documents: row.documents,
    initialed: row.initialed,
    signature: row.signature,
    signedAt: row.signedAt.toISOString(),
    openedBy: row.openedBy,
  }));
}
