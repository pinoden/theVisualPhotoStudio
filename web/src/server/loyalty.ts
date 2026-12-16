import { and, desc, eq, gte, inArray, isNotNull, isNull, notLike, or, sql } from "drizzle-orm";
import { bookings, loyaltyLedger, loyaltyMembers, promoCodes } from "@/db/schema";
import type { DbLike } from "@/db/client";
import { ACUITY_HISTORY_SOURCE } from "@/lib/acuity";
import { loyaltyMembership, loyaltyStanding, type LoyaltyProgram, type LoyaltyStanding, type LoyaltyVisit } from "@/lib/domain/loyalty";
import { freeHourEmail, queueEmail } from "./email";
import { issuePromo } from "./promos";
import { loyaltyStart, type Settings } from "./settings";
import { formatInstant, localDateOf } from "./tz";

/**
 * The loyalty reward: one free hour for every `loyaltyVisits` visits on
 * separate days. The rule itself is in `src/lib/domain/loyalty.ts`; this file
 * reads a customer's visits and sends what they have earned.
 *
 * A free hour is a single-use code of kind `free_hour`, emailed to the
 * customer. Each one stays valid for `loyaltyValidDays` on its own, and a
 * customer can hold several. Checkout takes one code, so one booking uses one
 * free hour.
 *
 * Loyalty switched off and on again starts over (the owner's answer of
 * 2026-11-17): stamps are counted from `loyaltyStartedAt`, so visits and
 * changes by hand from before it are left out. Free hours sent before it
 * stay valid, and keep their numbers.
 */

/** What one reward is worth: the minutes of one studio that are free. */
export const FREE_HOUR_MINUTES = 60;

const DAY = 86_400_000;

export type LoyaltySettings = Pick<Settings, "loyaltyVisits" | "loyaltyStartedAt" | "loyaltyOldProgramVisits" | "loyaltyOldProgramBefore">;

export interface ClientStanding extends LoyaltyStanding {
  /** Null: not in the program, so nothing is counted. */
  program: LoyaltyProgram | null;
}

/**
 * One client's standing from what is kept of them: their completed visits, the changes made by hand, the program the
 * studio set for them, and whether they had an appointment before this website.
 */
export function standingFrom(
  settings: LoyaltySettings,
  client: {
    visits: LoyaltyVisit[];
    changes: { stamps: number; at: Date }[];
    chosen: { program: LoyaltyProgram; since: Date } | null;
    before: boolean;
  },
): ClientStanding {
  const firstDays = [
    ...client.visits.filter((visit) => !visit.usedFreeHour && !visit.photography).map((visit) => visit.day),
    ...client.changes.filter((change) => change.stamps > 0).map((change) => localDateOf(change.at)),
  ].sort();
  const member = loyaltyMembership({ chosen: client.chosen, before: client.before, firstStampDay: firstDays[0] ?? null, cutoff: settings.loyaltyOldProgramBefore || null });
  if (!member) return { ...loyaltyStanding([], 0), program: null };
  const from = member.countFrom?.getTime() ?? 0;
  const standing = loyaltyStanding(
    client.visits.filter((visit) => visit.startAt >= from),
    settings.loyaltyVisits,
    client.changes.reduce((sum, change) => sum + change.stamps, 0),
    member.program === "old" ? settings.loyaltyOldProgramVisits : settings.loyaltyVisits,
  );
  return { ...standing, program: member.program };
}

/**
 * Where a customer stands: the days that count, the stamps an administrator
 * changed by hand, and the free hours earned. Customers are told apart by
 * email address. Only completed visits count, so a cancelled booking or a
 * no-show adds nothing, and photography sessions do not count (the rule is in
 * the domain function). After loyalty was switched off and on again, only
 * visits that began since then count, and only the changes made since. A past
 * visit brought in from Acuity's history counts for nothing until the owners
 * say otherwise (question 51 in ProjectLibrary.md): it is shown, not counted.
 * Only an enrolled client collects stamps (`loyaltyMembership`).
 */
export async function loyaltyStandingOf(db: DbLike, email: string, settings: LoyaltySettings): Promise<ClientStanding> {
  const address = email.trim().toLowerCase();
  const since = loyaltyStart(settings);
  const rows = await db
    .select({ id: bookings.id, startAt: bookings.startAt, codeKind: promoCodes.kind, photographerId: bookings.photographerId })
    .from(bookings)
    .leftJoin(promoCodes, eq(promoCodes.id, bookings.promoCodeId))
    .where(
      and(
        eq(bookings.customerEmail, address),
        eq(bookings.status, "completed"),
        since ? gte(bookings.startAt, since) : undefined,
        or(isNull(bookings.importedFrom), notLike(bookings.importedFrom, `${ACUITY_HISTORY_SOURCE}:%`)),
      ),
    );
  const changes = await db
    .select({ stamps: loyaltyLedger.stamps, at: loyaltyLedger.createdAt })
    .from(loyaltyLedger)
    .where(and(eq(loyaltyLedger.email, address), eq(loyaltyLedger.kind, "stamps"), since ? gte(loyaltyLedger.createdAt, since) : undefined));
  const [chosen] = await db.select().from(loyaltyMembers).where(eq(loyaltyMembers.email, address)).limit(1);
  const [imported] = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.customerEmail, address), isNotNull(bookings.importedFrom)))
    .limit(1);
  return standingFrom(settings, {
    visits: rows.map((row) => ({
      bookingId: row.id,
      day: localDateOf(row.startAt),
      startAt: row.startAt.getTime(),
      usedFreeHour: row.codeKind === "free_hour",
      photography: row.photographerId !== null,
    })),
    changes,
    chosen: chosen ?? null,
    before: imported !== undefined,
  });
}

export interface StampChange {
  at: string;
  /** Stamps added (positive) or taken away (negative). */
  stamps: number;
  reason: string;
  /** The administrator who made the change. */
  actor: string;
}

/**
 * The changes an administrator made to a customer's stamps by hand, newest
 * first. With `since`, only those made from then on: the ones that count
 * after loyalty started over.
 */
export async function listStampChanges(db: DbLike, email: string, since: Date | null = null): Promise<StampChange[]> {
  const rows = await db
    .select()
    .from(loyaltyLedger)
    .where(
      and(
        eq(loyaltyLedger.email, email.trim().toLowerCase()),
        eq(loyaltyLedger.kind, "stamps"),
        since ? gte(loyaltyLedger.createdAt, since) : undefined,
      ),
    )
    .orderBy(desc(loyaltyLedger.createdAt));
  return rows.map((row) => ({ at: row.createdAt.toISOString(), stamps: row.stamps, reason: row.reason, actor: row.actor }));
}

/**
 * Free hours ever sent to this address for its visits: how many before
 * loyalty started over, and how many since. Used, expired and cancelled ones
 * count too. While loyalty has never started over, all of them are "since".
 */
async function freeHoursSentTo(db: DbLike, email: string, since: Date | null): Promise<{ before: number; since: number }> {
  const [row] = await db
    .select({
      all: sql<number>`count(*)::int`,
      since: since ? sql<number>`(count(*) filter (where ${promoCodes.createdAt} >= ${since.toISOString()}::timestamptz))::int` : sql<number>`count(*)::int`,
    })
    .from(promoCodes)
    .where(and(eq(promoCodes.email, email), eq(promoCodes.source, "loyalty"), eq(promoCodes.kind, "free_hour")));
  return { before: row.all - row.since, since: row.since };
}

/**
 * Send a customer the free hours they have earned and not yet been sent, and
 * return how many that was. Runs in the caller's transaction.
 *
 * Safe to repeat, and safe to run twice at once. What is owed is the number
 * earned less the number sent, both counted since loyalty last started, so a
 * visit that stops counting later (a late no-show) cannot lead to a second
 * reward for the same five days. And each free hour is numbered (a customer's
 * first, second, third, over every start of loyalty), and the database allows
 * each number once per customer, so two runs cannot both send it.
 */
export async function sendEarnedFreeHours(
  tx: DbLike,
  customer: { email: string; name: string },
  deps: { now: Date; baseUrl: string; settings: LoyaltySettings & Pick<Settings, "loyaltyValidDays"> },
): Promise<number> {
  const email = customer.email.trim().toLowerCase();
  const standing = await loyaltyStandingOf(tx, email, deps.settings);
  const alreadySent = await freeHoursSentTo(tx, email, loyaltyStart(deps.settings));
  // A free hour that visits of test mode helped to earn (a server in test mode beside the live one) is test mode's: a
  // code is of its booking's kind of money (`moneyKindOfCode`), so such a visit stands for it, a real booking refuses
  // it, and clearing test mode removes it. Which visits a free hour counted: the days the milestones are taken from.
  const kinds = new Map(
    standing.days.length > 0
      ? (
          await tx
            .select({ id: bookings.id, kind: bookings.moneyKind })
            .from(bookings)
            .where(inArray(bookings.id, standing.days.map((day) => day.bookingId)))
        ).map((row) => [row.id, row.kind])
      : [],
  );
  // The stamps that made up free hour `index`: from the one after the hour before it, up to the one that completed it.
  const stampsAt = (index: number) => (index < 0 ? 0 : standing.firstAt + index * deps.settings.loyaltyVisits);
  const testVisitOf = (index: number) =>
    standing.days
      .slice(Math.max(0, stampsAt(index - 1) - standing.adjustment), Math.max(0, stampsAt(index) - standing.adjustment))
      .find((day) => kinds.get(day.bookingId) === "test");
  // The visit that completed it, as always; a visit of test mode in its place only when the one that completed it is real.
  const originOf = (index: number) => {
    const milestone = standing.milestones[index];
    return milestone && kinds.get(milestone) === "live" ? (testVisitOf(index)?.bookingId ?? milestone) : milestone;
  };

  let sent = 0;
  for (let index = alreadySent.since; index < standing.earned; index++) {
    const visitsFor = index === 0 ? standing.firstAt : deps.settings.loyaltyVisits;
    const expiresAt = new Date(deps.now.getTime() + deps.settings.loyaltyValidDays * DAY);
    const promo = await issuePromo(tx, {
      kind: "free_hour",
      value: FREE_HOUR_MINUTES,
      source: "loyalty",
      email,
      expiresAt,
      originBookingId: originOf(index),
      loyaltySeq: alreadySent.before + index + 1,
      note: `Free hour for ${visitsFor} visits`,
      issuedAt: deps.now,
    });
    if (!promo) continue; // another run sent this one
    await queueEmail(
      tx,
      freeHourEmail({
        to: email,
        name: customer.name,
        code: promo.code,
        visits: visitsFor,
        expires: formatInstant(expiresAt),
        bookUrl: `${deps.baseUrl.replace(/\/$/, "")}/book`,
      }),
    );
    sent++;
  }
  return sent;
}
