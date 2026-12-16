import { and, eq, gte, isNotNull, isNull, notLike, or, sql } from "drizzle-orm";
import { bookings, loyaltyLedger, loyaltyMembers, promoCodes } from "@/db/schema";
import { queryRows, type DbLike } from "@/db/client";
import { can } from "@/lib/abilities";
import { ACUITY_HISTORY_SOURCE } from "@/lib/acuity";
import type { AuthUser } from "./auth";
import { standingFrom, type ClientStanding } from "./loyalty";
import { listAllRewards, type Reward, type RewardStatus } from "./rewards";
import { loadSettings, loyaltyStart } from "./settings";
import { localDateOf } from "./tz";

/**
 * The admin's Loyalty page (question 160, the owners' request of 2026-12-03): the whole program in one place, every
 * client's stamps and every free hour, by code or by client, with a search and filters.
 *
 * It reads what the customer pages read, for everyone at once: the same rule (`loyaltyStanding`), the same visits
 * (completed, since loyalty last started, not Acuity's history) and the same statuses (`listAllRewards`). The changes
 * by hand stay on each customer's page, where they are made with a reason.
 *
 * Who may see it: whoever may see the customers (owners, and attendants or photographers the owners allow).
 */

export interface LoyaltyClient {
  email: string;
  /** The name on their latest booking, or "" for someone who only holds a code. */
  name: string;
  standing: ClientStanding;
  /** Their free hours, newest first. */
  rewards: Reward[];
}

export interface LoyaltyOverview {
  /** Clients with a stamp or a free hour, or enrolled by hand; and how many of them are in the old program. */
  enrolled: number;
  old: number;
  issued: number;
  redeemed: number;
  /** Available: issued, not used, not expired, not canceled. */
  unused: number;
  expired: number;
  cancelled: number;
}

export interface LoyaltyPage {
  overview: LoyaltyOverview;
  clients: LoyaltyClient[];
  /** Every free hour, newest first, with its client. */
  rewards: (Reward & { email: string; name: string })[];
  visitsPerReward: number;
}

/** Everyone in the loyalty program, with their stamps and free hours; null for a viewer who may not see customers. */
export async function loadLoyaltyPage(db: DbLike, viewer: AuthUser, now: Date): Promise<LoyaltyPage | null> {
  const settings = await loadSettings(db);
  if (!can(viewer, "seeCustomers", settings)) return null;
  const since = loyaltyStart(settings);

  const visits = await db
    .select({ id: bookings.id, email: bookings.customerEmail, startAt: bookings.startAt, codeKind: promoCodes.kind, photographerId: bookings.photographerId })
    .from(bookings)
    .leftJoin(promoCodes, eq(promoCodes.id, bookings.promoCodeId))
    .where(
      and(
        eq(bookings.status, "completed"),
        since ? gte(bookings.startAt, since) : undefined,
        or(isNull(bookings.importedFrom), notLike(bookings.importedFrom, `${ACUITY_HISTORY_SOURCE}:%`)),
      ),
    );
  const changes = await db
    .select({ email: loyaltyLedger.email, stamps: loyaltyLedger.stamps, at: loyaltyLedger.createdAt })
    .from(loyaltyLedger)
    .where(and(eq(loyaltyLedger.kind, "stamps"), since ? gte(loyaltyLedger.createdAt, since) : undefined));
  const members = await db.select().from(loyaltyMembers);
  const imported = await db.selectDistinct({ email: bookings.customerEmail }).from(bookings).where(isNotNull(bookings.importedFrom));
  const names = await queryRows<{ email: string; name: string }>(
    db,
    sql`select customer_email as email, (array_agg(customer_name order by created_at desc))[1] as name
        from bookings where status not in ('pending_payment', 'expired') group by customer_email`,
  );
  const allRewards = await listAllRewards(db, now);

  const nameOf = new Map(names.map((row) => [row.email, row.name]));
  const visitsOf = new Map<string, typeof visits>();
  for (const visit of visits) visitsOf.set(visit.email, [...(visitsOf.get(visit.email) ?? []), visit]);
  const changesOf = new Map<string, typeof changes>();
  for (const change of changes) changesOf.set(change.email, [...(changesOf.get(change.email) ?? []), change]);
  const chosenOf = new Map(members.map((row) => [row.email, row]));
  const before = new Set(imported.map((row) => row.email));
  const rewardsOf = new Map<string, Reward[]>();
  for (const reward of allRewards) if (reward.email) rewardsOf.set(reward.email, [...(rewardsOf.get(reward.email) ?? []), reward]);

  const emails = new Set([...visitsOf.keys(), ...changesOf.keys(), ...chosenOf.keys(), ...rewardsOf.keys()]);
  const clients: LoyaltyClient[] = [];
  for (const email of emails) {
    const standing = standingFrom(settings, {
      visits: (visitsOf.get(email) ?? []).map((row) => ({
        bookingId: row.id,
        day: localDateOf(row.startAt),
        startAt: row.startAt.getTime(),
        usedFreeHour: row.codeKind === "free_hour",
        photography: row.photographerId !== null,
      })),
      changes: changesOf.get(email) ?? [],
      chosen: chosenOf.get(email) ?? null,
      before: before.has(email),
    });
    const rewards = rewardsOf.get(email) ?? [];
    // A client whose only visits were photography sessions, or whose stamps were all taken away, holds nothing.
    if (standing.stamps === 0 && rewards.length === 0 && !chosenOf.has(email)) continue;
    clients.push({ email, name: nameOf.get(email) ?? "", standing, rewards });
  }
  clients.sort((a, b) => b.standing.stamps - a.standing.stamps || (a.name || a.email).localeCompare(b.name || b.email));

  const count = (status: RewardStatus) => allRewards.filter((reward) => reward.status === status).length;
  return {
    overview: {
      enrolled: clients.filter((client) => client.standing.program).length,
      old: clients.filter((client) => client.standing.program === "old").length,
      issued: allRewards.length,
      redeemed: count("redeemed"),
      unused: count("available"),
      expired: count("expired"),
      cancelled: count("cancelled"),
    },
    clients,
    rewards: allRewards.map((reward) => ({ ...reward, name: nameOf.get(reward.email) ?? "" })),
    visitsPerReward: settings.loyaltyVisits,
  };
}

export interface LoyaltyFilters {
  /** A name, an email address or a code, or part of one. */
  q: string;
  status: RewardStatus | "";
  /** Issued on or after, and on or before: studio dates, "" for open. */
  from: string;
  to: string;
}

/** The free hours that match the filters. */
export function filterRewards(rewards: LoyaltyPage["rewards"], filters: LoyaltyFilters): LoyaltyPage["rewards"] {
  const term = filters.q.trim().toLowerCase();
  return rewards.filter((reward) => {
    if (filters.status && reward.status !== filters.status) return false;
    const day = localDateOf(new Date(reward.issuedAt));
    if (filters.from && day < filters.from) return false;
    if (filters.to && day > filters.to) return false;
    return !term || reward.code.toLowerCase().includes(term) || reward.email.includes(term) || reward.name.toLowerCase().includes(term);
  });
}

/**
 * The clients that match: by name, email or one of their codes; with `status`, those holding a free hour in it; with
 * dates, those with a free hour issued in them.
 */
export function filterClients(clients: LoyaltyClient[], filters: LoyaltyFilters): LoyaltyClient[] {
  const term = filters.q.trim().toLowerCase();
  const dated = filters.status !== "" || filters.from !== "" || filters.to !== "";
  return clients.filter((client) => {
    const matching = client.rewards.filter((reward) => {
      if (filters.status && reward.status !== filters.status) return false;
      const day = localDateOf(new Date(reward.issuedAt));
      return (!filters.from || day >= filters.from) && (!filters.to || day <= filters.to);
    });
    if (dated && matching.length === 0) return false;
    return (
      !term ||
      client.email.includes(term) ||
      client.name.toLowerCase().includes(term) ||
      client.rewards.some((reward) => reward.code.toLowerCase().includes(term))
    );
  });
}
