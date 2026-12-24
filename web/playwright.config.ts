import { resolve } from "node:path";
import { defineConfig } from "@playwright/test";

/**
 * A second run in the same checkout must not share a port, a database, a
 * build folder or a results folder with the first: two processes writing one
 * build folder corrupt it. `E2E_NAME=tester E2E_PORT=3213 npm run test:e2e`
 * gives a run its own of each. The name can only ever extend "e2e", so the
 * clean-up below cannot reach local development data.
 */
const SUFFIX = /^[a-z0-9]{1,20}$/.test(process.env.E2E_NAME ?? "") ? `-${process.env.E2E_NAME}` : "";
const NAME = `e2e${SUFFIX}`;
const PORT = Number(process.env.E2E_PORT) || 3211;

/**
 * `E2E_BUILD=1` runs the tests against a production build in place of the development server: `next build`, then the
 * build served over HTTPS (e2e/https-server.mjs), as the host serves the site. A production server offers the tests'
 * tools (the outbox, the raised limits) only when it is theirs beyond doubt (`mayUseTestTools`,
 * src/server/browser-test-server.ts), and the variables below make it so.
 */
const BUILD = process.env.E2E_BUILD === "1";
const ORIGIN = `${BUILD ? "https" : "http"}://localhost:${PORT}`;
// The production build's certificate, for localhost, made for each run and trusted by its server (e2e/https-server.mjs).
const TLS = `.data/${NAME}-tls`;
const CERTIFICATE =
  `mkdir -p ${TLS} && openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=localhost ` +
  `-addext subjectAltName=DNS:localhost -keyout ${TLS}/key.pem -out ${TLS}/cert.pem 2>/dev/null`;
// The database is made before the build, which prerenders from a copy of it (scripts/e2e-database.ts).
const SNAPSHOT = `.data/${NAME}.tar.gz`;

/**
 * The day and hour every run starts at, on a clock of the tests' own (e2e/clock.cjs), so that no run depends on the
 * day, the weekday, the month or the hour it is started: Wednesday, May 9, 2035, 10:00 in the morning at the studio.
 * A Wednesday in the middle of a month, early enough that no run reaches midnight, and years ahead, so that a cookie
 * the server gives an end is not over by the browser's own calendar. `E2E_STARTS_AT=2035-12-20T15:00:00Z` tries
 * another day. Set once: the workers, which read this file again, inherit it.
 */
process.env.E2E_STARTS_AT ??= "2035-05-09T14:00:00Z";
process.env.E2E_CLOCK_OFFSET ??= String(Date.parse(process.env.E2E_STARTS_AT) - Date.now());

/**
 * Browser tests. They start their own server with a throwaway database
 * in .data/e2e, the pretend card processor and no email service, so they
 * never touch local development data and never move money.
 * Run with `npm run test:e2e`.
 */
export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  // One database shared by every test: run them in order, one at a time.
  fullyParallel: false,
  workers: 1,
  // No retries, in CI either. Playwright retries a serial file from its first test, on the database the failed try
  // left, and those files sign in with several owner addresses three times each, the most the site allows in 15
  // minutes: the second pass is refused a code. A failed CI job is read, then run again by hand (AGENTS.md).
  retries: 0,
  // A `test.only` left in a file would make CI run that one test, and pass.
  forbidOnly: Boolean(process.env.CI),
  // On CI, also GitHub's notes on the failed lines of a run.
  reporter: process.env.CI ? [["list"], ["github"]] : [["list"]],
  outputDir: `test-results${SUFFIX}`,
  use: {
    baseURL: ORIGIN,
    // The production build's certificate is made for the run (e2e/https-server.mjs).
    ignoreHTTPSErrors: BUILD,
    viewport: { width: 1280, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    // Start from an empty database and an empty build folder every time. A
    // build cache left by a server that was killed mid-write makes every
    // page reload in a loop.
    command: BUILD
      ? `rm -rf .data/${NAME} ${SNAPSHOT} ${TLS} .next-${NAME} && ${CERTIFICATE} && ` +
        `PGLITE_BUILD_SNAPSHOT=${SNAPSHOT} npx tsx scripts/e2e-database.ts && PGLITE_BUILD_SNAPSHOT=${SNAPSHOT} npx next build && ` +
        `NODE_ENV=production PORT=${PORT} TLS_DIR=${TLS} NODE_EXTRA_CA_CERTS=${TLS}/cert.pem node e2e/https-server.mjs`
      : `rm -rf .data/${NAME} .next-${NAME} && npx next dev -p ${PORT}`,
    url: `${ORIGIN}/api/booking-config`,
    ignoreHTTPSErrors: BUILD,
    // Set E2E_REUSE_SERVER=1 to run against a server you started yourself
    // (same port and environment). Its database must be fresh.
    reuseExistingServer: Boolean(process.env.E2E_REUSE_SERVER),
    // The server's own output in CI's log, to read after a failure such as a save whose message never came while the
    // development server was compiling (the test audit of 2026-11-30). Not locally, where the suite's log stays short.
    stdout: process.env.CI ? "pipe" : "ignore",
    // A production build is made first, in a few minutes.
    timeout: BUILD ? 600_000 : 180_000,
    env: {
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --require ${JSON.stringify(resolve("e2e/clock.cjs"))}`.trim(),
      E2E_CLOCK_PRELOAD: "1",
      E2E_CLOCK_OFFSET: process.env.E2E_CLOCK_OFFSET,
      // Never a real database, whatever web/.env.local says (`neon link` writes a staging DATABASE_URL there): Next.js
      // does not override a variable that is already set, so an empty one keeps the embedded database below.
      DATABASE_URL: "",
      // Never a real email service either, whatever the shell has.
      RESEND_API_KEY: "",
      PGLITE_DATA_NAME: NAME,
      // The site's own address, as production has it: the addresses in pages' metadata and emails are made with it.
      SITE_URL: ORIGIN,
      NEXT_DIST_DIR: `.next-${NAME}`,
      // A production build would refuse the embedded database and take real cards: these make its server the tests'.
      ...(BUILD ? { BROWSER_TEST_SERVER: "1", ALLOW_PGLITE_IN_PRODUCTION: "1", PAYMENTS_MODE: "mock" } : {}),
      // Nineteen owners: sign-in codes are limited to three per address in 15 minutes. The fourth is for
      // z-mobile.spec.ts, the fifth for the customers test of site.spec.ts, the sixth to tenth for website.spec.ts,
      // the eleventh for a11y.spec.ts, the twelfth for z-mobile.spec.ts's iPad, the thirteenth to seventeenth for
      // tests of site.spec.ts (each names its own).
      // The nineteenth is for the sale's test of site.spec.ts, the twenty-third for its holidays' test, the twenty-fifth
      // for its test of the equipment, an add-on added from the calendar and signing in person, the twenty-sixth for its
      // Staff Schedule's test.
      OWNER_EMAILS:
        "owner@studio.test,owner2@studio.test,owner3@studio.test,owner4@studio.test,owner5@studio.test,owner6@studio.test,owner7@studio.test,owner8@studio.test,owner9@studio.test,owner10@studio.test,owner11@studio.test,owner12@studio.test,owner13@studio.test,owner14@studio.test,owner15@studio.test,owner16@studio.test,owner17@studio.test,owner19@studio.test,owner20@studio.test,owner21@studio.test,owner22@studio.test,owner23@studio.test,owner24@studio.test,owner25@studio.test,owner26@studio.test,owner27@studio.test,owner@twofactor.test",
      // The two-factor sign-in of the admin (question 173) is passed through for the tests' addresses, which sign in
      // a hundred times a run; owner@twofactor.test, of another domain, goes through it (site.spec.ts). The live site
      // ignores this (src/server/two-factor.ts).
      TWO_FACTOR_EXEMPT_DOMAINS: "studio.test,example.com",
      // The whole suite books from one address, more often than the ten times a minute a visitor is allowed.
      BOOKING_REQUESTS_PER_MINUTE: "200",
      // And signs in more often than the ten codes and thirty tries a quarter of an hour one address is allowed.
      SIGN_IN_REQUESTS_PER_IP: "500",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
