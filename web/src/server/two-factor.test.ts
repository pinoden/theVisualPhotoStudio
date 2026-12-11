import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { sessions, trustedDevices, users } from "@/db/schema";
import { getSessionUser, requestLoginCode, sessionTokenHash, verifyLoginCode } from "./auth";
import { createTestWorld, daysAfter, expectOk, minutesAfter, NOW, type TestWorld } from "./testing";
import { base32, totpCode, totpStepOf } from "./totp";
import { exemptFromTwoFactor, isTrustedDevice, needsTwoFactor, passSecondStep, resetTwoFactor, twoFactorState } from "./two-factor";

let world: TestWorld;
beforeAll(async () => {
  world = await createTestWorld();
});
afterAll(() => world.close());
beforeEach(() => world.reset());

const OWNER = "owner@twofactor.test";

/** Signed in with the emailed code: the session's token. */
async function signIn(email: string, now = NOW, device?: string): Promise<string> {
  await requestLoginCode(world.db, email, now);
  const mails = (await world.emails("login_code")).filter((m) => m.toEmail === email);
  const code = /code: (\d{6})/.exec(mails.at(-1)!.subject)![1];
  const result = expectOk(
    await verifyLoginCode(world.db, email, code, { now, ownerEmails: [OWNER], trustedDevice: (userId) => isTrustedDevice(world.db, userId, device, now) }),
  );
  return result.sessionToken;
}

const userOf = async (email: string) => (await world.db.select().from(users).where(eq(users.email, email)))[0];

describe("authenticator codes", () => {
  it("are those of RFC 6238, accepted for a step either side, and refused otherwise", () => {
    const secret = base32(Buffer.from("12345678901234567890"));
    expect(totpCode(secret, new Date(59_000))).toBe("287082");
    expect(totpCode(secret, new Date(1_111_111_109_000))).toBe("081804");
    expect(totpStepOf(secret, "287 082", new Date(89_000))).toBe(1);
    expect(totpStepOf(secret, "287082", new Date(200_000))).toBeNull();
    expect(totpStepOf(secret, "28708", new Date(59_000))).toBeNull();
  });
});

/** Two-factor sign-in for everyone who works in the admin (question 173). */
describe("two-factor sign-in", () => {
  it("is for everyone who works in the admin, not clients; the tests' addresses pass, never on the live site", () => {
    const env = { TWO_FACTOR_EXEMPT_DOMAINS: "studio.test" } as unknown as NodeJS.ProcessEnv;
    expect(needsTwoFactor({ role: "owner", email: OWNER }, env)).toBe(true);
    expect(needsTwoFactor({ role: "manager", email: "amy@example.com" }, env)).toBe(true);
    expect(needsTwoFactor({ role: "photographer", email: "pat@example.com" }, env)).toBe(true);
    expect(needsTwoFactor({ role: "customer", email: "jane@example.com" }, env)).toBe(false);
    expect(exemptFromTwoFactor("owner@studio.test", env)).toBe(true);
    expect(exemptFromTwoFactor("owner@studio.test", { ...env, VERCEL_ENV: "production" } as NodeJS.ProcessEnv)).toBe(false);
    expect(exemptFromTwoFactor("owner@studio.test.evil.example", env)).toBe(false);
  });

  it("is set up with the app's code, gives ten recovery codes once, and marks the session", async () => {
    const token = await signIn(OWNER);
    expect(await getSessionUser(world.db, token, NOW, [OWNER])).toMatchObject({ role: "owner", secondFactor: false });
    const user = await userOf(OWNER);
    const state = await twoFactorState(world.db, user);
    expect(state.enabled).toBe(false);
    expect(state.setup!.url).toContain(`otpauth://totp/The%20Visuals%20Photo%20Studio%3A${encodeURIComponent(OWNER)}?secret=${state.setup!.secret}`);
    // Asked again, the same secret: two pages open at once show one QR code.
    expect((await twoFactorState(world.db, user)).setup!.secret).toBe(state.setup!.secret);

    expect(await passSecondStep(world.db, user, sessionTokenHash(token), "000000", false, NOW)).toMatchObject({ ok: false });
    const passed = expectOk(await passSecondStep(world.db, user, sessionTokenHash(token), totpCode(state.setup!.secret, NOW), false, NOW));
    expect(passed.recoveryCodes).toHaveLength(10);
    expect(new Set(passed.recoveryCodes).size).toBe(10);
    expect(passed.deviceToken).toBeNull();
    expect(await getSessionUser(world.db, token, NOW, [OWNER])).toMatchObject({ secondFactor: true });
    expect(await twoFactorState(world.db, user)).toEqual({ enabled: true, setup: null, recoveryLeft: 10 });

    // The next sign-in asks again; the same code is not taken twice, a later one is, and gives no recovery codes.
    const again = await signIn(OWNER, minutesAfter(NOW, 1));
    expect(await getSessionUser(world.db, again, NOW, [OWNER])).toMatchObject({ secondFactor: false });
    expect(await passSecondStep(world.db, user, sessionTokenHash(again), totpCode(state.setup!.secret, NOW), false, NOW)).toMatchObject({ ok: false });
    const later = minutesAfter(NOW, 1);
    expect(expectOk(await passSecondStep(world.db, user, sessionTokenHash(again), totpCode(state.setup!.secret, later), false, later)).recoveryCodes).toBeNull();
  });

  it("takes each recovery code once, and stops a run of wrong codes for 15 minutes", async () => {
    const token = await signIn(OWNER);
    const user = await userOf(OWNER);
    const { setup } = await twoFactorState(world.db, user);
    const { recoveryCodes } = expectOk(await passSecondStep(world.db, user, sessionTokenHash(token), totpCode(setup!.secret, NOW), false, NOW));

    const second = await signIn(OWNER, minutesAfter(NOW, 1));
    // Typed in small letters and without the dash, as people do.
    expectOk(await passSecondStep(world.db, user, sessionTokenHash(second), recoveryCodes![0].replace("-", "").toLowerCase(), false, NOW));
    const third = await signIn(OWNER, minutesAfter(NOW, 2));
    expect(await passSecondStep(world.db, user, sessionTokenHash(third), recoveryCodes![0], false, NOW)).toMatchObject({ ok: false });
    expect((await twoFactorState(world.db, user)).recoveryLeft).toBe(9);

    for (let i = 0; i < 4; i++) await passSecondStep(world.db, user, sessionTokenHash(third), "111111", false, NOW);
    // The fifth wrong code, then even a right one waits.
    await passSecondStep(world.db, user, sessionTokenHash(third), "111111", false, NOW);
    expect(await passSecondStep(world.db, user, sessionTokenHash(third), recoveryCodes![1], false, NOW)).toEqual({
      ok: false,
      message: "Too many wrong codes. Please wait 15 minutes, or ask an owner to reset your app.",
    });
    // Once the wait is over, one wrong code is one of five again, not a new lock (the tester's pass B of 2026-12-11, D4).
    expect(await passSecondStep(world.db, user, sessionTokenHash(third), "111111", false, minutesAfter(NOW, 16))).toMatchObject({ ok: false, message: expect.stringMatching(/^That code is not right/) });
    expectOk(await passSecondStep(world.db, user, sessionTokenHash(third), recoveryCodes![1], false, minutesAfter(NOW, 16)));
  });

  it("remembers a device for 30 days, and an owner's reset forgets the app, the devices and the sessions", async () => {
    const token = await signIn(OWNER);
    const user = await userOf(OWNER);
    const { setup } = await twoFactorState(world.db, user);
    const passed = expectOk(await passSecondStep(world.db, user, sessionTokenHash(token), totpCode(setup!.secret, NOW), true, NOW));
    expect(passed.deviceExpiresAt).toEqual(daysAfter(NOW, 30));

    // Signing in again on that device: the second step is passed already. On another, or after 30 days, it is not.
    const remembered = await signIn(OWNER, minutesAfter(NOW, 1), passed.deviceToken!);
    expect(await getSessionUser(world.db, remembered, NOW, [OWNER])).toMatchObject({ secondFactor: true });
    const elsewhere = await signIn(OWNER, minutesAfter(NOW, 2), "another-device-token-of-enough-length");
    expect(await getSessionUser(world.db, elsewhere, NOW, [OWNER])).toMatchObject({ secondFactor: false });
    expect(await isTrustedDevice(world.db, user.id, passed.deviceToken!, daysAfter(NOW, 31))).toBe(false);

    expect(await resetTwoFactor(world.db, user.id)).toBe(true);
    expect(await world.db.select().from(sessions).where(eq(sessions.userId, user.id))).toHaveLength(0);
    expect(await world.db.select().from(trustedDevices).where(eq(trustedDevices.userId, user.id))).toHaveLength(0);
    expect((await userOf(OWNER)).totpEnabledAt).toBeNull();
    expect((await twoFactorState(world.db, user)).setup!.secret).not.toBe(setup!.secret);
    expect(await resetTwoFactor(world.db, "00000000-0000-0000-0000-000000000000")).toBe(false);
  });
});
