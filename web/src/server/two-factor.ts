import { createHash, randomBytes, randomInt } from "node:crypto";
import { and, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { sessions, trustedDevices, twoFactorRecoveryCodes, users } from "@/db/schema";
import type { Db, DbLike } from "@/db/client";
import { worksInAdmin } from "@/lib/abilities";
import type { AuthUser } from "./auth";
import { newTotpSecret, otpauthUrl, totpStepOf } from "./totp";

/**
 * Two-factor sign-in for the admin (question 173, the owners' answer of 2026-12-08: "Everyone should use two-factor
 * authentication. Allow devices to be remembered for 30 days."; the way proposed in question 100). Everyone who works
 * in the admin (owners, attendants, photographers) signs in with the emailed code, then a code from an authenticator
 * app on their phone, set up once with a QR code, with ten recovery codes for a lost phone. A device can be remembered
 * for 30 days: the app's code is then not asked there. An owner can reset another person's app (Admin → Staff).
 * Clients' accounts are unchanged. A session is "complete" once its second step was passed (`sessions.second_factor_at`):
 * until then the admin's pages send the person to /account/two-factor.
 */

const TRUST_DAYS = 30;
/** The cookie of a device remembered for the second step. */
export const DEVICE_COOKIE = "vs_device";
const RECOVERY_CODES = 10;
const MAX_TRIES = 5;
const ISSUER = "The Visuals Photo Studio";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/**
 * Addresses the browser tests sign in with, which skip the second step (`TWO_FACTOR_EXEMPT_DOMAINS`, set only by
 * playwright.config.ts). Never on the live site: Vercel's Production ignores it.
 */
export function exemptFromTwoFactor(email: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.VERCEL_ENV === "production") return false;
  const domains = (env.TWO_FACTOR_EXEMPT_DOMAINS ?? "").split(",").map((d) => d.trim().toLowerCase()).filter(Boolean);
  const domain = email.slice(email.lastIndexOf("@") + 1);
  return domains.includes(domain);
}

/** Whether this person must pass the second step: everyone who works in the admin. */
export function needsTwoFactor(user: Pick<AuthUser, "role" | "email">, env?: NodeJS.ProcessEnv): boolean {
  return worksInAdmin(user.role) && !exemptFromTwoFactor(user.email, env);
}

export interface TwoFactorState {
  /** The app is set up and confirmed. */
  enabled: boolean;
  /** Being set up: the secret to show, as text and as the address in the QR code. */
  setup: { secret: string; url: string } | null;
  recoveryLeft: number;
}

/** Where this person stands; a secret is made for one who has none, to set the app up with. */
export async function twoFactorState(db: DbLike, user: Pick<AuthUser, "id" | "email">): Promise<TwoFactorState> {
  const [row] = await db.select({ secret: users.totpSecret, enabledAt: users.totpEnabledAt }).from(users).where(eq(users.id, user.id)).limit(1);
  if (row?.enabledAt) {
    const [{ left }] = await db
      .select({ left: sql<number>`count(*)::int` })
      .from(twoFactorRecoveryCodes)
      .where(and(eq(twoFactorRecoveryCodes.userId, user.id), isNull(twoFactorRecoveryCodes.usedAt)));
    return { enabled: true, setup: null, recoveryLeft: left };
  }
  let secret = row?.secret ?? null;
  if (!secret) {
    secret = newTotpSecret();
    // Only one secret is ever being set up: two pages opened at once show the same one.
    const [made] = await db
      .update(users)
      .set({ totpSecret: secret })
      .where(and(eq(users.id, user.id), isNull(users.totpSecret)))
      .returning({ secret: users.totpSecret });
    if (!made) secret = (await db.select({ secret: users.totpSecret }).from(users).where(eq(users.id, user.id)))[0].secret!;
  }
  return { enabled: false, setup: { secret, url: otpauthUrl(secret, user.email, ISSUER) }, recoveryLeft: 0 };
}

export type SecondStepResult =
  | { ok: true; recoveryCodes: string[] | null; deviceToken: string | null; deviceExpiresAt: Date | null }
  | { ok: false; message: string };

/** "4F7K-2Q9M": ten characters that cannot be mistaken for one another. */
function newRecoveryCode(): string {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const pick = () => Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join("");
  return `${pick()}-${pick()}`;
}

/**
 * The second step, for the session `sessionToken`: the app's code (which also confirms an app being set up, and then
 * gives the recovery codes, once), or a recovery code. With `remember`, the device is trusted for 30 days.
 */
export async function passSecondStep(
  db: Db,
  user: Pick<AuthUser, "id">,
  sessionTokenHash: string,
  typed: string,
  remember: boolean,
  now: Date,
): Promise<SecondStepResult> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(users).where(eq(users.id, user.id)).for("update").limit(1);
    if (!row?.totpSecret) return { ok: false, message: "Set up your authenticator app first." };
    if (row.totpTries >= MAX_TRIES && row.totpLockedUntil && row.totpLockedUntil > now) {
      return { ok: false, message: "Too many wrong codes. Please wait 15 minutes, or ask an owner to reset your app." };
    }
    const code = typed.trim().toUpperCase();
    let recoveryCodes: string[] | null = null;
    const step = /^\d{3}\s?\d{3}$/.test(code) ? totpStepOf(row.totpSecret, code, now) : null;
    let passed = step !== null && (row.totpLastStep === null || step > row.totpLastStep);
    if (!passed && row.totpEnabledAt && /^[2-9A-Z]{4}-?[2-9A-Z]{4}$/.test(code)) {
      const normal = code.includes("-") ? code : `${code.slice(0, 4)}-${code.slice(4)}`;
      const [used] = await tx
        .update(twoFactorRecoveryCodes)
        .set({ usedAt: now })
        .where(and(eq(twoFactorRecoveryCodes.userId, user.id), eq(twoFactorRecoveryCodes.codeHash, sha256(`${user.id}:${normal}`)), isNull(twoFactorRecoveryCodes.usedAt)))
        .returning({ id: twoFactorRecoveryCodes.id });
      passed = Boolean(used);
    }
    if (!passed) {
      // A lock that has run out starts the count again: five wrong codes in a row lock it, not one more after the wait
      // (the tester's pass B of 2026-12-11, D4).
      const lockOver = row.totpLockedUntil !== null && row.totpLockedUntil <= now;
      const tries = (lockOver ? 0 : row.totpTries) + 1;
      await tx
        .update(users)
        .set({ totpTries: tries, totpLockedUntil: tries >= MAX_TRIES ? new Date(now.getTime() + 15 * 60_000) : lockOver ? null : row.totpLockedUntil })
        .where(eq(users.id, user.id));
      return { ok: false, message: "That code is not right. Type the 6 digits your app shows now, or one of your recovery codes." };
    }
    await tx
      .update(users)
      .set({ totpTries: 0, totpLockedUntil: null, ...(step !== null ? { totpLastStep: step } : {}), ...(row.totpEnabledAt ? {} : { totpEnabledAt: now }) })
      .where(eq(users.id, user.id));
    if (!row.totpEnabledAt) {
      recoveryCodes = Array.from({ length: RECOVERY_CODES }, newRecoveryCode);
      await tx.delete(twoFactorRecoveryCodes).where(eq(twoFactorRecoveryCodes.userId, user.id));
      await tx.insert(twoFactorRecoveryCodes).values(recoveryCodes.map((c) => ({ userId: user.id, codeHash: sha256(`${user.id}:${c}`) })));
    }
    await tx.update(sessions).set({ secondFactorAt: now }).where(eq(sessions.tokenHash, sessionTokenHash));
    let deviceToken: string | null = null;
    let deviceExpiresAt: Date | null = null;
    if (remember) {
      deviceToken = randomBytes(32).toString("base64url");
      deviceExpiresAt = new Date(now.getTime() + TRUST_DAYS * 86_400_000);
      await tx.insert(trustedDevices).values({ userId: user.id, tokenHash: sha256(deviceToken), expiresAt: deviceExpiresAt, createdAt: now });
    }
    return { ok: true, recoveryCodes, deviceToken, deviceExpiresAt };
  });
}

/** Whether `deviceToken` is a device this person trusted, not yet past its 30 days. */
export async function isTrustedDevice(db: DbLike, userId: string, deviceToken: string | undefined, now: Date): Promise<boolean> {
  if (!deviceToken || deviceToken.length < 20 || deviceToken.length > 200) return false;
  const [row] = await db
    .select({ id: trustedDevices.id })
    .from(trustedDevices)
    .where(and(eq(trustedDevices.userId, userId), eq(trustedDevices.tokenHash, sha256(deviceToken)), gt(trustedDevices.expiresAt, now)))
    .limit(1);
  return Boolean(row);
}

/**
 * An owner resets someone's app (a lost phone): the app, its recovery codes and the trusted devices are forgotten, and
 * the person is signed out everywhere. They set a new app up at their next sign-in.
 */
export async function resetTwoFactor(db: Db, userId: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return false;
  return db.transaction(async (tx) => {
    const found = await tx
      .update(users)
      .set({ totpSecret: null, totpEnabledAt: null, totpLastStep: null, totpTries: 0, totpLockedUntil: null })
      .where(eq(users.id, userId))
      .returning({ id: users.id });
    if (found.length === 0) return false;
    await tx.delete(twoFactorRecoveryCodes).where(eq(twoFactorRecoveryCodes.userId, userId));
    await tx.delete(trustedDevices).where(eq(trustedDevices.userId, userId));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    return true;
  });
}

/** Trusted devices past their days: removed by the scheduled task. */
export async function removeOldTrustedDevices(db: DbLike, now: Date): Promise<void> {
  await db.delete(trustedDevices).where(lt(trustedDevices.expiresAt, now));
}
