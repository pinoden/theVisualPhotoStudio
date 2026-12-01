import { and, asc, eq, notInArray } from "drizzle-orm";
import { bookings, promoCodes } from "@/db/schema";
import type { DbLike } from "@/db/client";
import { labelOf, type LabelKey } from "@/lib/domain/labels";
import type { PromoKind } from "@/lib/domain/pricing";
import { toBookingViews } from "./bookings";

/**
 * A code's history of use (the owners' Website Fixes of 2026-11-30, item 21: "When I click on an individual code, I
 * want to see: client name and email address; date the code was used; appointment date and time; studio and
 * appointment type; discount or credit amount applied; appointment status; total number of times the code has been
 * used; remaining balance or uses"): every booking made with it, the earliest first, each linked to its appointment.
 * A checkout that was never finished is left out. For the owners' Codes page.
 */
export interface CodeUse {
  ref: string;
  customerName: string;
  customerEmail: string;
  /** When the booking was made with it. */
  usedAt: string;
  startAt: string;
  endAt: string;
  studios: string[];
  /** "Studio rental", "Photography session" or "Content creation session". */
  type: "rental" | "photography" | "content";
  /** What the code took off or paid, in cents. */
  appliedCents: number;
  label: LabelKey;
}

export interface CodeUsage {
  id: string;
  code: string;
  kind: PromoKind;
  value: number;
  usedCount: number;
  maxUses: number;
  issuedCents: number | null;
  expiresAt: string | null;
  voided: boolean;
  uses: CodeUse[];
}

export async function codeUsage(db: DbLike, id: string): Promise<CodeUsage | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [code] = await db.select().from(promoCodes).where(eq(promoCodes.id, id)).limit(1);
  if (!code) return null;
  const rows = await db
    .select()
    .from(bookings)
    .where(and(eq(bookings.promoCodeId, code.id), notInArray(bookings.status, ["pending_payment", "expired"])))
    .orderBy(asc(bookings.createdAt));
  const views = await toBookingViews(db, rows);
  return {
    id: code.id,
    code: code.code,
    kind: code.kind,
    value: code.value,
    usedCount: code.usedCount,
    maxUses: code.maxUses,
    issuedCents: code.issuedCents,
    expiresAt: code.expiresAt ? code.expiresAt.toISOString() : null,
    voided: code.voidedAt !== null,
    uses: rows.map((row, index) => ({
      ref: row.ref,
      customerName: row.customerName,
      customerEmail: row.customerEmail,
      usedAt: row.createdAt.toISOString(),
      startAt: row.startAt.toISOString(),
      endAt: row.endAt.toISOString(),
      studios: views[index].studios.map((studio) => studio.name),
      type: views[index].photography ? (views[index].photography!.service === "content" ? "content" : "photography") : "rental",
      appliedCents: row.promoDiscountCents,
      label: labelOf(row),
    })),
  };
}
