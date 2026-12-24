import { expect, type Page } from "@playwright/test";
import { totpCode } from "../src/server/totp";
import { accessibilityProblems, byLabel, byText, latestEmail, now, requestsSettled, watchBrowser } from "./helpers";
import { test } from "./test";

/**
 * Two-factor sign-in for everyone who works in the admin (question 173, the owners' answer of 2026-12-08: "Everyone
 * should use two-factor authentication. Allow devices to be remembered for 30 days."). The other tests' addresses pass
 * through it (TWO_FACTOR_EXEMPT_DOMAINS in playwright.config.ts); this owner, of another domain, does not.
 */
const OWNER = "owner@twofactor.test";

let browserProblems: string[] = [];
test.beforeEach(({ page }) => {
  browserProblems = [];
  watchBrowser(page, (problem) => browserProblems.push(problem));
});
test.afterEach(() => {
  expect(browserProblems, "errors reported by the browser").toEqual([]);
});

/** The emailed code, as anyone signs in: the page then asks for the second step. */
async function emailedSignIn(page: Page, next: string): Promise<void> {
  await page.goto(`/account/sign-in?next=${encodeURIComponent(next)}`);
  await byLabel(page, "Email address").fill(OWNER);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(byText(page, `We sent a 6-digit code to ${OWNER}.`)).toBeVisible();
  const code = /code: (\d{6})/.exec((await latestEmail(page, "login_code", OWNER)).subject)![1];
  await byLabel(page, "6-digit code").fill(code);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test("an owner sets up two-factor sign-in, signs in with a recovery code, and a remembered device is not asked again", async ({ page, browser }) => {
  // The first sign-in: the admin is not opened before the app is set up.
  await emailedSignIn(page, "/admin/calendar");
  await page.waitForURL(/\/account\/two-factor\?next=%2Fadmin%2Fcalendar$/);
  await expect(page.getByRole("heading", { name: "Set up two-factor sign-in", level: 1 })).toBeVisible();
  await expect(page.getByRole("img", { name: `QR code for ${OWNER}` })).toBeVisible();
  expect(await accessibilityProblems(page), "Set up two-factor sign-in").toEqual([]);
  const secret = (await page.locator(".two-factor-secret").innerText()).replace(/\s+/g, "");
  // Until then the admin is not theirs: any of its pages leads here.
  await page.goto("/admin/staff");
  await page.waitForURL(/\/account\/two-factor\?next=%2Fadmin%2Fstaff$/);
  // The account page keeps the way in, and the admin's own address leads here too (an owner found neither, 2026-12-09).
  await page.goto("/account");
  await page.locator(".account-who").getByRole("link", { name: "Admin", exact: true }).click();
  await page.waitForURL(/\/account\/two-factor\?next=%2Fadmin$/);
  // The same key, however often the page is opened.
  expect((await page.locator(".two-factor-secret").innerText()).replace(/\s+/g, "")).toBe(secret);
  await byLabel(page, "Code from the app").fill("000000");
  await page.getByRole("button", { name: "Turn on two-factor sign-in" }).click();
  await expect(byText(page, /^That code is not right\./)).toBeVisible();
  await byLabel(page, "Code from the app").fill(totpCode(secret, now()));
  await page.getByRole("button", { name: "Turn on two-factor sign-in" }).click();
  await expect(page.getByRole("heading", { name: "Your recovery codes", level: 1 })).toBeVisible();
  const recovery = await page.getByRole("list", { name: "Recovery codes" }).getByRole("listitem").allInnerTexts();
  expect(recovery).toHaveLength(10);
  await page.getByRole("link", { name: "I have kept them: continue" }).click();
  await page.waitForURL((url) => url.pathname === "/admin");
  await expect(page.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();
  await page.goto("/admin/staff");
  await expect(page.locator("#owners-two-factor")).toContainText("Two-factor sign-in: set up");

  // Another browser: the app's code is asked for; a recovery code does instead, and the device is remembered.
  const other = await (await browser.newContext()).newPage();
  await emailedSignIn(other, "/admin/calendar");
  await other.waitForURL(/\/account\/two-factor/);
  await expect(other.getByRole("heading", { name: "Two-factor sign-in", level: 1 })).toBeVisible();
  await byLabel(other, "Code from the app, or a recovery code").fill(recovery[0]);
  await other.getByLabel("Remember this device for 30 days").check();
  await other.getByRole("button", { name: "Continue" }).click();
  await other.waitForURL((url) => url.pathname === "/admin/calendar");
  // The two-factor page's own request may still be on its way and end in a navigation of the browser's (WebKit in CI,
  // 2026-12-09: it interrupted the next sign-in's page.goto). The calendar drawn and the requests over, it cannot.
  await expect(other.getByRole("heading", { name: "Calendar", level: 1 })).toBeVisible();
  await requestsSettled(other);

  // Signed out and in again on that device: straight to the admin. (Three sign-in codes are all an address is sent in 15
  // minutes; that a recovery code is taken once is tested in two-factor.test.ts.)
  await other.context().clearCookies({ name: "vs_session" });
  await emailedSignIn(other, "/admin/calendar");
  await other.waitForURL((url) => url.pathname === "/admin/calendar");
  await other.context().close();
});
