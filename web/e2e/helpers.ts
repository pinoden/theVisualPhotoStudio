import AxeBuilder from "@axe-core/playwright";
import { expect, type Cookie, type Locator, type Page } from "@playwright/test";
import { holidayDays, MAIN_HOLIDAYS } from "../src/lib/domain/holidays";

const STUDIO_TZ = "America/New_York";
// The same folder name as outputDir in playwright.config.ts, so a second run keeps its own pictures.
const SHOTS_DIR = `test-results${/^[a-z0-9]{1,20}$/.test(process.env.E2E_NAME ?? "") ? `-${process.env.E2E_NAME}` : ""}/shots`;

function isoInStudio(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: STUDIO_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** How far the tests' day is from the real one, in milliseconds (playwright.config.ts). */
export function clockOffset(): number {
  const offset = Number(process.env.E2E_CLOCK_OFFSET);
  if (!process.env.E2E_CLOCK_OFFSET || !Number.isFinite(offset)) throw new Error("E2E_CLOCK_OFFSET is not set: playwright.config.ts sets it.");
  return offset;
}

/** The time on the tests' own clock, the server's and the pages' too (e2e/clock.cjs). Never `new Date()` in a test. */
export const now = () => new Date(Date.now() + clockOffset());

/** Today's date where the studio is, on the tests' clock. */
export const todayInStudio = () => isoInStudio(now());

/**
 * A studio-local date at least `minDays` after the day the tests live on that is a weekday, or a Saturday. That day is
 * the same in every run, so each of these dates is too.
 */
export function dateAhead(minDays: number, kind: "weekday" | "saturday" = "weekday"): string {
  const from = new Date(`${isoInStudio(new Date(process.env.E2E_STARTS_AT!))}T12:00:00Z`);
  for (let i = minDays; i < minDays + 14; i++) {
    const day = new Date(from.getTime() + i * 86_400_000);
    if (kind === "weekday" ? day.getUTCDay() >= 1 && day.getUTCDay() <= 5 : day.getUTCDay() === 6) return day.toISOString().slice(0, 10);
  }
  throw new Error("no matching date");
}

/**
 * The first of these offsets whose weekday (`dateAhead`) is not a main holiday and not one of `taken`: for a test whose
 * code is for weekdays, which refuses New Year's Day, Thanksgiving and Christmas Day (question 8 of 2026-12-11). Every
 * other test keeps its plain `dateAhead`, so that no day moves onto another test's.
 */
export function plainWeekday(offsets: number[], taken: string[]): string {
  for (const offset of offsets) {
    const date = dateAhead(offset);
    const year = Number(date.slice(0, 4));
    if (!(date in holidayDays(MAIN_HOLIDAYS, [], year, year)) && !taken.includes(date)) return date;
  }
  throw new Error("no plain weekday");
}

/**
 * Errors of the development build's own tooling, not of the site. A production
 * build has none of it. The browser tests leave out these messages; any other
 * error the browser reports fails the test.
 * - React's performance timeline sometimes measures a part of a page from
 *   before it started ("'\u200bBookings [Prerender]' cannot have a negative
 *   time stamp", seen when a signed-in client or staff member opens an owner's
 *   page).
 * - Next's development tools in WebKit, once (2026-11-20, during the font
 *   test of website.spec.ts; not brought about again): the chunk of their own
 *   hot-reload client failed to load ("ChunkLoadError: Failed to load chunk
 *   /_next/static/chunks/%5Bturbopack%5D_browser_dev_hmr-client_..."), and the
 *   development overlay's request for that error's stack was refused
 *   (".../__nextjs_original-stack-frames due to access control checks.").
 */
const frameworkNoise = (text: string) =>
  /^Failed to execute 'measure' on 'Performance': '.*' cannot have a negative time stamp\.?$/.test(text) ||
  /^ChunkLoadError: Failed to load chunk \/_next\/static\/chunks\/%5Bturbopack%5D_browser_dev_/.test(text) ||
  /\/__nextjs_original-stack-frames due to access control checks\.$/.test(text);

/**
 * WebKit's words for a request of the page that was cut off ("TypeError: Load
 * failed"). It reports one as an error of the page when the page is left while
 * the request is still coming in, such as the rest of a server action's answer
 * after its result is shown (2026-11-20: "Saved." was on the page, the test
 * opened the next one 450 ms later, and the answer was still streaming).
 * Chromium says nothing then. While the page is being left, it is the browser
 * leaving, not the site failing; at any other moment it fails the test.
 */
const CUT_OFF = "Load failed";

/**
 * A part of the site's own code that the page was still loading when it was left: WebKit cancels the download ("Load
 * request cancelled" in the trace), and the loader reports "Failed to load chunk /_next/static/chunks/… from module …"
 * as an error of the page, while the next page is on its way. Seen in CI's `webkit` on 2026-11-21: the page editor,
 * made a moment before, was still loading its text editor's code (prosemirror-view) when the test opened `/admin`, and
 * brought about again on 2026-11-22 in one run of three. Chromium says nothing then. Like `CUT_OFF`, it is left out
 * only while the page is being left.
 */
const cutOffChunk = (message: string) => /^(ChunkLoadError: )?Failed to load chunk \/_next\/static\/chunks\/\S+ from module /.test(message);

/**
 * WebKit's words for a fetch that a page started and then left before all of
 * its answer had come in: "Fetch API cannot load <address> due to access
 * control checks." (Playwright's WebKit cuts the message at the address's first
 * colon, so it starts "/localhost:<port>/".) A production build prefetches the
 * pages linked from the one shown, their page data (`?_rsc=`), and a test that
 * opens the next page at once cuts some off (2026-11-20: a prefetch answered
 * 200 was cut off by the next page, and reported 1.8 s later, once that page
 * had arrived). So it is not tied to leaving; it is kept to the framework's
 * page data from the site's own address. Chromium says nothing then.
 */
const cutOffPageData = (message: string) => /^\/?\/?localhost:\d+\/\S*[?&]_rsc=\S* due to access control checks\.$/.test(message);

/**
 * React's error 419 in the browser, a production build's words for it and a development build's: a part of the page
 * the server did not finish, which the browser then draws itself.
 */
const UNFINISHED_PART = /Minified React error #419|could not finish this Suspense boundary/;

/** The addresses a test opened knowing that they answer "not found" (`openNotFound`), as paths. */
const notFoundOnPurpose = new Set<string>();
const pathOf = (address: string) => new URL(address, "http://localhost").pathname;

/**
 * Open an address that answers "not found" on purpose (an owner's page, to someone who is not one), and see that it
 * says so. Such a page is answered in two parts: its frame at once, then, where its content would be, the news that
 * there is none. The browser learns of that in one of two ways, whichever arrives first: from the page's data, and it
 * shows "not found" without a word; or from the unfinished part of the page itself, and React reports its error 419
 * before showing the same "not found". Which one it is differs from one load to the next: the trace of the run of
 * 2026-11-28 that failed shows five such pages opened in a row, each answered alike (200, the frame first), and one
 * error. That there are two ways is the builder's reading of React's and the framework's code, not an experiment. It
 * is what stopped `site.spec.ts` at "staff see the day sheet" now and then since 2026-11-21, mostly on a loaded
 * machine. A visitor sees the same page either way, so for an address opened here, and only there, `watchBrowser`
 * lets that one error pass.
 */
export async function openNotFound(page: Page, path: string): Promise<void> {
  notFoundOnPurpose.add(pathOf(path));
  await page.goto(path);
  await expect(byText(page, /could not be found/i)).toBeVisible();
}

/**
 * Watch a page for what its browser says went wrong, and report each problem:
 * errors of its scripts, and errors in its console (unless `consoleErrors` is
 * false). Left out: the development build's own (`frameworkNoise`), requests
 * the console says failed (pages that answer "not found" on purpose log one,
 * and the tests check what the page shows), and a request or a part of the
 * site's code cut off by leaving the page for another (`CUT_OFF`,
 * `cutOffChunk`, `cutOffPageData`), and React's error 419 on an address that
 * was opened as one that answers "not found" (`openNotFound`). `where` follows
 * "script error" in a report: " on an iPad".
 */
export function watchBrowser(page: Page, report: (problem: string) => void, { where = "", consoleErrors = true } = {}) {
  // From the request for the next document until it is shown, the page is being left.
  let leaving = false;
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) leaving = true;
  });
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) leaving = false;
  });
  page.on("pageerror", (error) => {
    // The browser's events come in order: an error of a document is told before the next document's address is.
    if (UNFINISHED_PART.test(error.message) && notFoundOnPurpose.has(pathOf(page.url()))) return;
    if (frameworkNoise(error.message) || cutOffPageData(error.message) || (leaving && (error.message === CUT_OFF || cutOffChunk(error.message)))) return;
    report(`script error${where}: ${error.message}`);
  });
  if (!consoleErrors) return;
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) {
      report(`console error${where}: ${message.text().slice(0, 400)}`);
    }
  });
}

/**
 * Wait until the page has asked the server for nothing for a moment, as a person does without thinking between one
 * "Save" and the next. A production build prefetches the pages a screen links to each time that screen is drawn
 * again, so a second save pressed a tenth of a second after the first lands while the public pages are being drawn
 * for those prefetches. One drawn before the second save is written can be kept after it, with the old values, for
 * about a minute ("Known gaps" in ProjectLibrary.md; `webkit-production` failed on it twice on 2026-11-21). A test
 * that saves twice and then reads a public page calls this between the two. The development server prefetches
 * nothing, and this returns after `quietMs`.
 */
export async function requestsSettled(page: Page, quietMs = 500): Promise<void> {
  let last = Date.now();
  const seen = () => {
    last = Date.now();
  };
  page.on("request", seen);
  page.on("requestfinished", seen);
  page.on("requestfailed", seen);
  try {
    await expect.poll(() => Date.now() - last >= quietMs, { timeout: 15_000, intervals: [100] }).toBe(true);
  } finally {
    page.off("request", seen);
    page.off("requestfinished", seen);
    page.off("requestfailed", seen);
  }
}

/**
 * Follow a link to a page drawn when it is asked for, and wait for all of it,
 * as a person waits for a page to load. A production build shows such a page
 * as soon as its first part has come, and its address changes at once, while
 * the rest is still on its way (the framework fetches it with `RSC: 1`; a
 * prefetch adds `Next-Router-Prefetch`). WebKit cuts that off when the test
 * leaves at once with `page.goto`, and the framework then loads the page again
 * in full, over the one the test asked for ("Navigation ... is interrupted by
 * another navigation", 2026-11-20). Chromium says nothing then.
 */
export async function followLink(page: Page, link: Locator): Promise<void> {
  const href = await link.getAttribute("href");
  if (!href) throw new Error("followLink: the link has no address");
  const path = new URL(href, page.url()).pathname;
  const rest = page.waitForResponse((response) => {
    const headers = response.request().headers();
    return headers["rsc"] === "1" && !headers["next-router-prefetch"] && new URL(response.url()).pathname === path;
  });
  await link.click();
  await (await rest).finished();
}

/**
 * Open a dropdown of the website's menu ("Info"). Its button is in the server's HTML, and what a press does comes only
 * once the page has started: a press before that is lost. CI's `webkit-production` pressed "Info" straight after the
 * home page had loaded (2026-12-05), and waited four minutes for a link of a dropdown that had never opened; the page's
 * snapshot showed the button focused and still closed. So the press is made again until the button says it is open.
 */
export async function openMenuDropdown(page: Page, name: string): Promise<void> {
  const button = page.locator(".site-nav").getByRole("button", { name });
  await expect(async () => {
    if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true", { timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
}

type Answer = { status(): number; headers(): Record<string, string>; text(): Promise<string> } | null;

/*
 * On Vercel, and from the development server, an address with no page answers
 * at once with its own status code: 404, or 308 for an address that moved. A
 * production build that Next.js serves itself (E2E_BUILD, and `next start`
 * alike) sends a page's shell first, with a 200, and streams the "not found"
 * or the redirect after it (Next.js's guide, "Status codes": "Sending the
 * shell starts the response with a 200"). A missing page answers 404 from its
 * cache after that; an old address, 200 again, or from the cache a 308 with no
 * Location (Next.js 16.4.6, 2026-11-20). These two accept those, and nothing
 * else.
 */

/** Whether an answer is the website's "not found" page: never the page itself. */
export async function isNotFoundPage(answer: Answer): Promise<boolean> {
  if (!answer) return false;
  if (answer.status() === 404) return true;
  if (process.env.E2E_BUILD !== "1" || answer.status() !== 200) return false;
  const body = await answer.text();
  return body.includes('<meta name="robots" content="noindex"') && body.includes("This page could not be found.");
}

/**
 * Whether an answer sends the browser on to `to` for good: a 308 to it, or (E2E_BUILD) a page carrying the
 * framework's own permanent redirect to it, which its router follows in the browser. Follow it with a browser too.
 */
export async function isPermanentRedirect(answer: Answer, to: string): Promise<boolean> {
  if (!answer) return false;
  if (answer.status() === 308 && answer.headers()["location"] === to) return true;
  if (process.env.E2E_BUILD !== "1" || ![200, 308].includes(answer.status())) return false;
  return (await answer.text()).includes(`NEXT_REDIRECT;replace;${to};308;`);
}

/*
 * After an in-app navigation the framework keeps the previous pages in the
 * document, hidden, so their state survives going back. A plain text or label
 * locator would also match those hidden copies. These helpers only see what
 * is on screen. Role locators (getByRole) already ignore hidden elements.
 */
type Scope = Page | Locator;
export const onScreen = (locator: Locator) => locator.filter({ visible: true });
export const byLabel = (scope: Scope, label: string) => onScreen(scope.getByLabel(label, { exact: true }));
export const byText = (scope: Scope, text: string | RegExp) => onScreen(scope.getByText(text));

/** A link of the admin's menu, its group unfolded first: the groups start folded (question 166). */
export async function menuLink(page: Page, name: string): Promise<Locator> {
  // A link of a folded group is hidden, which a role is not found by unless asked.
  const link = page.getByRole("link", { name, exact: true, includeHidden: true });
  const group = onScreen(page.locator(".admin-nav-group").filter({ has: link }));
  const heading = group.locator(".admin-nav-heading button");
  if ((await heading.getAttribute("aria-expanded")) === "false") await heading.click();
  await expect(heading).toHaveAttribute("aria-expanded", "true");
  return group.getByRole("link", { name, exact: true });
}

/**
 * What axe-core finds wrong on the page as it is now, against WCAG 2.1 A and
 * AA, one line for each kind of problem, naming up to three places. `exclude`
 * leaves out parts of the page that are not the site's own (the page editor's
 * canvas is Puck's).
 *
 * Colour contrast is part of every scan since 2026-11-28 (the public pages and the booking steps since 2026-11-27,
 * the account and the admin since the admin's ground and the green of a discount's line were put right). `contrast:
 * false` leaves it out, for a page whose colours are not the site's: the page editor around Puck's canvas.
 */
export async function accessibilityProblems(page: Page, options: { exclude?: string[]; contrast?: boolean } = {}): Promise<string[]> {
  // After a form is sent, the framework draws the page and puts its title back a moment later. Scanned in between,
  // a page that is about to have a title is reported without one; a page that never gets one fails here instead.
  await expect.poll(() => page.title(), { message: "the page has a title" }).not.toBe("");
  let builder = new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    // The development server's own button, which visitors never get.
    .exclude("nextjs-portal");
  // The logo's second half keeps the brand's tan: a logotype needs no contrast (WCAG 1.4.3), and the scan cannot know
  // it is one. The design's and the menu's editors show the website in a frame of their own, where it is left out too.
  const contrast = options.contrast ?? true;
  builder = contrast ? builder.exclude(".site-logo span").exclude(["iframe", ".site-logo span"]) : builder.disableRules(["color-contrast"]);
  if (contrast) {
    // Words that are dimmed while an answer is on its way are read as paler than they are: the month calendar's days and
    // weekdays, until the month has come (CI's development-server runs of 2026-11-27).
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    // And a part of the page that is still on its way shows a spinner in its place: the booking screen, while it starts.
    await expect(page.locator(".spinner").filter({ visible: true })).toHaveCount(0);
    // And an editor of the website keeps its form switched off until it has started, and dims it while it saves (a
    // fieldset that is disabled, or inert): the menu editor's buttons were read on their way from pale to their own
    // colours, a fifth of a second (CI's `webkit` on PR #47, 2026-11-28: 13 buttons of `/admin/website/navigation`,
    // in one run of two). Once it has started, the wait for animations below sees that change through.
    await expect(page.locator(".editor-form:disabled, .editor-form[inert], .page-editor-canvas[inert]")).toHaveCount(0);
    // And a button the pointer rests on changes its colours over a fifth of a second, and is read in between as words
    // on a ground of nearly their own colour: after "Next" the pointer lies where the payment step puts its buttons
    // (`master`'s WebKit run of 2026-11-28). The pointer is taken off the page's controls.
    await page.mouse.move(0, 0);
    // And words that are still fading in: a step of the booking screen takes 0.3 s to show. Not for ever: on the menu
    // editor's page the wait once never came back (a production build, 2026-11-28; which animation it was is not
    // known). One that has not ended after 3 s is named in the log, and the scan goes on.
    const moving = await page.evaluate(() => {
      const unfinished = () =>
        document.getAnimations().filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity && animation.playState !== "finished");
      const named = (animation: Animation) => {
        const target = (animation.effect as KeyframeEffect | null)?.target;
        const what = (animation as Partial<CSSAnimation>).animationName ?? (animation as Partial<CSSTransition>).transitionProperty ?? animation.id;
        return `${animation.playState} "${what}" on ${target?.nodeName.toLowerCase() ?? "?"}.${String(target?.className ?? "").slice(0, 60)}`;
      };
      return Promise.race([
        Promise.all(unfinished().map((animation) => animation.finished.catch(() => undefined))).then(() => ""),
        new Promise<string>((resolve) => setTimeout(() => resolve(unfinished().map(named).join("; ")), 3_000)),
      ]);
    });
    if (moving) console.warn(`accessibilityProblems: on ${page.url()} this had not ended after 3 s: ${moving}`);
  }
  for (const selector of options.exclude ?? []) builder = builder.exclude(selector);
  const result = await builder.analyze();
  // The scan finishes in a blank page of its own, which it then closes, and the page under test is made the active one
  // again. This was the remedy of 2026-11-21 for a press on "Pay $300 and join" that seemed lost just after a scan. When
  // the same test failed the same way on 2026-11-28, its trace showed the name field empty instead (`fillDetails`), so
  // the press was most likely never lost; the call is kept, as it costs nothing.
  await page.bringToFront();
  return result.violations.map(
    (violation) =>
      `${violation.id} (${violation.impact}): ${violation.help}. At ${violation.nodes
        .slice(0, 3)
        .map((node) => node.target.join(" "))
        .join(", ")}${violation.nodes.length > 3 ? ` and ${violation.nodes.length - 3} more` : ""}`,
  );
}

/**
 * Save a full-page picture for a person to look at. Only when E2E_SHOTS is
 * set, and never allowed to fail a test: the pictures are a review aid.
 */
export async function shot(page: Page, name: string): Promise<void> {
  if (!process.env.E2E_SHOTS) return;
  try {
    // caret "initial": the default hides the text cursor by editing the page's
    // inputs, which the framework then reports as a mismatch with the server's HTML.
    await page.screenshot({ path: `${SHOTS_DIR}/${name}.png`, fullPage: true, timeout: 15_000, caret: "initial" });
  } catch (error) {
    console.warn(`screenshot ${name} skipped:`, error instanceof Error ? error.message.split("\n")[0] : error);
  }
}

/** Read the newest email of one kind sent to an address, from the development outbox. */
export async function latestEmail(
  page: Page,
  kind: string,
  to: string,
): Promise<{ subject: string; body: string; replyTo: string | null }> {
  const outbox = await page.context().newPage();
  try {
    await outbox.goto("/dev/outbox");
    const card = outbox.locator(".admin-card", { hasText: `To ${to} · ${kind}` }).first();
    await expect(card).toBeVisible();
    return {
      subject: (await card.locator("h3").innerText()).trim(),
      body: await card.locator("pre").innerText(),
      replyTo: /Replies go to (\S+)/.exec(await card.innerText())?.[1] ?? null,
    };
  } finally {
    await outbox.close();
  }
}

/** Sign in with an emailed one-time code, the way a person would. */
/**
 * Each address's sign-in cookies once it has signed in during this run (one worker runs every file): signing in again
 * puts them back instead of asking for a new code, 2 to 3 minutes a run (the test audit of 2026-11-30). A session that
 * ended meanwhile (signed out, the address changed) sends the page to sign in, and the address signs in afresh.
 */
const signedIn = new Map<string, Cookie[]>();
const SIGN_IN_COOKIES = new Set(["vs_session", "vs_signed_in"]);

export async function signIn(page: Page, email: string, next = "/account"): Promise<void> {
  const path = next.split("?")[0];
  const kept = signedIn.get(email);
  if (kept) {
    await page.context().addCookies(kept);
    // Whether the session still stands, asked of a route (not a page, which can send to sign-in only after it began to
    // load): a file of the account answers a visitor not signed in with a redirect at once, and anyone else with 404.
    const asked = await page.request.get("/account/receipts/year/1999/pdf", { maxRedirects: 0 });
    if (asked.status() !== 303) {
      await page.goto(next);
      return;
    }
    signedIn.delete(email);
  }
  await page.goto(`/account/sign-in?next=${encodeURIComponent(next)}`);
  await byLabel(page, "Email address").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(byText(page, `We sent a 6-digit code to ${email}.`)).toBeVisible();
  const mail = await latestEmail(page, "login_code", email);
  const code = /code: (\d{6})/.exec(mail.subject)?.[1];
  if (!code) throw new Error(`no code in "${mail.subject}"`);
  await byLabel(page, "6-digit code").fill(code);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => url.pathname === path);
  signedIn.set(email, (await page.context().cookies()).filter((cookie) => SIGN_IN_COOKIES.has(cookie.name)));
}

export const next = (page: Page) => page.getByRole("button", { name: /^Next/ }).click();
export const pickStudio = (page: Page, name: string) => onScreen(page.locator("label.studio-option", { hasText: name })).click();
/** The total row of the price summary currently on screen. */
export const totalRow = (scope: Scope) => onScreen(scope.locator(".price-row.total"));

/**
 * Keeps, in the page, what the browser does to its fields from now on (the focus coming and going, text going in), for
 * `fillDetails` to print when a field loses its value.
 */
function recordFills() {
  const scope = window as unknown as { recordedFills?: string[] };
  if (scope.recordedFills) return;
  const fills: string[] = (scope.recordedFills = []);
  for (const type of ["focusin", "focusout", "beforeinput", "input"]) {
    document.addEventListener(
      type,
      (event) => {
        const field = event.target as Partial<HTMLInputElement> | null;
        if (fills.length < 120) fills.push(`${Math.round(performance.now())} ${type} ${field?.id || field?.nodeName} ${JSON.stringify(field?.value ?? null)}`);
      },
      true,
    );
  }
}

/**
 * The name, the email address and the phone number of a form that asks for the three (the booking screen's details
 * step, the membership's checkout), each checked once all are in.
 *
 * In WebKit a fill made as such a form appears has ended with its field empty, with no error from the fill, four times
 * that were read: the details step twice on 2026-11-23 and the membership's checkout on 2026-11-28 (and, most likely,
 * on 2026-11-21). Each time an answer the form had asked for arrived within the same few milliseconds and drew it
 * again (`/api/props-free`, `/api/booking-config`). The membership's "Pay" then did nothing: the browser's own check of
 * a required field stops the form. How the value is lost is not proved ("Conventions and gotchas" in
 * ProjectLibrary.md): drawing the form again just before or just after the text goes in lost nothing in 348 tries on a
 * Mac. So a field that lost its value is filled again, and what the browser did to it is printed: whether the text
 * ever went in ("input", with the value) is what the next reading needs.
 */
export async function fillDetails(page: Page, customer: { name: string; email: string; phone: string }): Promise<void> {
  const fields = [
    ["Full name *", customer.name],
    ["Email address *", customer.email],
    ["Phone number *", customer.phone],
  ] as const;
  await page.evaluate(recordFills);
  const filled = new Set<string>();
  await expect(async () => {
    for (const [label, value] of fields) {
      const field = byLabel(page, label);
      const held = await field.inputValue();
      if (held === value) continue;
      if (filled.has(label)) {
        const seen = await page.evaluate(() => (window as unknown as { recordedFills?: string[] }).recordedFills?.join(" | ") ?? "nothing kept: the page was loaded again");
        console.warn(`fillDetails: "${label}" held ${JSON.stringify(held)} after it was filled with ${JSON.stringify(value)}. The browser: ${seen}`);
      }
      await field.fill(value);
      filled.add(label);
    }
    for (const [label, value] of fields) await expect(byLabel(page, label)).toHaveValue(value, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

/**
 * A box's height for `expect.poll`. While the page is being drawn again the element has no box for a moment, and
 * `expect.poll` gives up on a callback that throws (the fully booked day's zoom, `webkit-production` on 2026-11-25): no
 * box reads as not a number, which is neither more nor less than anything, so the poll asks again.
 */
export const heightOf = async (locator: Locator): Promise<number> => (await locator.boundingBox())?.height ?? Number.NaN;

/**
 * The policies step (the owner's brief of 2026-11-22, item 6): on to it from the details when not there yet, the
 * policies read to their end (the agreement cannot be ticked before), and agreed to.
 */
export async function agreeToPolicies(page: Page): Promise<void> {
  const step = page.getByRole("heading", { name: "Policies & booking form" });
  if (!(await step.isVisible())) await next(page);
  await expect(step).toBeVisible();
  const box = page.getByRole("region", { name: "Studio policies and booking terms" });
  await box.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  // The statements to initial, one click each (the owner, 2026-11-27): a booking has them or it has none.
  for (const statement of await page.locator(".initials-item input").all()) await statement.check();
  const agree = page.getByRole("checkbox", { name: /I have read and agree/ });
  await expect(agree).toBeEnabled();
  await agree.check();
}

/** Finish checkout and land on the booking page. Returns the booking reference. */
export async function confirmAndGetRef(page: Page, buttonName: RegExp | string): Promise<string> {
  await page.getByRole("button", { name: buttonName }).click();
  await page.waitForURL(/\/booking\/VS-[0-9A-Z]{6}\?t=/);
  await expect(page.getByRole("heading", { name: "Booking Confirmed" })).toBeVisible();
  return (await onScreen(page.locator(".booking-ref")).first().innerText()).trim();
}

/** Choose a length, "2 hr": from the six buttons, or from behind "More" (the owner, 2026-11-25). */
export async function pickLength(page: Page, label: string): Promise<void> {
  const button = page.getByRole("button", { name: label, exact: true });
  await expect(page.locator(".duration-btn").first()).toBeVisible();
  if (!(await button.isVisible())) await page.getByRole("button", { name: "More Durations", exact: true }).click();
  await button.click();
}

/** The whole studio-first flow up to the payment step. */
export async function bookStudioFirstToPayment(
  page: Page,
  options: {
    studios: string[];
    date: string;
    duration: string;
    time: string;
    customer: { name: string; email: string; phone: string };
    code?: string;
    /** Add-ons to tick, by name: "Pet fee". */
    addons?: string[];
  },
): Promise<void> {
  await page.goto("/book");
  for (const studio of options.studios) await pickStudio(page, studio);
  await next(page);
  await byLabel(page, "Date").fill(options.date);
  await pickLength(page, options.duration);
  await page.getByRole("button", { name: options.time, exact: true }).click();
  await next(page);
  await fillDetails(page, options.customer);
  // Equipment is folded away under "Reserve Additional Equipment" until opened (question 155).
  const folded = page.locator("details.equipment-reserve:not([open]) > summary");
  if ((options.addons ?? []).length > 0 && (await folded.count()) > 0) await folded.click();
  for (const addon of options.addons ?? []) await page.getByRole("checkbox", { name: new RegExp(addon) }).check();
  if (options.code) {
    await byLabel(page, "Have a code?").fill(options.code);
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(byText(page, `Code ${options.code} applied.`)).toBeVisible();
  }
  await agreeToPolicies(page);
  await next(page);
}

/** The Staff page's switches for Studio Attendants (photographers have a set of their own, question 153). */
export function attendants(page: Page) {
  return page.getByRole("form", { name: "What Studio Attendants can do" });
}
