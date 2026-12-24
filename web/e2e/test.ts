import { test as base, type BrowserContext } from "@playwright/test";
import { shiftClock } from "./clock.cjs";
import { clockOffset } from "./helpers";

/**
 * Playwright's `test`, with every page on the tests' own day (e2e/clock.cjs): the context a test is given, and those it
 * makes with `browser.newContext`. Every test file takes `test` from here.
 */
const onTheTestsDay = async (context: BrowserContext) => {
  await context.addInitScript(shiftClock, clockOffset());
  // A test's own GET can be sent on a connection the server is just closing after its five idle seconds: sent again
  // (Playwright does so for ECONNRESET alone). CI's `browser` job, 2026-12-24.
  const get = context.request.get.bind(context.request);
  context.request.get = (url, options) => get(url, { maxRetries: 2, ...options });
  return context;
};

export const test = base.extend({
  browser: [
    async ({ browser }, provide) => {
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (options) => onTheTestsDay(await newContext(options));
      await provide(browser);
    },
    { scope: "worker" },
  ],
  context: async ({ context }, provide) => {
    await provide(await onTheTestsDay(context));
  },
});
