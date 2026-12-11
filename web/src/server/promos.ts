import { randomInt } from "node:crypto";
import { and, desc, eq, gt, gte, isNull, like, lt, or, sql } from "drizzle-orm";
import { bookings, promoCodes } from "@/db/schema";
import type { DbLike } from "@/db/client";
import { localDateOf } from "./tz";
import { codeNameBase, firstFreeName, NAMED_CODE, nameLetters, type CodeKindLetters } from "@/lib/domain/code-names";
import type { PromoDef, PromoKind } from "@/lib/domain/pricing";
import { isLimiting, readPromoDays, type PromoDays } from "@/lib/domain/promo-days";

/**
 * Codes customers enter at checkout. Three kinds:
 *  - percent: a discount on a rental or photography session, usable `maxUses` times.
 *  - amount: money the customer already paid (a reschedule credit, or a pet
 *    fee returned as studio credit), or credit the studio gave. `value` is
 *    what is left on it and goes down as it is spent.
 *  - free_hour: the price of one hour of one studio, usable `maxUses` times
 *    (the loyalty reward: once). `value` is the free minutes, 60.
 */
export type PromoSource = "loyalty" | "reschedule" | "manual" | "pet_fee" | "cancel";

/** What an amount code is, in the customer's words: a moved booking's money, or credit from the studio. */
export function creditName(source: PromoSource): string {
  return source === "reschedule" ? "reschedule code" : "studio credit";
}

export interface UsablePromo extends PromoDef {
  id: string;
  code: string;
  photographyOnly: boolean;
  source: PromoSource;
  rescheduleGeneration: number;
  /** The booking it was issued for (a reschedule code's: the booking moved). */
  originBookingId?: string | null;
  /** A reschedule code whose booking still stands: it is released once a booking paid with the code is confirmed (question 175). */
  releasesOrigin?: boolean;
}

export type PromoProblem = "not_found" | "expired" | "used_up" | "wrong_email" | "booking_gone";

export const PROMO_PROBLEM_TEXT: Record<PromoProblem, string> = {
  not_found: "That code is not valid.",
  expired: "That code has expired.",
  used_up: "That code has already been used.",
  wrong_email: "That code belongs to a different email address. Use the address the code was sent to.",
  booking_gone: "That code was for moving a booking that has started or was cancelled since, so it can no longer be used.",
};

export function normalizeCode(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().toUpperCase().replace(/\s+/g, "") : "";
}

const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

function randomCode(prefix: string): string {
  let body = "";
  for (let i = 0; i < 8; i++) body += ALPHABET[randomInt(ALPHABET.length)];
  return `${prefix}-${body.slice(0, 4)}-${body.slice(4)}`;
}

/**
 * Shaped like a code the site makes (`randomCode`, or a client's code named as SMI-RS-1203): staff tell a reschedule
 * code or a free hour by it, so an owner's own code may not look like one.
 */
export function looksSiteMade(code: string): boolean {
  return NAMED_CODE.test(code) || new RegExp(`^(?:${[...Object.values(PREFIX), "MEMBER"].join("|")})-[A-Z0-9]{4}-[A-Z0-9]{4}$`).test(code);
}

/** Look a code up for a customer. Does not consume it. */
export async function findUsablePromo(
  db: DbLike,
  rawCode: unknown,
  email: string,
  now: Date,
): Promise<{ ok: true; promo: UsablePromo } | { ok: false; problem: PromoProblem }> {
  const code = normalizeCode(rawCode);
  if (code.length < 4 || code.length > 40) return { ok: false, problem: "not_found" };
  const [row] = await db.select().from(promoCodes).where(eq(promoCodes.code, code)).limit(1);
  if (!row || row.voidedAt) return { ok: false, problem: "not_found" };
  if (row.email && row.email !== email.trim().toLowerCase()) return { ok: false, problem: "wrong_email" };
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) return { ok: false, problem: "expired" };
  if (row.kind === "amount" ? row.value <= 0 : row.usedCount >= row.maxUses) return { ok: false, problem: "used_up" };
  // The booking it moves still stands (question 175): the code works while that booking is still to come.
  if (row.releasesOrigin && row.originBookingId && !(await originStillToCome(db, row.originBookingId, now))) return { ok: false, problem: "booking_gone" };
  return {
    ok: true,
    promo: {
      id: row.id,
      code: row.code,
      kind: row.kind,
      value: row.value,
      photographyOnly: row.photographyOnly,
      source: row.source,
      rescheduleGeneration: row.rescheduleGeneration,
      originBookingId: row.originBookingId,
      releasesOrigin: row.releasesOrigin,
      days: readPromoDays(row.bookingDays),
      forStudios: row.forStudios ?? null,
      forLengths: row.forLengths ?? null,
    },
  };
}

/**
 * The booking a reschedule code moves and that still stands (question 175), or null: the booking page leaves its time
 * and equipment out of what is free, as the booking does (question 9 of 2026-12-11). Who may use the code is checked
 * when the booking is made; this tells only which booking's time is left out.
 */
export async function bookingMovedBy(db: DbLike, rawCode: unknown): Promise<string | null> {
  const code = normalizeCode(rawCode);
  if (code.length < 4 || code.length > 40) return null;
  const [row] = await db
    .select({ originBookingId: promoCodes.originBookingId })
    .from(promoCodes)
    .where(and(eq(promoCodes.code, code), eq(promoCodes.source, "reschedule"), eq(promoCodes.releasesOrigin, true), isNull(promoCodes.voidedAt)))
    .limit(1);
  return row?.originBookingId ?? null;
}

/** A refund of a booking that still stands with a reschedule code asked for comes off the code too: the money comes back once. */
export async function takeOffPendingRescheduleCode(tx: DbLike, bookingId: string, cents: number): Promise<void> {
  await tx
    .update(promoCodes)
    .set({ value: sql`greatest(${promoCodes.value} - ${cents}, 0)` })
    .where(and(eq(promoCodes.originBookingId, bookingId), eq(promoCodes.source, "reschedule"), eq(promoCodes.releasesOrigin, true), isNull(promoCodes.voidedAt)));
}

/** Whether the booking a reschedule code moves is still confirmed and still to come. */
async function originStillToCome(db: DbLike, bookingId: string, now: Date): Promise<boolean> {
  const [origin] = await db.select({ status: bookings.status, startAt: bookings.startAt }).from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  return origin !== undefined && origin.status === "confirmed" && origin.startAt.getTime() > now.getTime();
}

/** The reschedule code a client asked for whose booking still stands (question 175), or null. */
export async function pendingRescheduleCodeOf(
  db: DbLike,
  bookingId: string,
): Promise<{ id: string; code: string; value: number; expiresAt: Date | null; weekdaysOnly: boolean } | null> {
  const [row] = await db
    .select({ id: promoCodes.id, code: promoCodes.code, value: promoCodes.value, expiresAt: promoCodes.expiresAt, days: promoCodes.bookingDays })
    .from(promoCodes)
    .where(and(eq(promoCodes.originBookingId, bookingId), eq(promoCodes.source, "reschedule"), eq(promoCodes.releasesOrigin, true), isNull(promoCodes.voidedAt)))
    .limit(1);
  return row ? { id: row.id, code: row.code, value: row.value, expiresAt: row.expiresAt, weekdaysOnly: row.days !== null } : null;
}

/** A booking that still stands with a reschedule code asked for is cancelled: the code goes with it (question 175). */
export async function voidPendingRescheduleCode(tx: DbLike, bookingId: string, now: Date): Promise<void> {
  await tx
    .update(promoCodes)
    // Taken off the booking too: its money never went into the code (`rescheduleCodeOf`).
    .set({ voidedAt: now, releasesOrigin: false, originBookingId: null })
    .where(and(eq(promoCodes.originBookingId, bookingId), eq(promoCodes.source, "reschedule"), eq(promoCodes.releasesOrigin, true), isNull(promoCodes.voidedAt)));
}

export interface CustomerCode extends PromoDef {
  code: string;
  photographyOnly: boolean;
  source: PromoSource;
  expiresAt: string | null;
}

/** The codes a customer can still use: the ones sent to their email address. */
export async function listCodesForEmail(db: DbLike, email: string, now: Date): Promise<CustomerCode[]> {
  const rows = await db
    .select()
    .from(promoCodes)
    .where(
      and(
        eq(promoCodes.email, email.trim().toLowerCase()),
        isNull(promoCodes.voidedAt),
        or(isNull(promoCodes.expiresAt), gt(promoCodes.expiresAt, now)),
      ),
    );
  return rows
    .filter((row) => (row.kind === "amount" ? row.value > 0 : row.usedCount < row.maxUses))
    .sort((a, b) => (a.expiresAt?.getTime() ?? Infinity) - (b.expiresAt?.getTime() ?? Infinity))
    .map((row) => ({
      code: row.code,
      kind: row.kind,
      value: row.value,
      photographyOnly: row.photographyOnly,
      source: row.source,
      expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
      days: readPromoDays(row.bookingDays),
    }));
}

/**
 * Spend a code as part of creating a booking. Runs inside the booking's
 * transaction. The conditions are checked again in the UPDATE itself, so two
 * bookings racing for the same code cannot both get it. Returns false when
 * the code can no longer cover `appliedCents`.
 */
export async function redeemPromo(tx: DbLike, promo: UsablePromo, appliedCents: number, now: Date): Promise<boolean> {
  const live = and(
    eq(promoCodes.id, promo.id),
    isNull(promoCodes.voidedAt),
    or(isNull(promoCodes.expiresAt), gt(promoCodes.expiresAt, now)),
  );
  const updated =
    promo.kind === "amount"
      ? await tx
          .update(promoCodes)
          .set({ value: sql`${promoCodes.value} - ${appliedCents}`, usedCount: sql`${promoCodes.usedCount} + 1` })
          .where(and(live, gte(promoCodes.value, appliedCents)))
          .returning({ id: promoCodes.id })
      : await tx
          .update(promoCodes)
          .set({ usedCount: sql`${promoCodes.usedCount} + 1` })
          .where(and(live, lt(promoCodes.usedCount, promoCodes.maxUses)))
          .returning({ id: promoCodes.id });
  return updated.length === 1;
}

/**
 * Undo `redeemPromo` after a booking did not go through (declined card,
 * cancellation). An amount code gets `appliedCents` back; the other kinds get
 * one use back.
 */
export async function restorePromo(tx: DbLike, promoId: string, kind: PromoKind, appliedCents: number): Promise<void> {
  await tx
    .update(promoCodes)
    .set(
      kind === "amount"
        ? { value: sql`${promoCodes.value} + ${appliedCents}`, usedCount: sql`greatest(${promoCodes.usedCount} - 1, 0)` }
        : { usedCount: sql`greatest(${promoCodes.usedCount} - 1, 0)` },
    )
    .where(eq(promoCodes.id, promoId));
}

/**
 * Put `cents` back on a code of credit, in the caller's transaction: what a booking moved to a day that costs less no
 * longer takes of it (follow-up 5, src/server/reprice.ts). The code was used, and stays used: only its amount grows.
 */
export async function addBackToCode(tx: DbLike, codeId: string, cents: number): Promise<void> {
  await tx
    .update(promoCodes)
    .set({ value: sql`${promoCodes.value} + ${cents}` })
    .where(and(eq(promoCodes.id, codeId), eq(promoCodes.kind, "amount")));
}

/**
 * A booking that was never made (its card was refused, or its hold on the
 * time ran out before it was paid) gives back what it spent of its code: an
 * amount, and a use.
 */
export async function giveBackUnmade(
  tx: DbLike,
  booking: { promoCodeId: string | null; promoDiscountCents: number; creditAppliedCents: number },
): Promise<void> {
  if (!booking.promoCodeId || booking.promoDiscountCents <= 0) return;
  await restorePromo(tx, booking.promoCodeId, booking.creditAppliedCents > 0 ? "amount" : "percent", booking.creditAppliedCents);
}

export interface IssuePromoInput {
  kind: PromoKind;
  value: number;
  source: PromoSource;
  photographyOnly?: boolean;
  email: string | null;
  expiresAt: Date | null;
  maxUses?: number;
  rescheduleGeneration?: number;
  originBookingId?: string | null;
  /** A reschedule code whose booking still stands until a booking paid with it is confirmed (question 175). */
  releasesOrigin?: boolean;
  /** For a free hour earned by visits: which one of the customer's it is. The database allows each once. */
  loyaltySeq?: number | null;
  note?: string;
  /** When it was issued: the moment of the change that issued it. The database's clock when left out. */
  issuedAt?: Date;
  /** Its text, when an owner named it (in capitals: `normalizeCode`). Otherwise the site makes one up. */
  code?: string;
  /** The client's name, for the code's name (SMI-RS-1203); looked up from their last booking when left out. */
  holderName?: string;
  /** The days a booking with it may be on (question 80); left out, any day. */
  bookingDays?: PromoDays | null;
  /** The studios and bundles, and the lengths, it is for (item 21 of the Website Fixes); left out, any. */
  forStudios?: string[][] | null;
  forLengths?: number[] | null;
}

const PREFIX: Record<PromoSource, string> = { loyalty: "THANKS", reschedule: "MOVE", manual: "VS", pet_fee: "PET", cancel: "CREDIT" };

/**
 * The kind letters of a client's code (the owners, 2026-12-03: "a consistent, short naming convention for automatically
 * generated codes"): a reschedule code RS, a cancellation's credit CC, a free hour LR, the pet fee's credit and credit an
 * owner gives a client SC. Null for a code with a random name: one not tied to an email address (a discount for
 * everyone, which a guessable name would hand out), and an owner's discount or free hour for one client, which is not
 * one of the owners' kinds.
 */
function kindLetters(input: IssuePromoInput, email: string | null): CodeKindLetters | null {
  if (!email) return null;
  if (input.source === "reschedule") return "RS";
  if (input.source === "cancel") return "CC";
  if (input.source === "loyalty") return "LR";
  if (input.source === "pet_fee") return "SC";
  return input.kind === "amount" ? "SC" : null;
}

/** The next free name for a client's code (SMI-RS-1203, then SMI-RS-1203-2 …), among every code ever made. */
async function namedCode(tx: DbLike, kind: CodeKindLetters, email: string, holderName: string | undefined, at: Date): Promise<string> {
  let name = holderName?.trim() ?? "";
  if (name === "") {
    const [last] = await tx
      .select({ name: bookings.customerName })
      .from(bookings)
      .where(sql`lower(${bookings.customerEmail}) = ${email}`)
      .orderBy(desc(bookings.createdAt))
      .limit(1);
    name = last?.name ?? "";
  }
  const base = codeNameBase(nameLetters(name, email), kind, localDateOf(at));
  const taken = await tx
    .select({ code: promoCodes.code })
    .from(promoCodes)
    .where(or(eq(promoCodes.code, base), like(promoCodes.code, `${base}-%`)));
  return firstFreeName(base, taken.map((row) => row.code));
}

/**
 * Create a new code. Returns null when the code already exists: one for the
 * same origin booking and source, or the same numbered free hour of the same
 * customer (the database allows only one of each), which makes issuing safe
 * to repeat.
 */
export async function issuePromo(tx: DbLike, given: IssuePromoInput): Promise<{ id: string; code: string } | null> {
  let input = given;
  const email = input.email ? input.email.trim().toLowerCase() : null;
  const letters = kindLetters(input, email);
  for (let attempt = 0; attempt < 6; attempt++) {
    const made =
      input.code ?? (letters && email ? await namedCode(tx, letters, email, input.holderName, input.issuedAt ?? new Date()) : randomCode(PREFIX[input.source]));
    // ON CONFLICT DO NOTHING instead of catching an error: a failed statement
    // would abort the surrounding transaction.
    const rows = await tx
      .insert(promoCodes)
      .values({
        code: made,
        kind: input.kind,
        value: input.value,
        issuedCents: input.value,
        source: input.source,
        photographyOnly: input.photographyOnly ?? false,
        email,
        expiresAt: input.expiresAt,
        maxUses: input.maxUses ?? 1,
        rescheduleGeneration: input.rescheduleGeneration ?? 0,
        originBookingId: input.originBookingId ?? null,
        releasesOrigin: input.releasesOrigin ?? false,
        loyaltySeq: input.loyaltySeq ?? null,
        note: input.note ?? "",
        bookingDays: isLimiting(input.bookingDays) ? input.bookingDays : null,
        forStudios: input.forStudios && input.forStudios.length > 0 ? input.forStudios : null,
        forLengths: input.forLengths && input.forLengths.length > 0 ? input.forLengths : null,
        ...(input.issuedAt ? { createdAt: input.issuedAt } : {}),
      })
      .onConflictDoNothing()
      .returning({ id: promoCodes.id, code: promoCodes.code });
    if (rows[0]) return rows[0];
    // The code an owner named is taken: there is no other to try.
    if (input.code !== undefined) return null;

    if (input.loyaltySeq != null && email) {
      const numbered = await tx
        .select({ id: promoCodes.id })
        .from(promoCodes)
        .where(and(eq(promoCodes.email, email), eq(promoCodes.loyaltySeq, input.loyaltySeq)))
        .limit(1);
      if (numbered.length > 0) return null; // this free hour of this customer was already sent
    }
    if (input.originBookingId) {
      const existing = await tx
        .select({ id: promoCodes.id })
        .from(promoCodes)
        .where(and(eq(promoCodes.originBookingId, input.originBookingId), eq(promoCodes.source, input.source)))
        .limit(1);
      if (existing.length > 0) {
        if (input.loyaltySeq == null) return null; // already issued for this booking
        // The visit already stands for another of this customer's free hours (their stamps were corrected
        // since). This one is still owed: it is sent without naming a visit.
        input = { ...input, originBookingId: null };
        continue;
      }
    }
    // Otherwise the code's text collided with an existing one (a random one, or a name taken at the same moment); try another.
  }
  throw new Error("Could not generate a unique code.");
}

/**
 * The reschedule code a booking's money went into when its customer released
 * it (`requestRescheduleCode`): what is left on it is that money still,
 * whether the code can be spent or the owner cancelled it, and what was spent
 * of it cannot come back. Null for a booking never released so.
 */
/** The reschedule code a booking's money went into when it was released (`rescheduleCodeOf`). */
export type RescheduleCode = { id: string; code: string; valueCents: number; voided: boolean; expiresAt: Date | null };

/** Whether what is left on a reschedule code can still be spent: not cancelled, not expired. */
export const spendable = (code: RescheduleCode, now: Date) => !code.voided && (code.expiresAt === null || code.expiresAt.getTime() > now.getTime());

export async function rescheduleCodeOf(db: DbLike, bookingId: string): Promise<RescheduleCode | null> {
  const [code] = await db
    .select({ id: promoCodes.id, code: promoCodes.code, valueCents: promoCodes.value, voidedAt: promoCodes.voidedAt, expiresAt: promoCodes.expiresAt })
    .from(promoCodes)
    // Not a code asked for whose booking still stands (question 175): that booking's money is still the booking's.
    .where(and(eq(promoCodes.originBookingId, bookingId), eq(promoCodes.source, "reschedule"), eq(promoCodes.releasesOrigin, false)))
    .limit(1);
  return code ? { id: code.id, code: code.code, valueCents: code.valueCents, voided: code.voidedAt !== null, expiresAt: code.expiresAt } : null;
}

/**
 * What became of a code of studio credit: how much of it was used
 * (`usedCents`: what it was issued for less what is left, whatever became of
 * the bookings it paid for, moved, cancelled after their visit, or refunded
 * from), and whether what is left can still be spent.
 */
export async function codeStanding(db: DbLike, codeId: string, now: Date): Promise<{ code: string; usedCents: number; usable: boolean }> {
  const [code] = await db.select().from(promoCodes).where(eq(promoCodes.id, codeId)).limit(1);
  if (!code) return { code: "", usedCents: 0, usable: false };
  const usable = code.voidedAt === null && code.value > 0 && (code.expiresAt === null || code.expiresAt.getTime() > now.getTime());
  return { code: code.code, usedCents: Math.max(0, (code.issuedCents ?? code.value) - code.value), usable };
}

/**
 * Take a refund of a released booking off its reschedule code, in the
 * caller's transaction: the money comes back once, on the code or as a
 * refund. False when the code no longer holds that much (spent meanwhile).
 */
export async function takeOffRescheduleCode(tx: DbLike, codeId: string, cents: number): Promise<boolean> {
  const taken = await tx
    .update(promoCodes)
    .set({ value: sql`${promoCodes.value} - ${cents}` })
    .where(and(eq(promoCodes.id, codeId), gte(promoCodes.value, cents)))
    .returning({ id: promoCodes.id });
  return taken.length > 0;
}
