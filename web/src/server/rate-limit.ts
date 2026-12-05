import { lt, sql } from "drizzle-orm";
import type { DbLike } from "@/db/client";
import { rateLimitHits } from "@/db/schema";

export interface RateLimit {
  /** What is counted, and from whom: "booking:203.0.113.7". */
  key: string;
  max: number;
  windowMs: number;
}

/**
 * Count one request against `limit`, in the database, so that every copy of the server counts against the same limit
 * (the security review of 2026-11-19: on Vercel each copy kept its own count). Fixed windows: a key gets `max` requests
 * in each `windowMs` from the epoch. The count goes up in one statement, so requests at the same moment are each counted.
 */
export async function limitRate(db: DbLike, limit: RateLimit, now: Date): Promise<{ allowed: boolean; retryAfterMs: number }> {
  const start = Math.floor(now.getTime() / limit.windowMs) * limit.windowMs;
  const [row] = await db
    .insert(rateLimitHits)
    .values({ key: limit.key.slice(0, 200), windowStart: new Date(start), count: 1 })
    .onConflictDoUpdate({ target: [rateLimitHits.key, rateLimitHits.windowStart], set: { count: sql`${rateLimitHits.count} + 1` } })
    .returning({ count: rateLimitHits.count });
  const allowed = row.count <= limit.max;
  return { allowed, retryAfterMs: allowed ? 0 : start + limit.windowMs - now.getTime() };
}

/** Remove the counts of windows that ended more than a day ago. From the scheduled task. */
export async function pruneRateLimits(db: DbLike, now: Date): Promise<number> {
  const removed = await db.delete(rateLimitHits).where(lt(rateLimitHits.windowStart, new Date(now.getTime() - 2 * 86_400_000))).returning({ key: rateLimitHits.key });
  return removed.length;
}

/** The address a request came from: the first of x-forwarded-for, which Vercel sets itself. */
export function clientAddress(headers: { get(name: string): string | null }): string {
  return headers.get("x-forwarded-for")?.split(",")[0].trim().slice(0, 64) || "unknown";
}
