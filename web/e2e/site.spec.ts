import { expect } from "@playwright/test";
import {
  accessibilityProblems,
  agreeToPolicies,
  attendants,
  openNotFound,
  bookStudioFirstToPayment,
  byLabel,
  byText,
  menuLink,
  confirmAndGetRef,
  dateAhead,
  plainWeekday,
  fillDetails,
  followLink,
  heightOf,
  latestEmail,
  next,
  onScreen,
  openMenuDropdown,
  pickLength,
  pickStudio,
  requestsSettled,
  shot,
  signIn,
  todayInStudio,
  totalRow,
  watchBrowser,
} from "./helpers";
import { test } from "./test";
import { addDays, longDateLabel } from "../src/lib/domain/time";

/**
 * The site clicked through in a real browser, in the order a business day
 * might go. Tests share one database and build on each other, so they run
 * serially and a failure skips the rest.
 */
test.describe.configure({ mode: "serial" });

const NEAR = dateAhead(3); // inside the 7-day refund window
const FAR = dateAhead(15); // refundable: more than 7 days ahead
// Paid with a weekday reschedule code, so not a main holiday; between its neighbours (15 and 24 days ahead) either way.
const LATER = plainWeekday([21, 20, 19, 18, 17, 16], [dateAhead(15), dateAhead(24)]);
const SATURDAY = dateAhead(3, "saturday");
const DOOR_DAY = dateAhead(24); // a day no other test books
const WITHDRAWN_DAY = dateAhead(31); // likewise, for the add-on withdrawn during checkout
const MOVE_FROM = dateAhead(38); // and for the discounted booking that is moved
const MOVE_TO = dateAhead(45);
const FREE_HOUR_DAY = dateAhead(52); // and for the bookings made with a free hour
const PHOTO_DAY = dateAhead(59); // and for the photography sessions
const LOST_DAY = dateAhead(66); // and for the booking whose answer is lost on the way
const REFUSED_DAY = dateAhead(73); // and for the booking whose refund the card processor refuses
const EMAIL_DAY = dateAhead(129); // and for the booking whose confirmation the owners reworded
const MEMBER_DAY = dateAhead(143); // and for the booking a membership's hours pay for
const REPRICE_SATURDAY = dateAhead(150, "saturday"); // and for the booking the studio moves to a day that costs less
const REPRICE_WEEKDAY = dateAhead(164);
const TAX_DAY = dateAhead(171); // and for the booking made while the owners charge a sales tax
const CODE_DAYS_SATURDAY = dateAhead(157, "saturday"); // a Saturday a weekdays-only code is tried on, and nothing booked
const SALE_DAY = dateAhead(87); // and for the booking made at a sale's price

const jane = { name: "Jane Smith", email: "jane.e2e@example.com", phone: "407-555-0100" };
const bob = { name: "Bob Brown", email: "bob.e2e@example.com", phone: "407-555-0111" };
const tess = { name: "Tess Tanner", email: "tess.e2e@example.com", phone: "407-555-0133" };
const OWNER = "owner@studio.test";
// The first owner has used up the three sign-in codes an address may ask for in 15 minutes.
const SECOND_OWNER = "owner2@studio.test";
// And so has the second, by the end of the run.
const THIRD_OWNER = "owner3@studio.test";
// And the third. This one looks customers up.
const FIFTH_OWNER = "owner5@studio.test";
// This one rewords an email, changes a membership plan and gives a member an hour.
const EMAILS_OWNER = "owner13@studio.test";
// This one changes a bundle's prices, and later moves a booking to a day that costs less and refunds the difference.
const PRICES_OWNER = "owner14@studio.test";
/** Chooses the contact form's inbox. Each owner signs in only a few times: the site sends an address three codes in 15 minutes. */
const INBOX_OWNER = "owner15@studio.test";
/** Writes the booking form and its agreements. */
const FORMS_OWNER = "owner16@studio.test";
/** Looks at the fully booked day. */
const FULL_DAY_OWNER = "owner17@studio.test";
/** Puts a studio on sale. */
const SALE_OWNER = "owner19@studio.test";
const HOLIDAY_OWNER = "owner23@studio.test";
/** The back arrow (Website Fixes of 2026-11-30, item 12). */
const BACK_OWNER = "owner24@studio.test";
/** The equipment, an add-on added from the calendar and signing in person (the owners' Website Fixes of 2026-12-01). */
const IPAD_OWNER = "owner25@studio.test";
/** The owner of the Staff Schedule's test. */
const SCHEDULE_OWNER = "owner26@studio.test";
/** Reviews the refund a cancellation suggests (question 178). */
const REFUNDS_OWNER = "owner27@studio.test";
/** The owner who adds a seasonal decor setup (question 101). */
const SETUPS_OWNER = "owner22@studio.test";
const STAFF = "sam.e2e@studio.test";
const MANAGER = "mia.e2e@studio.test";
const PHOTOGRAPHER = "pat.e2e@studio.test";

let rescheduleCode = "";
// Three free hours the owner hands Jane: two are used in a later test, the third stays available.
let freeHourCodes: string[] = [];

// Any error the browser reports (a script error, a mismatch between the
// server's HTML and the page) fails the test that caused it.
let browserProblems: string[] = [];
test.beforeEach(({ page }) => {
  browserProblems = [];
  watchBrowser(page, (problem) => browserProblems.push(problem));
});
test.afterEach(() => {
  expect(browserProblems, "errors reported by the browser").toEqual([]);
});

test("public pages show the studios and the live price list", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Where Every Frame/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Studio Blanche" })).toBeVisible();
  await expect(byText(page, "From $88/hour")).toBeVisible();
  await shot(page, "01-home");
  // For search engines and shared links: the studio as a business, from the admin's details, and the page's own title.
  const business = JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent()) ?? "{}");
  expect(business).toMatchObject({ "@type": "LocalBusiness", name: "The Visuals Photo Studio", telephone: "(407) 663-6109" });
  expect(business.address).toMatchObject({ addressLocality: "Winter Park", addressRegion: "FL", postalCode: "32792" });
  // The hour's prices, lowest to highest, and what the page says of itself (the owner, 2026-11-28: search engines).
  expect(business.priceRange).toMatch(/^\$\d+-\$\d+ an hour$/);
  expect(business.description).toContain("natural-light photo studios in Winter Park");
  await expect(page).toHaveTitle("Winter Park Photo Studio Rental | The Visuals Photo Studio");
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "Winter Park Photo Studio Rental | The Visuals Photo Studio");
  // Each page has a description of its own, not the website's.
  const descriptions = new Set<string>();
  for (const path of ["/", "/studios", "/rates", "/services", "/faq", "/policies", "/memberships", "/contact", "/book"]) {
    const response = await page.request.get(path);
    const found = /<meta name="description" content="([^"]*)"/.exec(await response.text())?.[1] ?? "";
    expect(found.length, path).toBeGreaterThan(80);
    expect(found.length, path).toBeLessThanOrEqual(165);
    descriptions.add(found);
  }
  expect(descriptions.size).toBe(9);
  // The website's own address, made whole with SITE_URL (https against a production build, E2E_BUILD=1).
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /^https?:\/\/localhost:\d+\/?$/);

  await page.goto("/rates");
  await expect(page.getByRole("heading", { name: "Studio Rates" })).toBeVisible();
  // The studios' rental prices, not photography's sessions further down (brief of 2026-11-24).
  const rentals = page.locator(".rates-grid:not(.session-prices, .bundle-prices) > .rate-card");
  const blanche = rentals.filter({ hasText: "Studio Blanche" });
  await expect(blanche.getByRole("columnheader", { name: /Mon-Fri/i })).toBeVisible();
  await expect(blanche.getByRole("columnheader", { name: /Sat-Sun/i })).toBeVisible();
  await expect(blanche.getByRole("row", { name: /1\.5 hours/ })).toContainText("$142.50");
  await expect(blanche.getByRole("row", { name: /4 hours/ })).toContainText("$320");
  await expect(blanche.getByRole("row", { name: /4 hours/ })).toContainText("$345");
  await expect(rentals.filter({ hasText: "Studio Dayglow" }).getByRole("row", { name: /8 hours/ })).toContainText("$540");
  await shot(page, "02-rates");

  await page.goto("/policies");
  const afterHours = byText(page, /After-hours bookings are available by request/);
  await expect(afterHours.getByRole("link", { name: "contact form" })).toHaveAttribute("href", "/contact");
  // The terms follow the settings: 7 days for a rental (the owner's answer of 2026-11-17) and a 5% fee.
  await expect(byText(page, /Cancellations made 7 days \(168 hours\) or more before the appointment/)).toBeVisible();
  // Food and drinks stay outside the studios (the same answers).
  await expect(byText(page, "Food and drinks are not allowed inside the studios.")).toBeVisible();
  await expect(byText(page, /excluding the non-refundable payment processing fee \(5%\)/)).toBeVisible();
  await expect(byText(page, /Sessions are booked at least 14 days ahead\./)).toBeVisible();
  await expect(byText(page, /A pet fee of \$40 applies per reservation.* If your pet does not come, the fee is returned to you as\s+studio credit/)).toBeVisible();
  await page.goto("/studios");
  await expect(page.getByRole("heading", { name: "Studio Paris" })).toBeVisible();

  // Photography sessions are described, and booked online.
  await page.goto("/services");
  await expect(page.getByRole("heading", { name: "Professional Photography" })).toBeVisible();
  await expect(page.getByRole("row", { name: /2 hours/ })).toContainText("30");
  await expect(byText(page, /Please book at least 14 days ahead\./)).toBeVisible();
  await shot(page, "02a-photography");
  await page.getByRole("link", { name: "Book a Photographer" }).click();
  await expect(page.getByRole("heading", { name: "Book a Photographer" })).toBeVisible();
  // The booking screens have an address of their own for search engines too, and say what they are when shared.
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/book\/photography$/);
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "Book a Photographer");
  // One address, whichever studio a link chose.
  await page.goto("/book?studio=paris");
  await expect(page.getByRole("heading", { name: "Reserve Your Studio" })).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/book$/);
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "Book a Studio");
});

test("guest information answers with the current rules and prices", async ({ page }) => {
  await page.goto("/faq");
  await expect(page.getByRole("heading", { name: "Guest Information" })).toBeVisible();
  // A link to it, shared, says what it is.
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "Guest Information & FAQ | The Visuals Photo Studio");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/faq$/);

  // Answers are closed until asked for.
  const refunds = page.locator("details.faq-item", { hasText: "Can I cancel, and do I get a refund?" });
  await expect(refunds.locator(".faq-answer")).toBeHidden();
  await refunds.locator("summary").click();
  await expect(refunds.locator(".faq-answer")).toContainText("Cancel 7 days (168 hours) or more before your start time");
  await expect(refunds.locator(".faq-answer")).toContainText("less the 5% payment processing fee");

  const moving = page.locator("details.faq-item", { hasText: "Can I move my booking to another time?" });
  await moving.locator("summary").click();
  await expect(moving.locator(".faq-answer")).toContainText("Yes, until 2 days before it starts.");
  await expect(moving.locator(".faq-answer")).toContainText("You can move a booking once free of charge. To move it again, contact the studio: each further move costs $20.");

  const loyalty = page.locator("details.faq-item", { hasText: "Do returning guests get anything?" });
  await loyalty.locator("summary").click();
  await expect(loyalty.locator(".faq-answer")).toContainText(
    "When you have visited us 5 times, on separate days, we email you a code for one free hour in any studio.",
  );
  await expect(loyalty.locator(".faq-answer")).toContainText("It is valid for 90 days.");
  await expect(loyalty.locator(".faq-answer")).toContainText("and neither does a photography session with our photographer");

  const pets = page.locator("details.faq-item", { hasText: "Can I bring my pet?" });
  await pets.locator("summary").click();
  await expect(pets.locator(".faq-answer")).toContainText("Pets are welcome in Studio Dayglow only.");
  await expect(pets.locator(".faq-answer")).toContainText("The other studios and all common areas are pet-free.");
  await expect(pets.locator(".faq-answer")).toContainText("A pet fee of $40 applies");
  await shot(page, "02b-guest-information");

  // The menu leads here.
  await page.goto("/");
  await openMenuDropdown(page, "Info");
  await page.getByRole("link", { name: "Guest Information" }).first().click();
  await expect(page).toHaveURL(/\/faq$/);
});

test("a visitor's message reaches the owner, who can reply straight to the visitor", async ({ page }) => {
  await page.goto("/book");
  await byText(page, /After-hours bookings are available by request/).getByRole("link", { name: "contact form" }).click();
  await expect(page).toHaveURL(/\/contact$/);
  await expect(page.getByRole("heading", { name: "Contact Us" })).toBeVisible();
  await expect(byText(page, "Mon-Fri: 9:00 AM - 7:00 PM")).toBeVisible();

  // An address the server would refuse is refused by the browser first, by the same rule: the form is not sent.
  await byLabel(page, "Your name").fill("Vera Visitor");
  const email = byLabel(page, "Email address");
  await email.fill("vera@nowhere");
  await byLabel(page, "Topic").selectOption({ label: "Photography session" });
  await byLabel(page, "Message").fill("Do you photograph newborns?");
  await page.getByRole("button", { name: "Send Message" }).click();
  expect(await email.evaluate((input: HTMLInputElement) => input.validity.patternMismatch)).toBe(true);
  // Sent all the same, as a browser without that check would: the server refuses it, and nothing typed is lost.
  await email.evaluate((input: HTMLInputElement) => input.removeAttribute("pattern"));
  await page.getByRole("button", { name: "Send Message" }).click();
  await expect(onScreen(page.locator(".field-error"))).toHaveText("Please enter a valid email address.");
  await expect(byLabel(page, "Your name")).toHaveValue("Vera Visitor");
  await expect(byLabel(page, "Topic")).toHaveValue("photography");
  await expect(byLabel(page, "Message")).toHaveValue("Do you photograph newborns?");
  await shot(page, "02c-contact");

  await byLabel(page, "Email address").fill("vera.e2e@example.com");
  await page.getByRole("button", { name: "Send Message" }).click();
  await expect(page.getByRole("heading", { name: "Message Sent" })).toBeVisible();

  const mail = await latestEmail(page, "contact_message", OWNER);
  expect(mail.subject).toBe("Website message from Vera Visitor: Photography session");
  expect(mail.body).toContain("Vera Visitor <vera.e2e@example.com> wrote through the contact page.");
  expect(mail.body).toContain("Do you photograph newborns?");
  expect(mail.replyTo).toBe("vera.e2e@example.com");

  // The form can be used again.
  await page.getByRole("button", { name: "Send another message" }).click();
  await expect(byLabel(page, "Your name")).toHaveValue("");

  // A message with paragraphs that fills the box to its limit is accepted whole. The browser sends each
  // line break as two characters, which once made the server refuse it and cut its end off.
  const long = "Hello.\n\n".repeat(50) + "x".repeat(3600);
  expect(long).toHaveLength(4000);
  await byLabel(page, "Your name").fill("Vera Visitor");
  await byLabel(page, "Email address").fill("vera.e2e@example.com");
  await byLabel(page, "Topic").selectOption({ label: "After-hours booking" });
  await byLabel(page, "Message").fill(long);
  await page.getByRole("button", { name: "Send Message" }).click();
  await expect(page.getByRole("heading", { name: "Message Sent" })).toBeVisible();
  const request = await latestEmail(page, "contact_message", OWNER);
  expect(request.subject).toBe("Website message from Vera Visitor: After-hours booking");
  expect(request.body).toContain("x".repeat(3600));

  // The owners choose the inbox the messages go to (their note of 2026-11-22: hello@), and can go back to the default.
  await signIn(page, INBOX_OWNER, "/admin/settings");
  const inbox = onScreen(page.locator("#contact-inbox"));
  await expect(inbox).toContainText(`Empty, so they go to the site's notification address: ${OWNER}.`);
  await byLabel(page, "Send to").fill("Front.Desk@Studio.test");
  await page.getByRole("button", { name: "Save email" }).click();
  await expect(byText(page, "Saved. Contact form messages will go to front.desk@studio.test.")).toBeVisible();
  await page.goto("/contact");
  await byLabel(page, "Your name").fill("Vera Visitor");
  await byLabel(page, "Email address").fill("vera.e2e@example.com");
  await byLabel(page, "Topic").selectOption({ label: "Photography session" });
  await byLabel(page, "Message").fill("And do you have a makeup station?");
  await page.getByRole("button", { name: "Send Message" }).click();
  await expect(page.getByRole("heading", { name: "Message Sent" })).toBeVisible();
  expect((await latestEmail(page, "contact_message", "front.desk@studio.test")).body).toContain("And do you have a makeup station?");
  await page.goto("/admin/settings");
  await byLabel(page, "Send to").fill("not an address");
  await byLabel(page, "Send to").evaluate((input: HTMLInputElement) => (input.type = "text"));
  await page.getByRole("button", { name: "Save email" }).click();
  await expect(byText(page, "Not saved: please enter a valid email address.")).toBeVisible();
  await byLabel(page, "Send to").fill("");
  await page.getByRole("button", { name: "Save email" }).click();
  await expect(byText(page, "Saved. Contact form messages will go to the site's notification address.")).toBeVisible();
});

test("the booking screen can be used from the keyboard", async ({ page }) => {
  await page.goto("/book");
  const paris = onScreen(page.locator("label.studio-option", { hasText: "Studio Paris" }));
  const box = paris.getByRole("checkbox");
  // A studio's checkbox is not drawn itself: its card shows where the keyboard is, and Space chooses it.
  await page.keyboard.press("Tab");
  await box.focus();
  await expect(box).toBeFocused();
  await expect(paris.locator(".studio-option-card")).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Space");
  await expect(box).toBeChecked();
  // "Next" goes away with its step. The focus moves to the new step's heading, so that Tab goes on from there, not
  // from the top of the page again, and a screen reader says where the customer is now.
  await page.getByRole("button", { name: /^Next/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Select date, duration & time" })).toBeFocused();
});

test("the browser's Back button goes a step back on the booking screen, and a refresh keeps the step and what was typed", async ({ page }) => {
  // The owners' decision of 2026-11-27 (the preview test of 2026-11-21, point 12): Back left the booking for the page
  // before it, and a refresh started it again. Nothing is booked here.
  const day = dateAhead(94);
  const paris = onScreen(page.locator("label.studio-option", { hasText: "Studio Paris" })).getByRole("checkbox");
  await page.goto("/rates");
  await page.goto("/book");
  await pickStudio(page, "Studio Paris");
  await next(page);
  await byLabel(page, "Date").fill(day);
  await pickLength(page, "1 hr");
  await page.getByRole("button", { name: "10:00 AM", exact: true }).click();
  await next(page);
  await fillDetails(page, tess);
  // Each step is an entry of the browser's history, marked in the address.
  await expect(page).toHaveURL(/\/book#step-details$/);

  // Back: the day and its times, with the day and the time still chosen. Back again: the studios, with Paris chosen.
  await page.goBack();
  await expect(byLabel(page, "Date")).toHaveValue(day);
  await expect(page.getByRole("button", { name: "10:00 AM", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/\/book#step-when$/);
  await page.goBack();
  await expect(paris).toBeChecked();
  await expect(page).toHaveURL(/\/book#step-studios$/);
  // Forward, twice: the details as they were typed.
  await page.goForward();
  await expect(byLabel(page, "Date")).toHaveValue(day);
  await page.goForward();
  await expect(byLabel(page, "Full name *")).toHaveValue(tess.name);

  // A refresh: the same step, with what was typed.
  await page.reload();
  await expect(byLabel(page, "Full name *")).toHaveValue(tess.name);
  await expect(byLabel(page, "Email address *")).toHaveValue(tess.email);
  await expect(byLabel(page, "Phone number *")).toHaveValue(tess.phone);
  await expect(page).toHaveURL(/\/book#step-details$/);
  // The screen's own Back goes through the same entries, so the browser's Forward comes back to the details.
  await page.getByRole("button", { name: "← Back" }).click();
  await expect(byLabel(page, "Date")).toHaveValue(day);
  await expect(page.getByRole("button", { name: "10:00 AM", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/\/book#step-when$/);
  await page.goForward();
  await expect(byLabel(page, "Full name *")).toHaveValue(tess.name);

  // On to the payment step, and a refresh there: the policies are shown, to be agreed to again.
  await agreeToPolicies(page);
  await next(page);
  await expect(page.getByRole("button", { name: /^Confirm & pay/ })).toBeVisible();
  await expect(page).toHaveURL(/\/book#step-pay$/);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Policies & booking form" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /I have read and agree/ })).not.toBeChecked();
  await expect(page.getByRole("checkbox", { name: /renting studio space only/ })).not.toBeChecked();
  await expect(page).toHaveURL(/\/book#step-policies$/);

  // Back from the booking's first step leaves it for the page before it, as it always did.
  await page.goBack();
  await expect(byLabel(page, "Full name *")).toHaveValue(tess.name);
  await page.goBack();
  await expect(byLabel(page, "Date")).toHaveValue(day);
  await page.goBack();
  await expect(paris).toBeChecked();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Studio Rates" })).toBeVisible();
  // And the booking page opened afresh is a new booking: nothing of the one left behind is in it.
  await page.goto("/book");
  await expect(paris).not.toBeChecked();
  await expect(page).toHaveURL(/\/book$/);
  await pickStudio(page, "Studio Blanche");
  await next(page);
  await expect(byLabel(page, "Date")).toHaveValue("");
});

test("the website fixes of 2026-11-24: three ways to book, the studios' sections, photography's prices, memberships in the menu", async ({ page }) => {
  // Home: "Three Ways to Book", each card a link to its way (migration 0068 on a stored home page).
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Three Ways to Book" })).toBeVisible();
  const knowTime = page.getByRole("link", { name: /Know the time\?/ });
  await expect(knowTime).toHaveAttribute("href", "/book?by=date");
  await knowTime.click();
  await page.waitForURL((url) => url.pathname === "/book" && url.searchParams.get("by") === "date");
  await expect(page.getByRole("radio", { name: /I want to choose the date first/ })).toHaveAttribute("aria-checked", "true");
  await page.goto("/");
  const moreSpace = page.getByRole("link", { name: /Need more space\?/ });
  await expect(moreSpace).toHaveAttribute("href", "/book?studio=paris");
  await moreSpace.click();
  await page.waitForURL((url) => url.pathname === "/book" && url.searchParams.get("studio") === "paris");
  await expect(page.getByRole("checkbox", { name: /Studio Paris/ })).toBeChecked();

  // The studios: the original website's sections, each opened by its title (migration 0069).
  await page.goto("/studios");
  const blanche = page.locator("section#blanche");
  await expect(blanche.getByText("Brown leather statement couch")).toBeHidden();
  await blanche.locator("summary", { hasText: "Furniture" }).click();
  await expect(blanche.getByText("Brown leather statement couch")).toBeVisible();
  await expect(page.locator("section#dayglow summary", { hasText: "Pets" })).toBeVisible();

  // Rates: photography's sessions, as booking prices them (migration 0070), and Memberships in the main menu.
  await page.goto("/rates");
  const paris = page.getByRole("region", { name: "Photography in Studio Paris" });
  await expect(paris).toContainText("$315");
  await expect(paris.getByRole("link", { name: "Book a Session: Studio Paris" })).toHaveAttribute("href", "/book/photography?studio=paris");
  await expect(page.locator(".site-nav").getByRole("link", { name: "Memberships", exact: true })).toHaveAttribute("href", "/memberships");
});

test("every page starts with a link that skips the menu", async ({ page, browserName }) => {
  for (const path of ["/", "/book"]) {
    await page.goto(path);
    const skip = page.getByRole("link", { name: "Skip to content" });
    // Out of sight until the keyboard reaches it.
    expect((await skip.boundingBox())?.width).toBeLessThanOrEqual(1);
    if (browserName === "chromium") {
      // The first stop of Tab. WebKit's Tab passes links by, as Safari's does unless its setting asks otherwise.
      await page.keyboard.press("Tab");
      await expect(skip).toBeFocused();
    } else {
      await skip.focus();
    }
    expect((await skip.boundingBox())?.width).toBeGreaterThan(60);
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page.locator("main#main")).toBeFocused();
    if (browserName === "chromium") {
      // The next stop is in the page, past the menu's.
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => Boolean(document.activeElement?.closest("main#main") && document.activeElement !== document.querySelector("main")))).toBe(true);
      expect(await page.evaluate(() => Boolean(document.activeElement?.closest("header, nav")))).toBe(false);
    }
  }
});

test("books two studios together, starting from the studios", async ({ page }) => {
  await page.goto("/book");
  await shot(page, "03-book-start");
  await pickStudio(page, "Studio Blanche");
  await pickStudio(page, "Studio Dayglow");
  await next(page);
  await expect(byText(page, /add Paris or choose a different combination/)).toBeVisible();
  await pickStudio(page, "Studio Blanche");
  await pickStudio(page, "Studio Paris");
  await next(page);

  // The duration first, then a month calendar of the days it fits on (the owner's brief of 2026-11-22, item 3).
  await expect(byText(page, "Choose a duration to see the days it fits on.")).toBeVisible();
  await page.getByRole("button", { name: "1 hr", exact: true }).click();
  await expect(byText(page, "Only the days on which your length fits can be chosen.")).toBeVisible();
  await byLabel(page, "Date").fill(NEAR);
  const nearDay = page.getByRole("button", { name: new RegExp(`^${longDateLabel(NEAR)}$`) });
  await expect(nearDay).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: new Date(`${NEAR}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }) })).toBeVisible();
  await shot(page, "03b-month-calendar");
  expect(await accessibilityProblems(page), "the month calendar").toEqual([]);
  // The bundle's own price for an hour (the owner's brief of 2026-11-24, item 4), not the two studios' prices.
  await expect(totalRow(page)).toContainText("$115");

  await expect(page.getByRole("button", { name: "10:00 AM", exact: true })).toBeVisible();
  await shot(page, "04-times-studio-first");
  await page.getByRole("button", { name: "10:00 AM", exact: true }).click();
  await next(page);

  // Nothing is submitted until the customer has read the policies to their end and agreed to them, on a step of its
  // own (the owner's brief of 2026-11-22, item 6).
  await fillDetails(page, jane);
  await next(page);
  await expect(page.getByRole("heading", { name: "Policies & booking form" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "I have read and agree to The Visuals Photo Studio’s policies and booking terms." })).toBeDisabled();
  await expect(byText(page, "Scroll to the end of the policies to agree.")).toBeVisible();
  await expect(onScreen(page.getByRole("region", { name: "Studio policies and booking terms" }))).toContainText("Cancellations & Rescheduling");
  await next(page);
  await expect(onScreen(page.locator(".flash-error"))).toHaveText("Please read the policies to the end.");
  await agreeToPolicies(page);
  await shot(page, "05-details");
  await next(page);

  await expect(byText(page, /No card processor is connected/)).toBeVisible();
  const ref = await confirmAndGetRef(page, "Confirm & pay $115");
  expect(ref).toMatch(/^VS-[0-9A-Z]{6}$/);
  const card = page.locator(".confirmation-card");
  // The two studios at the bundle's price, on one line.
  await expect(card.getByText("Studio Dayglow + Studio Paris", { exact: true })).toBeVisible();
  await expect(totalRow(card)).toContainText("$115");
  await shot(page, "06-confirmation");
  expect(await accessibilityProblems(page), "the client's booking page").toEqual([]);

  const mail = await latestEmail(page, "booking_confirmation", jane.email);
  expect(mail.subject).toBe(`Booking confirmed: ${ref}`);
  expect(mail.body).toContain("Studio Dayglow + Studio Paris");
});

test("a taken time is no longer offered, nor any time within 15 minutes of it", async ({ page }) => {
  await page.goto("/book");
  await pickStudio(page, "Studio Dayglow");
  await next(page);
  await byLabel(page, "Date").fill(NEAR);
  await page.getByRole("button", { name: "1 hr", exact: true }).click();
  await expect(page.getByRole("button", { name: "12:00 PM", exact: true })).toBeVisible();
  // Dayglow is booked from 10:00 to 11:00. An hour that overlaps it is not offered.
  for (const taken of ["9:15 AM", "10:00 AM", "10:45 AM"]) {
    await expect(page.getByRole("button", { name: taken, exact: true })).toHaveCount(0);
  }
  // Nor one that would leave less than 15 minutes between the two appointments.
  await expect(page.getByRole("button", { name: "9:00 AM", exact: true })).toHaveCount(0); // would end as the next begins
  await expect(page.getByRole("button", { name: "11:00 AM", exact: true })).toHaveCount(0); // would begin as the last ends
  // Start times come every 15 minutes: the first free one is a quarter past.
  await expect(page.getByRole("button", { name: "11:15 AM", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "11:30 AM", exact: true })).toBeVisible();
});

test("starting from the time shows which studios are free, and books one", async ({ page }) => {
  await page.goto("/book");
  await page.getByRole("radio", { name: /I want to choose the date first/ }).click();
  await byLabel(page, "Date").fill(NEAR);
  await page.getByRole("button", { name: "1 hr", exact: true }).click();

  // The same month calendar as when booking by studio (question 185), with the day typed chosen in it.
  await expect(page.locator(".month-cal-grid [aria-pressed=true]")).toBeVisible();
  // Dayglow and Paris are booked at 10:00, so only Blanche is free then: the free studios by name (question 186).
  await expect(page.getByRole("button", { name: /^10:00 AM/ })).toHaveText(/^10:00 AM\s*Blanche$/);
  await expect(page.getByRole("button", { name: /^2:00 PM/ })).toHaveText(/^2:00 PM\s*Blanche, Dayglow, Paris$/);
  await shot(page, "07-times-time-first");
  await page.getByRole("button", { name: /^10:00 AM/ }).click();
  await next(page);

  const option = (name: string) => onScreen(page.locator("label.studio-option", { hasText: name }));
  await expect(option("Studio Paris")).toContainText("Not available at this time");
  await expect(option("Studio Dayglow")).toContainText("Not available at this time");
  await expect(option("Studio Blanche")).toContainText("$88 for 1 hour");
  await shot(page, "08-studios-time-first");
  await pickStudio(page, "Studio Blanche");
  await next(page);

  await fillDetails(page, bob);
  await agreeToPolicies(page);
  await next(page);
  await confirmAndGetRef(page, "Confirm & pay $88");
});

test("a customer signs in, sees their booking, and turns it into a reschedule code", async ({ page }) => {
  // The account opens on an overview: the next appointment, the stamps towards a free hour, and the ways on.
  await signIn(page, jane.email);
  await expect(byText(page, `Signed in as ${jane.email}`)).toBeVisible();
  const nextUp = onScreen(page.locator(".account-card", { hasText: "Your next appointment" }));
  await expect(nextUp).toContainText("Studio Dayglow + Studio Paris");
  await expect(nextUp).toContainText("10:00 AM - 11:00 AM (1 hour)");
  const loyalty = onScreen(page.locator(".account-card", { hasText: "My Loyalty Rewards" }));
  await expect(loyalty).toContainText("0 / 5");
  await expect(loyalty).toContainText("five more stamps until your free studio hour");
  // Her loyalty in figures (the owner's answer of 2026-11-23): nothing yet.
  const fact = (card: typeof loyalty, term: string) => card.locator(".reward-facts div", { hasText: term }).locator("dd");
  await expect(fact(loyalty, "Stamps collected")).toHaveText("0");
  await expect(fact(loyalty, "Free hours to use")).toHaveText("None");
  const book = onScreen(page.locator(".account-book"));
  await expect(book.getByRole("link", { name: "Book a studio", exact: true })).toBeVisible();
  await expect(book.getByRole("link", { name: "Book a photographer", exact: true })).toBeVisible();
  await shot(page, "09-account");
  expect(await accessibilityProblems(page), "the account's overview, with an appointment").toEqual([]);

  // My Appointments: everything still to come, with its details and the ways to change it.
  await page.getByRole("link", { name: "View all appointments" }).click();
  await expect(page.getByRole("heading", { name: "My Appointments" })).toBeVisible();
  const card = onScreen(page.locator(".admin-card", { hasText: "Studio Dayglow + Studio Paris" }));
  await expect(card).toBeVisible();
  await expect(card).toContainText("Confirmed");
  // Bob's booking is not shown to Jane.
  await expect(byText(page.locator("main .container-sm"), "Studio Blanche")).toHaveCount(0);
  await shot(page, "09a-account-appointments");
  expect(await accessibilityProblems(page), "My Appointments, with an appointment").toEqual([]);
  // What Jane agreed to at checkout, to read again from her account (the November 20 brief).
  await expect(card.locator(".accepted-terms")).toContainText(/Studio Policies, version 1, accepted/);
  await card.getByRole("link", { name: "Studio Policies" }).click();
  await expect(page.getByRole("heading", { name: "Studio Policies", level: 2 })).toBeVisible();
  await expect(onScreen(page.locator(".accepted-words"))).toContainText("Cancellations & Rescheduling");
  await page.getByRole("link", { name: "Back to My Appointments" }).click();

  await card.getByRole("button", { name: "Reschedule" }).click();
  // Booked for a weekday, so the code is for weekdays (the owner, 2026-11-28): said before the release, and with the code.
  // The new time is chosen first (question 175): the booking keeps its time until the new one is confirmed.
  await expect(
    byText(card, /You will get a code worth \$115, valid for 90 days, to book your new time with\. This booking keeps its time until the new booking is confirmed; then it is released\..* The code is for a booking on a weekday \(Monday to Friday, not a holiday\)/),
  ).toBeVisible();
  await card.getByRole("button", { name: "Yes, send my code" }).click();
  await expect(byText(card, /Your booking keeps its time until you book the new one.* Your code is worth \$115 .* The code is for a booking on a weekday/)).toBeVisible();
  rescheduleCode = (await card.locator(".booking-ref").innerText()).trim();
  expect(rescheduleCode).toMatch(/^[A-Z]{1,3}-RS-\d{4}(-\d+)?$/);
  await shot(page, "10-reschedule-code");

  // The way on: the booking screen with her studios, the length and the code chosen for her.
  const bookNew = card.getByRole("link", { name: "Book your new time" });
  await expect(bookNew).toHaveAttribute("href", new RegExp(`^/book\\?studio=dayglow%2Cparis&duration=60&code=${rescheduleCode}$`));

  const mail = await latestEmail(page, "reschedule_code", jane.email);
  expect(mail.body).toContain(`Reschedule code: ${rescheduleCode}`);
  expect(mail.body).toContain("keeps its time until you book the new one with this code");

  // Until then her booking stands, and its page says the code waits.
  await page.reload();
  await expect(card).toContainText("Confirmed");
  await card.getByRole("button", { name: "Reschedule" }).click();
  await expect(byText(card, `You asked to reschedule this booking: your code ${rescheduleCode} is worth $115.`)).toBeVisible();
  await card.getByRole("button", { name: "Keep my booking" }).click();


  // The code is listed in the account from now on: it is credit, not a reward.
  await page.getByRole("link", { name: "My Rewards", exact: true }).click();
  await expect(page.getByRole("heading", { name: "My Rewards", level: 1 })).toBeVisible();
  await expect(byText(page, rescheduleCode)).toBeVisible();
  await expect(byText(page, "$115 credit from a rescheduled booking")).toBeVisible();
  await expect(byText(page, /You have not earned a reward yet\. Your first free studio hour comes with your 5th stamp\./)).toBeVisible();
  expect(await accessibilityProblems(page), "My Rewards, with credit").toEqual([]);

  // Nobody else's receipt can be opened, and a year with no payments has no file.
  expect((await page.request.get("/account/receipts/VS-NOPE22/pdf")).status()).toBe(404);
  expect((await page.request.get("/account/receipts/year/1999/pdf")).status()).toBe(404);
});

test("the released time is bookable again, and the code pays for a new booking with no card", async ({ page }) => {
  // Before she books, she checks what her code is worth (the owner's brief of 2026-11-22, item 5). It spends nothing.
  await page.goto("/book");
  await page.getByRole("button", { name: "Check Code Balance" }).click();
  await page.getByLabel(/^Your code/).fill(rescheduleCode.toLowerCase());
  await page.getByRole("button", { name: "Check balance" }).click();
  const balance = onScreen(page.locator(".code-balance-result"));
  await expect(balance).toContainText(`Reschedule code · ${rescheduleCode}`);
  await expect(balance).toContainText("$115 remaining");
  await expect(balance).toContainText(/Valid until [A-Z][a-z]{2} \d{1,2}, \d{4}/);
  await expect(balance).toContainText("Works only with the email address it was sent to.");
  await shot(page, "11-code-balance");
  expect(await accessibilityProblems(page), "the booking page, with a code's balance").toEqual([]);

  await bookStudioFirstToPayment(page, {
    studios: ["Studio Dayglow", "Studio Paris"],
    date: LATER,
    duration: "1 hr",
    time: "2:00 PM",
    customer: jane,
    code: rescheduleCode,
  });
  await expect(byText(page, "Nothing to pay: your code covers this booking. No card is needed.")).toBeVisible();
  await expect(totalRow(page)).toContainText("$0");
  await shot(page, "11-pay-with-code");
  await confirmAndGetRef(page, "Confirm booking");
  await expect(byText(page, "Paid with reschedule code")).toBeVisible();
  const newBooking = page.url();

  // Confirmed: the booking she moved is released now (question 175). It keeps its record, under Past.
  await signIn(page, jane.email, "/account/appointments");
  await page.getByRole("link", { name: /^Past/ }).click();
  await expect(page.getByRole("link", { name: "Past (1)" })).toBeVisible();
  const released = onScreen(page.locator("details.past-item", { hasText: "Studio Dayglow + Studio Paris" }));
  await expect(released).toContainText("Released for rescheduling");
  await byLabel(page, "Status").selectOption({ label: "Completed" });
  await page.getByRole("button", { name: "Show", exact: true }).click();
  await expect(byText(page, "No past appointment matches. Change the dates, the studio or the status.")).toBeVisible();
  await byLabel(page, "Status").selectOption({ label: "Rescheduled" });
  await byLabel(page, "Studio").selectOption({ label: "Studio Dayglow" });
  await page.getByRole("button", { name: "Show", exact: true }).click();
  await expect(byText(page, "1 appointment of 1 shown.")).toBeVisible();
  await expect(onScreen(page.locator("details.past-item"))).toHaveCount(1);
  expect(await accessibilityProblems(page), "past appointments, filtered").toEqual([]);

  // What she paid has a receipt, on the screen and as a PDF file, and the year's payments are added up.
  await page.getByRole("link", { name: "Receipts & Payments", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Receipts & Payments", level: 1 })).toBeVisible();
  const year = todayInStudio().slice(0, 4);
  const summary = onScreen(page.locator(".admin-card", { hasText: `Your payments in ${year}` }));
  await expect(summary).toContainText("$115");
  await shot(page, "10a-account-receipts");
  expect(await accessibilityProblems(page), "Receipts & Payments, with a payment").toEqual([]);
  await page.getByRole("link", { name: "View", exact: true }).click();
  const receipt = onScreen(page.locator("article.receipt"));
  await expect(receipt).toContainText("Studio Dayglow + Studio Paris");
  await expect(receipt).not.toContainText("Discount for booking several studios");
  await expect(receipt).toContainText("$115");
  await expect(receipt).toContainText("Card, online");
  await expect(receipt).toContainText("Released for rescheduling");
  await shot(page, "10b-account-receipt");
  expect(await accessibilityProblems(page), "a receipt").toEqual([]);
  const ref = /VS-[0-9A-Z]{6}/.exec(page.url())![0];
  for (const path of [`/account/receipts/${ref}/pdf`, `/account/receipts/year/${year}/pdf`]) {
    const file = await page.request.get(path);
    expect(file.status(), path).toBe(200);
    expect(file.headers()["content-type"], path).toBe("application/pdf");
    expect((await file.body()).subarray(0, 5).toString("latin1"), path).toBe("%PDF-");
  }
  await page.goto(newBooking);

  // Three weeks ahead would normally be refundable. A moved booking is not.
  await page.getByRole("button", { name: "Cancel booking" }).click();
  await expect(byText(page, "No refund is due, because this booking was made with a reschedule code.")).toBeVisible();
  await page.getByRole("button", { name: "Keep my booking" }).click();
  // Moving it again online is not offered: she has used her free move, and a further one is the studio's to make, for
  // $20 (the owners' decision of 2026-11-20, built 2026-11-27). Until then a second code was offered, $20 less. Nor is
  // a request through the website (the owners' Website Fixes of 2026-11-30, item 18): she reads why, the owners'
  // sentence, and how to call, text or write to them.
  await expect(page.getByRole("button", { name: "Reschedule" })).toHaveCount(0);
  const contact = onScreen(page.locator(".contact-for-changes"));
  await expect(contact).toContainText("This booking was already moved, so it cannot be moved again online. The studio can move it for you: each further move costs $20.");
  await expect(contact).toContainText("Need to make changes to your appointment? Please contact us by phone, text, or Instagram DM, and we'll be happy to assist you.");
  await expect(contact.getByRole("link", { name: "Call (407) 663-6109" })).toHaveAttribute("href", "tel:+14076636109");
  await expect(contact.getByRole("link", { name: "Text us" })).toHaveAttribute("href", "sms:+14076636109");
  await expect(contact.getByRole("link", { name: "Instagram DM" })).toHaveAttribute("href", "https://ig.me/m/thevisuals.photostudio");
  await expect(page.getByRole("button", { name: /Ask the studio/ })).toHaveCount(0);

  // The code is spent.
  await page.goto("/book");
  await pickStudio(page, "Studio Paris");
  await next(page);
  await byLabel(page, "Date").fill(LATER);
  await page.getByRole("button", { name: "1 hr", exact: true }).click();
  await page.getByRole("button", { name: "9:00 AM", exact: true }).click();
  await next(page);
  await fillDetails(page, jane);
  await byLabel(page, "Have a code?").fill(rescheduleCode);
  await page.getByRole("button", { name: "Apply" }).click();
  // Answered in a few milliseconds, but once, on the tester's busy machine, in 21 seconds (2026-11-16): the development
  // server can stall for a moment, and every test after this one in the file waits on it.
  await expect(byText(page, "That code has already been used.")).toBeVisible({ timeout: 60_000 });
  // And its balance says so.
  await page.getByRole("button", { name: "Check Code Balance" }).click();
  await page.getByLabel(/^Your code/).fill(rescheduleCode);
  await page.getByRole("button", { name: "Check balance" }).click();
  await expect(onScreen(page.locator(".code-balance-result"))).toContainText("Already used");
  await expect(onScreen(page.locator(".code-balance-result"))).toContainText("$0 remaining");
});

test("a code only works for the person it was sent to", async ({ page }) => {
  await page.goto("/book");
  await pickStudio(page, "Studio Paris");
  await next(page);
  await byLabel(page, "Date").fill(LATER);
  await page.getByRole("button", { name: "1 hr", exact: true }).click();
  await page.getByRole("button", { name: "9:00 AM", exact: true }).click();
  await next(page);
  await fillDetails(page, bob);
  await byLabel(page, "Have a code?").fill(rescheduleCode);
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(byText(page, /belongs to a different email address/)).toBeVisible();
});

test("cancelling a week or more ahead suggests the refund, which an owner reviews and sends", async ({ page }) => {
  await bookStudioFirstToPayment(page, { studios: ["Studio Paris"], date: FAR, duration: "1 hr", time: "10:00 AM", customer: bob });
  const ref = await confirmAndGetRef(page, "Confirm & pay $68");

  await page.getByRole("button", { name: "Cancel booking" }).click();
  await expect(
    byText(page, "A refund of $64.60 to your card is due: the studio sends it, and lets you know when it is on its way. The 5% processing fee ($3.40) is not refundable."),
  ).toBeVisible();
  await shot(page, "12-cancel-confirm");
  await page.getByRole("button", { name: "Yes, cancel it" }).click();
  await expect(byText(page, "Your booking is cancelled. A refund of $64.60 to your card is due: the studio sends it, and lets you know when it is on its way. The 5% processing fee ($3.40) is not refundable.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Booking Cancelled" })).toBeVisible();

  // Nothing is refunded by the site (question 178): the client is told what is due, and that the studio sends it.
  const cancelled = await latestEmail(page, "booking_cancelled", bob.email);
  expect(cancelled.body).toContain(ref);
  expect(cancelled.body).toContain("A refund of $64.60 is due to your card ($3.40 processing fee kept). The studio sends each refund itself");
  // The owners are told it waits for them, and find it on the Overview, under Refunds, Action required.
  const outbox = await page.context().newPage();
  await outbox.goto("/dev/outbox");
  await expect(outbox.locator(".admin-card", { hasText: `To ${OWNER} · owner_refund_review` }).filter({ hasText: ref })).toHaveCount(1);
  await outbox.close();
  await signIn(page, REFUNDS_OWNER, "/admin");
  const suggestion = onScreen(page.locator("#refunds-action-required .refund-suggestion", { hasText: ref }));
  await expect(suggestion).toContainText("The client cancelled");
  await expect(suggestion.getByLabel("Refund to the card ($)")).toHaveValue("64.60");
  expect(await accessibilityProblems(page), "the overview with a refund to review").toEqual([]);
  // The owner may change the amount before sending it.
  await suggestion.getByLabel("Refund to the card ($)").fill("60");
  await suggestion.getByRole("button", { name: `Refund ${ref}`, exact: true }).click();
  await expect(byText(page, /\$60 refunded/)).toBeVisible();
  await expect(page.locator("#refunds-action-required .refund-suggestion", { hasText: ref })).toHaveCount(0);
  expect((await latestEmail(page, "refund_sent", bob.email)).body).toContain("A refund of $60 is on its way to your card.");
});

test("a pet fee is not refunded to the card: it comes back as studio credit", async ({ page }) => {
  // Bob books Studio Dayglow with his dog, more than two weeks ahead: $78 for the hour and $40 for the pet.
  await bookStudioFirstToPayment(page, {
    studios: ["Studio Dayglow"],
    date: FAR,
    duration: "1 hr",
    time: "3:00 PM",
    customer: bob,
    addons: ["Pet fee"],
  });
  await confirmAndGetRef(page, "Confirm & pay $118");

  // Cancelled in time: the studio's $78 goes back to the card less the fee, and the $40 comes back as credit.
  await page.getByRole("button", { name: "Cancel booking" }).click();
  await expect(
    byText(
      page,
      "A refund of $74.10 to your card is due: the studio sends it, and lets you know when it is on its way. The 5% processing fee ($3.90) is not refundable. The pet fee ($40) is not refunded to your card: it is returned as studio credit, and we email you the code.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Yes, cancel it" }).click();
  await expect(
    byText(
      page,
      "Your booking is cancelled. A refund of $74.10 to your card is due: the studio sends it, and lets you know when it is on its way. The 5% processing fee ($3.90) is not refundable. The pet fee ($40) is not refunded to your card: it is returned as studio credit, and we email you the code.",
    ),
  ).toBeVisible();
  const mail = await latestEmail(page, "booking_cancelled", bob.email);
  expect(mail.body).toContain("The pet fee of $40 is not refunded to a card. It is returned to you as studio credit:");
  const petCode = /Code: ([A-Z]{1,3}-SC-\d{4}(?:-\d+)?)/.exec(mail.body)?.[1];
  expect(petCode).toBeTruthy();

  // The credit pays for part of his next booking: Studio Paris for an hour is $68, so $28 is left to pay.
  await bookStudioFirstToPayment(page, { studios: ["Studio Paris"], date: FAR, duration: "1 hr", time: "3:00 PM", customer: bob, code: petCode });
  await expect(byText(page, `Studio credit, code ${petCode}`)).toBeVisible();
  await expect(totalRow(page)).toContainText("$28");

  // Jane books the near date with her dog. The owner will find that the dog did not come (see the calendar test).
  await bookStudioFirstToPayment(page, {
    studios: ["Studio Dayglow"],
    date: NEAR,
    duration: "1 hr",
    time: "12:15 PM",
    customer: jane,
    addons: ["Pet fee"],
  });
  await confirmAndGetRef(page, "Confirm & pay $118");
});

test("the owner adds a staff member, a Studio Attendant at first", async ({ page }) => {
  await signIn(page, OWNER, "/admin");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(byText(page, /Card payments are in test mode/)).toBeVisible();
  await shot(page, "13-admin-overview");

  await (await menuLink(page, "Staff")).click();
  await expect(page.getByRole("heading", { name: "Staff", exact: true })).toBeVisible();
  await byLabel(page, "Email").fill(STAFF);
  await byLabel(page, "Name").fill("Sam");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(byText(page, "Added as Studio Attendant. They can sign in at /account with their email address.")).toBeVisible();

  // The owners' levels of 2026-12-01: Studio Attendant or Photographer, and no days to assign.
  const sam = onScreen(page.locator(".admin-card", { hasText: STAFF }));
  await expect(sam).toContainText("Studio Attendant");
  await expect(byLabel(sam, "Assign a day")).toHaveCount(0);
  await shot(page, "14-admin-staff");

  // The owner's bookings list shows money; staff will not see any of it.
  await (await menuLink(page, "Bookings")).click();
  await expect(page.getByRole("row", { name: /Bob Brown/ }).first()).toContainText("$88");
  await shot(page, "15-admin-bookings");
});

test("a Studio Attendant sees the day sheet of any day, changes a label, and none of the owners' pages", async ({ page }) => {
  await signIn(page, STAFF);
  await expect(page.getByRole("link", { name: "Day sheet" })).toBeVisible();
  await page.goto(`/staff?date=${NEAR}`);
  await expect(page.getByRole("heading", { name: "Day Sheet" })).toBeVisible();

  // Bob's Blanche booking.
  const row = page.getByRole("row", { name: /Bob Brown/ });
  await expect(row).toContainText("10:00 AM - 11:00 AM");
  await expect(row).toContainText("Studio Blanche");
  await shot(page, "16-staff-day-sheet");

  // No prices until the owners switch them on. Phone numbers and emails are always shown to staff.
  const table = await onScreen(page.locator("table.data-table")).innerText();
  expect(table).not.toContain("$");
  expect(table).toContain(bob.phone);

  // Staff can change the status label, from the day sheet. Bob has asked to move his booking.
  await row.getByRole("combobox", { name: "Status label for Bob Brown" }).selectOption({ label: "Reschedule Pending" });
  await row.getByRole("button", { name: "Set" }).click();
  await expect(byText(page, "Marked Reschedule Pending.")).toBeVisible();
  await expect(onScreen(page.locator(".status-reschedule_pending"))).toHaveText("Reschedule Pending");

  // The appointment page: details, the label, and the history of its changes. Still no price.
  await page.getByRole("link", { name: "Bob Brown" }).click();
  await expect(page.getByRole("heading", { name: "Bob Brown" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Booked/ })).toContainText("The customer");
  await expect(page.getByRole("row", { name: /Confirmed → Reschedule Pending/ })).toContainText(STAFF);
  const appointment = await onScreen(page.locator(".admin-main")).innerText();
  expect(appointment).not.toContain("$");
  expect(appointment).toContain(bob.email);
  // An attendant's menu: the pages they can open, no Photography and no Content Creation (the owners' levels of 2026-12-01).
  await expect(onScreen(page.locator(".admin-nav"))).toHaveText("TodayCalendarDay sheetBookings & clientsWaitlistLoyaltyCustomersScheduleAvailability & Blocked TimeStaff ScheduleEquipment calendar");
  await shot(page, "16b-staff-appointment");
  await page.getByRole("button", { name: "Confirmed", exact: true }).click();
  await expect(byText(page, "Marked Confirmed.")).toBeVisible();
  await expect(page.getByRole("row", { name: /Reschedule Pending → Confirmed/ })).toContainText(STAFF);

  // Any day opens; the owners' pages do not.
  await page.goto(`/staff?date=${FAR}`);
  await expect(page.locator(".flash-error")).toHaveCount(0);
  const bobsPage = `/admin/customers/${encodeURIComponent(bob.email)}`;
  for (const path of ["/admin/bookings", "/admin/prices", "/admin/staff", "/admin/photography", "/admin/content", "/admin/equipment"]) {
    await openNotFound(page, path);
    await expect(byText(page, "Studio Admin")).toHaveCount(0);
  }
  // The admin's own address leads an attendant to the calendar, not to "not found" (the owners' decision of 2026-11-27).
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/calendar$/);
  await expect(page.getByRole("heading", { name: "Calendar", level: 1 })).toBeVisible();
  await page.goto("/admin/calendar?view=agenda");
  await expect(onScreen(page.locator(".cal-agenda-view")).getByRole("link", { name: /Bob Brown/ })).toBeVisible();
  // A customer's payments are not for staff to see, as a page or as a file.
  expect((await page.request.get(`${bobsPage}/receipts/year/${todayInStudio().slice(0, 4)}/pdf`)).status()).toBe(404);
});

test("a customer cannot open the staff or owner areas", async ({ page }) => {
  // The menu says "Log In" to a visitor, and "My Account" once they are signed in (the owner's brief of 2026-11-22).
  await page.goto("/");
  const menu = page.locator(".site-nav");
  await expect(menu.getByRole("link", { name: "Log In", exact: true })).toBeVisible();
  await signIn(page, bob.email);
  await expect(menu.getByRole("link", { name: "My Account", exact: true })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Log In", exact: true })).toHaveCount(0);
  for (const path of ["/admin", "/admin/codes", "/staff"]) await openNotFound(page, path);
  // Signed in, he need not type his own details again: the booking screen fills them in (the owners' decision of
  // 2026-11-27; the preview test of 2026-11-21, point 9). Nothing is booked here.
  await page.goto("/book");
  await pickStudio(page, "Studio Paris");
  await next(page);
  await byLabel(page, "Date").fill(dateAhead(94));
  await pickLength(page, "1 hr");
  await page.getByRole("button", { name: "10:00 AM", exact: true }).click();
  await next(page);
  await expect(byLabel(page, "Full name *")).toHaveValue(bob.name);
  await expect(byLabel(page, "Email address *")).toHaveValue(bob.email);
  await expect(byLabel(page, "Phone number *")).toHaveValue(bob.phone);
  // Signed out, the same pages ask to sign in instead of showing anything.
  await page.goto("/account");
  await expect(onScreen(page.locator(".account-who"))).toContainText(bob.email);
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await expect(page.locator(".site-nav").getByRole("link", { name: "Log In", exact: true })).toBeVisible();
  // Signing out loads a new document: nothing of the pages just visited stays behind, not even hidden.
  await expect(page.getByRole("link", { name: "Book Now" }).first()).toBeVisible();
  await expect(page.getByText(bob.email)).toHaveCount(0);
  await page.goto("/admin/bookings");
  await page.waitForURL(/\/account\/sign-in\?next=%2Fadmin%2Fbookings/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("the owners switch on what staff can do, and it applies at once", async ({ page, browser }) => {
  await signIn(page, THIRD_OWNER, "/admin/staff");
  // What staff did is in the booking's history, with their address.
  await (await menuLink(page, "Bookings")).click();
  await page.getByRole("link", { name: "Bob Brown" }).first().click();
  await expect(page.getByRole("row", { name: /Confirmed → Reschedule Pending/ })).toContainText(STAFF);
  await expect(onScreen(page.locator(".admin-main"))).toContainText("$88");
  await expect(onScreen(page.locator(".admin-main"))).toContainText(bob.email);

  // One switch: prices on. It is off by default. Attendants and photographers have a set each (question 153).
  await (await menuLink(page, "Staff")).click();
  const prices = attendants(page).getByRole("checkbox", { name: "See booking prices, payments and receipts" });
  await expect(prices).not.toBeChecked();
  await prices.check();
  await attendants(page).getByRole("button", { name: "Save" }).click();
  await expect(byText(page, "Saved for every Studio Attendant.")).toBeVisible();
  await shot(page, "17b-admin-staff-abilities");

  // Staff see it the next time they look. Nothing was redeployed.
  const staffContext = await browser.newContext();
  const staff = await staffContext.newPage();
  await signIn(staff, STAFF, `/staff?date=${NEAR}`);
  await expect(staff.getByRole("row", { name: /Bob Brown/ })).toBeVisible();
  await staff.getByRole("link", { name: "Bob Brown" }).click();
  await expect(staff.getByRole("heading", { name: "Bob Brown" })).toBeVisible();
  await expect(onScreen(staff.locator(".admin-main"))).toContainText("$88");
  await expect(onScreen(staff.locator(".admin-main"))).toContainText(bob.email);

  // Their calendar shows every day, and lets them book for a client.
  await staff.goto(`/admin/calendar?view=day&date=${FAR}`);
  await expect(staff.getByRole("heading", { name: "Calendar", level: 1 })).toBeVisible();
  await expect(staff.getByRole("link", { name: "New booking", exact: true })).toBeVisible();
  await staffContext.close();

  // The owners switch prices off again: the manager's test below expects them off. The page is opened afresh, not
  // reloaded: the first save's notice is in its address, and a reload would show it before the second save was made,
  // so the test could end with that save still on its way (prices left on for the attendant's test, `browser` on
  // 2026-12-09). Then read back from the page as it is saved.
  await page.goto("/admin/staff");
  await expect(prices).toBeChecked();
  await prices.uncheck();
  await attendants(page).getByRole("button", { name: "Save" }).click();
  await expect(byText(page, "Saved for every Studio Attendant.")).toBeVisible();
  await page.goto("/admin/staff");
  await expect(prices).not.toBeChecked();
});

test("the calendar shows a day, a week and a month, one studio or all", async ({ page }) => {
  await signIn(page, THIRD_OWNER, `/admin/calendar?view=day&date=${NEAR}`);
  await expect(page.getByRole("heading", { name: "Calendar", exact: true })).toBeVisible();

  // The day: a column for each studio, Paris in the middle, and Bob's hour in Studio Blanche with what the owner asked
  // each appointment to show (their admin brief of 2026-11-22): the client, the studio and length, the time and status.
  const bobs = page.getByRole("link", { name: /Bob Brown/ });
  await expect(bobs).toContainText("Blanche · 1 hour");
  await expect(bobs).toContainText("10:00 am - 11:00 am");
  // Its status a tick in a box in its corner, not the word (the owner, 2026-11-29: "just put a checkbox on the right").
  await expect(bobs.getByRole("img", { name: "Confirmed" })).toHaveText("✓");
  await expect(onScreen(page.locator(".cal-head"))).toHaveText(/Studio Blanche.*Studio Paris.*Studio Dayglow/);
  // And how many appointments the day holds.
  await expect(onScreen(page.locator(".cal-count"))).toHaveText(/^\d+ appointments? this day$/);
  await shot(page, "17c-calendar-day");

  // Zoom, as in Acuity, from a dropdown of seven sizes around Normal (the owner, 2026-11-23): the grid is drawn larger,
  // the lengths stay, and the other views keep it.
  const zoom = () => page.getByRole("combobox", { name: "Zoom" });
  await expect(zoom()).toHaveValue("1");
  expect(await zoom().locator("option").allInnerTexts()).toEqual(["0.25×", "0.5×", "0.75×", "Normal", "1.25×", "1.5×", "2×"]);
  const before = (await bobs.boundingBox())!.height;
  await zoom().selectOption({ label: "1.5×" });
  await expect(page).toHaveURL(/zoom=1\.5/);
  await expect.poll(() => heightOf(page.getByRole("link", { name: /Bob Brown/ }))).toBeGreaterThan(before * 1.4);
  await expect(page.getByRole("link", { name: /Bob Brown/ })).toContainText("10:00 am - 11:00 am");
  await page.getByRole("navigation", { name: "Calendar view" }).getByRole("link", { name: "Week" }).click();
  await expect(page).toHaveURL(/view=week.*zoom=1\.5/);
  await expect(zoom()).toHaveValue("1.5");
  // Back to Normal from the same dropdown.
  await zoom().selectOption({ label: "Normal" });
  await expect(zoom()).toHaveValue("1");
  await expect(page).toHaveURL(/view=week.*zoom=1(&|$)/);
  await page.goto(`/admin/calendar?view=day&date=${NEAR}`);

  // One studio at a time, or all of them.
  const filter = page.getByRole("navigation", { name: "Studio" });
  await filter.getByRole("link", { name: "Studio Paris" }).click();
  await expect(page).toHaveURL(/studio=paris/);
  await expect(page.getByRole("link", { name: /Bob Brown/ })).toHaveCount(0);
  await filter.getByRole("link", { name: "Studio Blanche" }).click();
  await expect(page.getByRole("link", { name: /Bob Brown/ })).toBeVisible();
  await filter.getByRole("link", { name: "All studios" }).click();
  await expect(page).not.toHaveURL(/studio=/);

  // The week and the month show the same appointment.
  const views = page.getByRole("navigation", { name: "Calendar view" });
  await views.getByRole("link", { name: "Week" }).click();
  await expect(page).toHaveURL(/view=week/);
  await expect(page.getByRole("link", { name: /Bob Brown/ })).toBeVisible();
  await shot(page, "17d-calendar-week");
  await views.getByRole("link", { name: "Month" }).click();
  await expect(page).toHaveURL(/view=month/);
  await expect(page.getByRole("link", { name: /Bob Brown/ }).first()).toBeVisible();
  await shot(page, "17e-calendar-month");

  // Forward a month, and back to today.
  const [year, month] = NEAR.split("-").map(Number);
  const nextMonth = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
  await page.getByRole("link", { name: "Next month" }).click();
  await expect(page).toHaveURL(new RegExp(`date=${nextMonth}`));
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`date=${todayInStudio()}`));
});

// The calendar test was split in three (the test audit of 2026-11-30, item 4): each part starts on its own page, and
// the next part reads what the one before did (Bob's hour moved to the afternoon).
test("an appointment opens over the calendar: Book Another, a move inside the pop-up, and the owner's Edit", async ({ page }) => {
  await signIn(page, THIRD_OWNER, `/admin/calendar?view=day&date=${NEAR}`);
  // Open Bob's appointment from the calendar and move it to the afternoon. The studio needs the change,
  // so it does not count as Bob's own reschedule.
  await page.goto(`/admin/calendar?view=day&date=${NEAR}`);
  await page.getByRole("link", { name: /Bob Brown/ }).click();
  // It opens over the calendar, which stays behind it, with everything about it (the owner's admin brief, items 5, 7, 8).
  const popup = page.getByRole("dialog", { name: /Bob Brown/ });
  await expect(popup).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/calendar\?.*open=VS-/);
  await expect(page.getByRole("navigation", { name: "Calendar view" })).toBeVisible();
  for (const words of ["First name", "Brown", bob.email, bob.phone, "Studio Blanche", "Studio rental", "1 hour", "Booked", "by the client", "Payment date", "Card, online", "Forms & Agreements", "Accepted online on", "View Signed Agreements", "The client’s notes", "Internal notes"]) {
    await expect(popup).toContainText(words);
  }
  await shot(page, "17c2-calendar-popup");
  expect(await accessibilityProblems(page), "an appointment's pop-up over the calendar").toEqual([]);
  // The emails about it, collapsed until asked for (the owners, 2026-12-03: "Show All Emails Sent").
  const sentEmails = popup.locator("details.appt-emails");
  await expect(sentEmails.locator("li").first()).toBeHidden();
  await sentEmails.locator("summary", { hasText: /^Show All Emails Sent \(\d+\)$/ }).click();
  await expect(sentEmails.locator("li", { hasText: "Booking confirmed" })).toContainText(`To ${bob.email}`);
  // Escape closes it, back to the calendar as it was.
  await page.keyboard.press("Escape");
  await expect(popup).toHaveCount(0);
  await expect(page).not.toHaveURL(/open=/);
  // Book Another Appointment: a new booking for the same client, with their details filled in.
  await page.getByRole("link", { name: /Bob Brown/ }).click();
  // Settled first: a press while the development server compiles is lost (the calendar test, twice on 2026-12-02).
  await requestsSettled(page);
  await popup.getByRole("link", { name: "Book Another Appointment" }).click();
  await expect(byText(page, "Another appointment for Bob Brown: their details are filled in below.")).toBeVisible();
  await page.getByRole("checkbox", { name: "Studio Paris" }).check();
  await byLabel(page, "Length").selectOption({ label: "1 hour" });
  await page.getByRole("button", { name: "Show free times" }).click();
  await expect(page.getByLabel("Client’s email")).toHaveValue(bob.email);
  await expect(page.getByLabel("Client’s name")).toHaveValue("Bob Brown");
  await expect(page.getByLabel("Client’s phone")).toHaveValue(bob.phone);
  // Reschedule, inside the pop-up (item 5): the times free on a day, then the move, with the calendar behind it.
  await page.goto(`/admin/calendar?view=day&date=${NEAR}`);
  await page.getByRole("link", { name: /Bob Brown/ }).click();
  await popup.getByRole("link", { name: "Reschedule" }).click();
  await expect(popup.getByRole("heading", { name: "Reschedule", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/open=VS-.*move=|move=.*open=VS-/);
  await byLabel(popup, "New date").fill(NEAR);
  await popup.getByRole("button", { name: "Show free times" }).click();
  await popup.getByLabel(/Free start times on/).selectOption({ label: "2:00 PM - 3:00 PM" });
  expect(await accessibilityProblems(page), "rescheduling in the pop-up").toEqual([]);
  await popup.getByRole("checkbox", { name: /^Don’t count this move/ }).check();
  await popup.getByRole("button", { name: "Move booking" }).click();
  await expect(byText(page, /Moved to .* The client has been emailed\./)).toBeVisible();
  // Back on the calendar's day, the appointment open at its new time; its page keeps the move in its history.
  await expect(page).toHaveURL(new RegExp(`/admin/calendar\\?.*date=${NEAR}.*open=VS-`));
  await expect(popup).toContainText("2:00 PM - 3:00 PM");
  await expect(popup.getByRole("heading", { name: "Reschedule", exact: true })).toHaveCount(0);
  await popup.getByRole("link", { name: "Edit", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Bob Brown", level: 1 })).toBeVisible();
  await expect(onScreen(page.locator(".admin-card h3 .status-badge"))).toHaveText("Rescheduled");
  await expect(page.getByRole("row", { name: /Confirmed → Rescheduled/ })).toContainText("Moved from");
  expect((await latestEmail(page, "booking_moved", bob.email)).body).toContain("Your booking at ");
  await shot(page, "17f-appointment-moved");
  // "Edit" led the owner to the form that changes it (item 5; "Editing price is for owner only", 2026-11-23): an extra
  // guest costs more, the rest is to pay, the client is emailed; taken away again, the booking is as it was.
  await expect(page).toHaveURL(/#change$/);
  const change = page.getByRole("form", { name: "Edit booking" });
  await byLabel(change, "Extra guest ($5 each)").fill("1");
  await requestsSettled(page);
  await change.getByRole("button", { name: "Save changes" }).click();
  await expect(byText(page, /^Booking changed: \$\d+ instead of \$\d+\. Still to pay: \$5\. Record it, or email a payment link, under Payment\. The client has been emailed\.$/)).toBeVisible();
  const changedMail = await latestEmail(page, "booking_changed", bob.email);
  expect(changedMail.body).toContain("Add-ons and extra guests: Extra guest");
  expect(changedMail.body).toContain("Still to pay: $5, at the studio or with a payment link we email you.");
  expect(await accessibilityProblems(page), "the appointment's page, its booking changed").toEqual([]);
  await expect(page.getByRole("row", { name: /Changed from Studio Blanche, 1 hour to Studio Blanche, 1 hour, Extra guest/ })).toBeVisible();
  await byLabel(page.getByRole("form", { name: "Edit booking" }), "Extra guest ($5 each)").fill("0");
  await page.getByRole("form", { name: "Edit booking" }).getByRole("button", { name: "Save changes" }).click();
  await expect(byText(page, /^Booking changed: \$\d+ instead of \$\d+\. The client has been emailed\.$/)).toBeVisible();
});

test("the owner books for a client from the calendar, at any time with an OK, takes cash, returns a pet fee, and books a bundle", async ({ page }) => {
  await signIn(page, THIRD_OWNER, `/admin/calendar?view=day&date=${NEAR}`);
  // A booking made for a client, from the calendar, with their dog: no card, and the price is paid at the studio.
  await page.goto(`/admin/calendar?view=day&date=${NEAR}`);
  await expect(page.getByRole("link", { name: /Bob Brown/ })).toContainText("2:00 pm - 3:00 pm");
  await page.getByRole("link", { name: "New booking", exact: true }).click();
  await page.getByRole("checkbox", { name: "Studio Blanche" }).check();
  await page.getByRole("checkbox", { name: "Studio Dayglow" }).check();
  await byLabel(page, "Length").selectOption({ label: "1 hour" });
  await page.getByRole("button", { name: "Show free times" }).click();
  await expect(byText(page, /add Paris or choose a different combination/)).toBeVisible();
  await expect(page.getByLabel("Free start times")).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Studio Blanche" }).uncheck();
  // An owner may choose any time (the owner's answers of 2026-11-23, question 79): every start of the day, each that
  // passes over something marked, and a pop-up says what before anything is booked.
  await page.getByRole("checkbox", { name: /^Any time/ }).check();
  await page.getByRole("button", { name: "Show free times" }).click();
  await expect(page.getByLabel("Start times").locator("option", { hasText: "7:00 AM - 8:00 AM, passes over 1 thing" })).toHaveCount(1);
  await page.getByLabel("Start times").selectOption({ label: "7:00 AM - 8:00 AM, passes over 1 thing" });
  await page.getByLabel("Client’s name").fill("Dana Diaz");
  await page.getByLabel("Client’s email").fill("dana.e2e@example.com");
  await page.getByLabel("Client’s phone").fill("407-555-0142");
  await page.getByRole("button", { name: "Book for the client" }).click();
  // Only the hours in the way: the owners' words (Website Fixes of 2026-11-30, item 23).
  const passesOver = page.getByRole("dialog", { name: "Outside Regular Studio Hours" });
  await expect(passesOver).toContainText(/Studio Dayglow is open from \d{1,2}:\d{2} [AP]M to \d{1,2}:\d{2} [AP]M on [A-Z][a-z]+days\. The selected time falls outside regular operating hours\./);
  await expect(passesOver).toContainText("Click OK to save anyway. Regular studio hours will remain unchanged.");
  expect(await accessibilityProblems(page), "the owner's pop-up of what a time passes over").toEqual([]);
  await passesOver.getByRole("button", { name: "Cancel" }).click();
  await expect(passesOver).toBeHidden();
  await expect(page.getByRole("heading", { name: "New booking" })).toBeVisible();
  await page.getByLabel("Start times").selectOption({ label: "4:00 PM - 5:00 PM" });
  // The add-ons of the booking screen are offered: those for any booking, and Dayglow's pet fee.
  // Dayglow alone takes 6 extra guests, at $5 each.
  await expect(page.getByRole("spinbutton", { name: "Extra guest" })).toHaveAttribute("max", "6");
  await expect(byText(page, "Up to 6 with this studio.")).toBeVisible();
  await page.getByRole("checkbox", { name: /Pet fee/ }).check();
  await page.getByRole("button", { name: "Book for the client" }).click();
  await expect(page.getByRole("heading", { name: "Dana Diaz" })).toBeVisible();
  await expect(byText(page, /Nothing was charged: the price is paid at the studio\./)).toBeVisible();
  await expect(onScreen(page.locator(".price-row.total"))).toContainText("To pay at the studio");
  expect((await latestEmail(page, "booking_confirmation", "dana.e2e@example.com")).body).toContain("To pay at the studio: $118");

  // Dana pays in cash at the studio, $78 for the hour and $40 for the dog, and the owner marks the booking as paid.
  await expect(byText(page, "Balance due: $118.")).toBeVisible();
  await expect(byLabel(page, "Amount paid ($)")).toHaveValue("118");
  await byLabel(page, "Payment method").selectOption({ label: "Cash" });
  await byLabel(page, "Note (optional)").fill("Paid at the desk");
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(byText(page, /\$118 recorded\. Paid in full\. The client has been emailed a confirmation\./)).toBeVisible();
  await expect(onScreen(page.locator("#payment"))).toContainText("Paid in full.");
  await expect(onScreen(page.locator(".price-row.total"))).toContainText("Paid at the studio");
  expect(await accessibilityProblems(page), "an appointment with a payment recorded and its history").toEqual([]);
  await expect(page.getByRole("row", { name: /\$118 · Cash/ })).toContainText(THIRD_OWNER);
  await expect(page.getByRole("button", { name: "Record payment" })).toHaveCount(0); // nothing is owed any more
  const receipt = await latestEmail(page, "payment_received", "dana.e2e@example.com");
  expect(receipt.body).toContain("We received your payment of $118");
  expect(receipt.body).toContain("Your booking is paid in full.");
  await shot(page, "17g-marked-as-paid");

  // It is on the calendar, in Studio Dayglow's column, like any other booking.
  await page.goto(`/admin/calendar?view=day&date=${NEAR}&studio=dayglow`);
  await expect(page.getByRole("link", { name: /Dana Diaz/ })).toContainText("4:00 pm - 5:00 pm");
  await expect(page.getByRole("link", { name: /Bob Brown/ })).toHaveCount(0);
  // As full as Acuity's (the owner, 2026-11-30): its add-on, and a "$" that says it is paid; the hours before
  // Dayglow opens in grey.
  await expect(page.getByRole("link", { name: /Dana Diaz/ })).toContainText("+ Pet fee");
  await expect(page.getByRole("link", { name: /Dana Diaz/ }).getByRole("img", { name: "Paid" })).toBeVisible();
  expect(await onScreen(page.locator(".cal-day")).locator(".cal-closed").count(), "the closed hours in grey").toBeGreaterThan(0);

  // Jane booked this day with her dog, and the dog is not coming: the owner returns the pet fee as studio credit.
  await page.getByRole("link", { name: /Jane Smith/ }).click();
  await page.getByRole("dialog", { name: /Jane Smith/ }).getByRole("link", { name: "Edit", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Jane Smith", level: 1 })).toBeVisible();
  await expect(byText(page, /Pet fee: \$40\. It isn’t refundable to a card\./)).toBeVisible();
  const appointmentPath = new URL(page.url()).pathname;
  await expect(page.getByRole("button", { name: /The pet did not come/ })).toHaveCount(0);
  await page.getByRole("link", { name: "Go to Codes" }).click();
  await expect(byLabel(page, "Booking reference")).toHaveValue(appointmentPath.split("/").at(-1)!);
  await page.getByRole("button", { name: "Issue studio credit" }).click();
  await expect(page).toHaveURL((url) => url.pathname === appointmentPath);
  await expect(byText(page, /The pet fee of \$40 is now studio credit\. The client has been emailed the code [A-Z]{1,3}-SC-\d{4}/)).toBeVisible();
  await expect(byText(page, /was returned as studio credit, code/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Go to Codes" })).toHaveCount(0);
  expect((await latestEmail(page, "pet_credit", jane.email)).body).toContain("the pet fee of $40 is returned to you as studio credit");

  // A bundle is one appointment, in the bundle's own colour, across both its studios (the owner's admin brief, item 2).
  await page.goto(`/admin/calendar/new?date=${NEAR}`);
  await page.getByRole("checkbox", { name: "Studio Dayglow" }).check();
  await page.getByRole("checkbox", { name: "Studio Paris" }).check();
  await byLabel(page, "Length").selectOption({ label: "1 hour" });
  await page.getByRole("button", { name: "Show free times" }).click();
  // The last free time of the day, out of the way of the times the tests after this one book.
  const times = page.getByLabel("Free start times");
  await expect(times.locator("option[value]:not([value=''])").first()).toBeAttached();
  const last = await times.evaluate((select: HTMLSelectElement) => [...select.options].filter((option) => option.value !== "").at(-1)!.value);
  await times.selectOption(last);
  await page.getByLabel("Client’s name").fill("Bea Bundle");
  await page.getByLabel("Client’s email").fill("bea.e2e@example.com");
  await page.getByLabel("Client’s phone").fill("407-555-0143");
  await page.getByRole("button", { name: "Book for the client" }).click();
  await expect(page.getByRole("heading", { name: "Bea Bundle" })).toBeVisible();
  await expect(onScreen(page.locator(".appt-look"))).toContainText("(Paris + Dayglow)");
  await page.goto(`/admin/calendar?view=day&date=${NEAR}`);
  const bundle = page.getByRole("link", { name: /Bea Bundle/ });
  await expect(bundle).toHaveCount(1);
  await expect(bundle).toContainText("Paris + Dayglow · 1 hour");
  // It covers the Paris and Dayglow columns, side by side.
  const [parisHead, dayglowHead] = [onScreen(page.locator(".cal-head").getByText("Studio Paris")), onScreen(page.locator(".cal-head").getByText("Studio Dayglow"))];
  const box = (await bundle.boundingBox())!;
  expect(box.x).toBeLessThan((await parisHead.boundingBox())!.x + 5);
  expect(box.x + box.width).toBeGreaterThan((await dayglowHead.boundingBox())!.x);
  await expect(onScreen(page.locator(".cal-key"))).toContainText("Paris + Dayglow");
  await page.getByRole("navigation", { name: "Calendar view" }).getByRole("link", { name: "Week" }).click();
  // The Day view holds the one link too: the scan waits for the week itself, not to read a page that is changing
  // (`webkit` on 2026-11-25: "document-title", as the week came).
  await expect(page).toHaveURL(/view=week/);
  await expect(onScreen(page.locator(".cal-week"))).toBeVisible();
  await expect(page.getByRole("link", { name: /Bea Bundle/ })).toHaveCount(1);
  expect(await accessibilityProblems(page), "the calendar's week, with a bundle").toEqual([]);

  // Before the studio opens, with the owner's OK in the pop-up (question 79): booked, and its history says what it passed over.
  await page.goto(`/admin/calendar/new?date=${NEAR}`);
  await page.getByRole("checkbox", { name: "Studio Paris" }).check();
  await byLabel(page, "Length").selectOption({ label: "1 hour" });
  await page.getByRole("checkbox", { name: /^Any time/ }).check();
  await page.getByRole("button", { name: "Show free times" }).click();
  await page.getByLabel("Start times").selectOption({ label: "6:00 AM - 7:00 AM, passes over 1 thing" });
  await page.getByLabel("Client’s name").fill("Ed Early");
  await page.getByLabel("Client’s email").fill("ed.e2e@example.com");
  await page.getByLabel("Client’s phone").fill("407-555-0145");
  await page.getByRole("button", { name: "Book for the client" }).click();
  const early = page.getByRole("dialog", { name: "Outside Regular Studio Hours" });
  await expect(early).toContainText("Studio Paris is open from");
  await early.getByRole("button", { name: "OK" }).click();
  await expect(page.getByRole("heading", { name: "Ed Early" })).toBeVisible();
  await expect(page.getByRole("row", { name: /over: Studio Paris is open/ })).toBeVisible();
});

test("the owner sets a weekend price and the booking screen charges it on Saturday only; and a sales tax, shown as a line of its own", async ({ page, browser }) => {
  await signIn(page, OWNER, "/admin/prices");
  await expect(byLabel(page, "Studio Blanche 1 hour weekend price")).toHaveValue("95");
  await expect(byLabel(page, "Studio Blanche 1.5 hours weekend price")).toHaveValue("142.50");
  await byLabel(page, "Studio Blanche 1 hour weekend price").fill("120");
  await page.getByRole("button", { name: "Save Studio Blanche prices" }).click();
  await expect(byText(page, "Prices saved.")).toBeVisible();
  await expect(byLabel(page, "Studio Blanche 1 hour weekend price")).toHaveValue("120");
  await shot(page, "17-admin-prices");
  // A price above the most a price can be ($100,000): the browser stops the form before it is sent, so nothing is
  // saved and nothing typed is lost. (The server refuses such a form whole too, naming the price.)
  await byLabel(page, "Studio Blanche 1 hour weekday price").fill("89");
  const tooMuch = byLabel(page, "Studio Blanche 1.5 hours weekday price");
  await tooMuch.fill("150000");
  await page.getByRole("button", { name: "Save Studio Blanche prices" }).click();
  expect(await tooMuch.evaluate((input: HTMLInputElement) => input.validity.valid)).toBe(false);
  await expect(byLabel(page, "Studio Blanche 1 hour weekday price")).toHaveValue("89");

  await page.goto("/book");
  await pickStudio(page, "Studio Blanche");
  await next(page);
  await page.getByRole("button", { name: "1 hr", exact: true }).click();
  await byLabel(page, "Date").fill(SATURDAY);
  await expect(totalRow(page)).toContainText("$120");
  await byLabel(page, "Date").fill(FAR);
  await expect(totalRow(page)).toContainText("$88");

  await page.goto("/rates");
  await expect(page.locator(".rates-grid:not(.session-prices, .bundle-prices) > .rate-card", { hasText: "Studio Blanche" }).getByRole("row", { name: /1 hour/ })).toContainText("$120");

  // Sales tax (the owner's decision of 2026-11-20): none until the owners type a rate; then a line of its own, on top
  // of the prices, on the booking screen, at checkout and on the booking.
  await page.goto("/admin/prices");
  const taxForm = page.locator("form", { has: page.getByLabel("Sales tax (%)") });
  await expect(byLabel(page, "Sales tax (%)")).toHaveValue("0");
  await byLabel(page, "Sales tax (%)").fill("6.5");
  await taxForm.getByRole("button", { name: "Save", exact: true }).click();
  await expect(byText(page, "Sales tax saved: 6.5%, for bookings made from now on.")).toBeVisible();
  await expect(byLabel(page, "Sales tax (%)")).toHaveValue("6.5");
  await shot(page, "17b-admin-sales-tax");

  const client = await (await browser.newContext()).newPage();
  await client.goto("/book");
  await pickStudio(client, "Studio Paris");
  await next(client);
  await client.getByRole("button", { name: "1 hr", exact: true }).click();
  await byLabel(client, "Date").fill(TAX_DAY);
  // Paris for an hour is $68: 6.5% of it is $4.42.
  await expect(onScreen(client.locator(".price-row.price-tax"))).toHaveText("Sales tax (6.5%)$4.42");
  await expect(totalRow(client)).toContainText("$72.42");
  await bookStudioFirstToPayment(client, { studios: ["Studio Paris"], date: TAX_DAY, duration: "1 hr", time: "2:00 PM", customer: tess });
  await expect(onScreen(client.locator(".price-row.price-tax"))).toHaveText("Sales tax (6.5%)$4.42");
  await shot(client, "17c-checkout-sales-tax");
  // Soft: a failure here is reported, but the test goes on to take the tax off again. Stopped here (a WebKit colour
  // contrast reading, the tester's pass B of 2026-12-11), it left 6.5% on for the 37 tests after it.
  expect.soft(await accessibilityProblems(client), "checkout with a sales tax line").toEqual([]);
  await confirmAndGetRef(client, "Confirm & pay $72.42");
  await expect(onScreen(client.locator(".price-row.price-tax"))).toHaveText("Sales tax (6.5%)$4.42");
  await expect(totalRow(client)).toContainText("$72.42");

  // Back to none, for the tests that follow. The booking keeps the tax it was made with.
  await byLabel(page, "Sales tax (%)").fill("0");
  await taxForm.getByRole("button", { name: "Save", exact: true }).click();
  await expect(byText(page, "No sales tax is added now.")).toBeVisible();
  await client.reload();
  await expect(onScreen(client.locator(".price-row.price-tax"))).toHaveText("Sales tax (6.5%)$4.42");
  await client.goto("/book");
  await pickStudio(client, "Studio Paris");
  await next(client);
  await client.getByRole("button", { name: "1 hr", exact: true }).click();
  await expect(totalRow(client)).toContainText("$68");
  await expect(client.locator(".price-row.price-tax")).toHaveCount(0);
  await client.context().close();
});

test("the owners put a studio on sale: its usual price is crossed out on the Rates page and the booking screen, the sale's price is charged, and it ends when they end it", async ({ page, browser }) => {
  // The owner, 2026-11-27: "it is Black Friday weekend and the owner wants to decrease the price for one or whole
  // studios. So I want them to be able to do that without extra deployment, and I want the price be crossed out, like
  // not 78 but 65 hours only today and tomorrow" (question 87 in ProjectLibrary.md). Dayglow's hour is $78.
  const tomorrow = longDateLabel(addDays(todayInStudio(), 1));
  await signIn(page, SALE_OWNER, "/admin/prices");
  await expect(page.locator("#sales")).toContainText("No sales yet.");
  const form = page.locator("#sale-form");
  await byLabel(page, "Name (shown to clients)").fill("Black Friday");
  await byLabel(page, "Percent off").fill("17");
  await form.getByRole("checkbox", { name: "Studio Dayglow" }).check();
  // From today, as the form starts, until tomorrow.
  await byLabel(page, "Booked until (last day)").fill(addDays(todayInStudio(), 1));
  await form.getByRole("button", { name: "Add sale" }).click();
  await expect(byText(page, "Sale added. It begins and ends by itself, on its days.")).toBeVisible();
  const saleRow = page.locator("#sales").getByRole("row", { name: /Black Friday/ });
  // A discount code is not used on top of a sale unless the owners tick it (the owner, 2026-11-28: "Either or, not combine").
  await expect(form.getByRole("checkbox", { name: "Allow discount codes on top of this sale" })).not.toBeChecked();
  await expect(saleRow).toContainText(`17% off Studio Dayglow when you book by ${tomorrow}. A discount code cannot be combined with it.`);
  await expect(saleRow).toContainText("On now");
  await shot(page, "17d-admin-sale");
  expect(await accessibilityProblems(page), "Prices, with a sale").toEqual([]);

  // A visitor reads on the Rates page what is on, and Dayglow's usual prices crossed out beside the sale's.
  const client = await (await browser.newContext()).newPage();
  await client.goto("/rates");
  await expect(onScreen(client.locator(".sale-note"))).toHaveText(`Black Friday: 17% off Studio Dayglow when you book by ${tomorrow}. A discount code cannot be combined with it.`);
  // A studio's own card: a session's card with the same heading is a section.
  const ratesOf = (name: string) => onScreen(client.locator("div.rate-card", { has: client.getByRole("heading", { name, exact: true }) }));
  await expect(ratesOf("Studio Dayglow").locator(".rate-price")).toHaveText("Usual price $78 now $65");
  await expect(ratesOf("Studio Dayglow").locator(".rate-price s")).toHaveText("$78");
  await expect(ratesOf("Studio Dayglow").locator(".rate-price s")).toHaveCSS("text-decoration-line", "line-through");
  // Paris is not on sale.
  await expect(ratesOf("Studio Paris").locator(".rate-price")).toHaveText("$68");
  await expect(ratesOf("Studio Paris").locator("s")).toHaveCount(0);
  await shot(client, "17e-rates-sale");
  expect(await accessibilityProblems(client), "the Rates page with a sale").toEqual([]);

  // The booking screen says the same, and an hour of Dayglow is charged $65.
  await client.goto("/book");
  await expect(onScreen(client.locator(".sale-banner"))).toHaveText(`Black Friday: 17% off Studio Dayglow when you book by ${tomorrow}. A discount code cannot be combined with it.`);
  await expect(onScreen(client.locator("label.studio-option", { hasText: "Studio Dayglow" })).locator(".studio-option-rate")).toHaveText("From Usual price $78 now $65 / hour");
  await expect(onScreen(client.locator("label.studio-option", { hasText: "Studio Paris" })).locator(".studio-option-rate")).toHaveText("From $68 / hour");
  await bookStudioFirstToPayment(client, { studios: ["Studio Dayglow"], date: SALE_DAY, duration: "1 hr", time: "10:00 AM", customer: { name: "Sally Saver", email: "sally.e2e@example.com", phone: "407-555-0177" } });
  await expect(onScreen(client.locator(".price-row", { hasText: "Studio Dayglow, 1 hour" }))).toContainText("Usual price $78 now $65");
  await expect(onScreen(client.locator(".price-row.price-sale-note"))).toHaveText("Black Friday: $13 off the usual price");
  await expect(totalRow(client)).toContainText("$65");
  await shot(client, "17f-checkout-sale");
  expect(await accessibilityProblems(client), "checkout with a sale").toEqual([]);
  await confirmAndGetRef(client, "Confirm & pay $65");
  // The booking's page says what it was sold at.
  await expect(onScreen(client.locator(".price-row.price-sale-note"))).toHaveText("Black Friday: $13 off the usual price");
  await expect(totalRow(client)).toContainText("$65");
  const bookingPage = client.url();

  // The owners end it: the usual price everywhere, for the tests that follow too. The booking keeps its price.
  await saleRow.getByRole("button", { name: "End now: Black Friday" }).click();
  await expect(byText(page, "The sale has ended. The bookings made under it keep their prices.")).toBeVisible();
  await expect(page.locator("#sales")).toContainText("No sales yet.");
  await client.goto("/rates");
  await expect(ratesOf("Studio Dayglow").locator(".rate-price")).toHaveText("$78");
  await expect(client.locator(".sale-note")).toHaveCount(0);
  await client.goto("/book");
  await expect(client.locator(".sale-banner")).toHaveCount(0);
  await expect(onScreen(client.locator("label.studio-option", { hasText: "Studio Dayglow" })).locator(".studio-option-rate")).toHaveText("From $78 / hour");
  await client.goto(bookingPage);
  await expect(onScreen(client.locator(".price-row.price-sale-note"))).toHaveText("Black Friday: $13 off the usual price");
  await expect(totalRow(client)).toContainText("$65");

  await client.context().close();
});

test("a sale on weekends only lowers the weekend prices; the holidays are the main three as the site starts, and days of the owners' own", async ({ page, browser }) => {
  // The owner, 2026-11-29: ""studios on sale" should give an option "weekends only", "weekdays only". Also we need to
  // add holidays calendar, "weekends and holidays" and let the owner decide what's the holiday (offer main by default)".
  await signIn(page, HOLIDAY_OWNER, "/admin/prices");
  const form = page.locator("#sale-form");
  const client = await (await browser.newContext()).newPage();
  const ratesOf = (name: string) => onScreen(client.locator("div.rate-card", { has: client.getByRole("heading", { name, exact: true }) }));
  // The Rates page lowers Dayglow's weekend prices, not its weekday ones.
  await byLabel(page, "Name (shown to clients)").fill("Weekend deal");
  await byLabel(page, "Percent off").fill("10");
  await form.getByRole("checkbox", { name: "Studio Dayglow" }).check();
  await expect(byLabel(page, "Applies on")).toHaveValue("any");
  await byLabel(page, "Applies on").selectOption({ label: "Weekends only (Saturday and Sunday)" });
  await form.getByRole("button", { name: "Add sale" }).click();
  await expect(byText(page, "Sale added. It begins and ends by itself, on its days.")).toBeVisible();
  const weekendRow = page.locator("#sales").getByRole("row", { name: /Weekend deal/ });
  await expect(weekendRow).toContainText(`10% off Studio Dayglow when you book by ${longDateLabel(todayInStudio())}, for studio time on weekends.`);
  // The holidays: the main three ticked as the site starts (question 172), and a day of the owners' own (the owner: "offer main by default").
  const holidays = page.locator("#holidays");
  await expect(holidays.getByRole("checkbox", { name: /^Thanksgiving Day/ })).toBeChecked();
  await expect(holidays.getByRole("checkbox", { name: /^Black Friday/ })).not.toBeChecked();
  await expect(holidays.getByRole("checkbox", { name: /^Memorial Day/ })).not.toBeChecked();
  await expect(holidays.getByRole("checkbox", { checked: true })).toHaveCount(3);
  await byLabel(page, "A day of your own").fill(addDays(todayInStudio(), 30));
  await byLabel(page, "Its name").fill("Studio birthday");
  await holidays.getByRole("button", { name: "Add the day" }).click();
  await expect(byText(page, "Holiday added.")).toBeVisible();
  await expect(page.locator("#holidays .chip")).toContainText("Studio birthday");
  await shot(page, "17g-admin-holidays");
  expect(await accessibilityProblems(page), "Prices, with the holidays").toEqual([]);
  await client.goto("/rates");
  const hour = ratesOf("Studio Dayglow").getByRole("row", { name: /^1 hour/ });
  await expect(hour.locator("td").nth(1).locator("s")).toHaveCount(0);
  await expect(hour.locator("td").nth(2).locator("s")).toHaveCount(1);
  // Back as it was.
  await weekendRow.getByRole("button", { name: "Delete: Weekend deal" }).click();
  await expect(byText(page, "Sale deleted. The bookings made under it keep their prices.")).toBeVisible();
  await requestsSettled(page);
  await page.locator("#holidays .chip").getByRole("button", { name: /^Take off Studio birthday/ }).click();
  await expect(byText(page, "The day is no longer a holiday.")).toBeVisible();
  await requestsSettled(page);
  await client.context().close();
});

test("the bundles have prices of their own, the same every day, which the owner changes; every studio and bundle is booked from 1 to 10 hours, six lengths shown and the rest behind More", async ({ page }) => {
  // The owner's brief of 2026-11-24, item 4, and answers of 2026-11-25 (questions 81 and 83 in ProjectLibrary.md):
  // "Times options should be the same for every studio 1-10 hours with displaying 6 options and \"more\"".
  await page.goto("/rates");
  await expect(page.getByRole("heading", { name: "Studio Bundles" })).toBeVisible();
  await expect(page.locator(".rates-grid.bundle-prices > .rate-card")).toHaveCount(3);
  const pair = page.getByRole("region", { name: "Paris + Dayglow" });
  await expect(pair.getByRole("row", { name: /^1\.5 hours/ })).toContainText("$172");
  await expect(pair.getByRole("row")).toHaveCount(6);
  await expect(page.getByRole("region", { name: "All three studios" }).getByRole("row", { name: /^10 hours/ })).toContainText("$1,500");
  await expect(byText(page, /^Need a different length\? Every studio and bundle can be booked for 1 to 10 hours:/)).toBeVisible();
  await shot(page, "17b-rates-bundles");
  expect(await accessibilityProblems(page), "the Rates page, with the bundles' prices").toEqual([]);

  // The card's button opens the booking with its studios chosen. A Saturday costs what a weekday does.
  await pair.getByRole("link", { name: "Book Now: Paris + Dayglow" }).click();
  await page.waitForURL(/\/book\?studio=/);
  await expect(page.locator("label.studio-option input:checked")).toHaveCount(2);
  await expect(byText(page, /^Bundle prices: Paris \+ Dayglow from \$115, Paris \+ Blanche from \$140, all three studios from \$180\.$/)).toBeVisible();
  await next(page);
  await page.getByRole("button", { name: "2 hr", exact: true }).click();
  await byLabel(page, "Date").fill(SATURDAY);
  await expect(totalRow(page)).toContainText("$230");
  await byLabel(page, "Date").fill(FAR);
  await expect(totalRow(page)).toContainText("$230");
  await expect(byText(page, "Studio Dayglow + Studio Paris, 2 hours")).toBeVisible();
  // 1, 1.5, 2 and 3 hours (the owners, 2026-12-08); two and a half hours is behind More Durations, at the price between two hours ($230) and three
  // ($320). Ten hours goes on from five ($490) as four to five rose: $90 an hour.
  await expect(page.locator(".duration-grid .duration-btn:not(.duration-more)")).toHaveText(["1 hr", "1.5 hr", "2 hr", "3 hr"]);
  await expect(page.getByRole("button", { name: "2.5 hr", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "More Durations", exact: true }).click();
  // Every length in order, the shortest first (the owner, 2026-11-29: "the list of options should be ordered"): 1 to 10 hours, every half hour.
  await expect(page.locator(".duration-grid .duration-btn:not(.duration-more)")).toHaveText(Array.from({ length: 19 }, (_, i) => `${1 + i / 2} hr`));
  await page.getByRole("button", { name: "10 hr", exact: true }).click();
  await expect(totalRow(page)).toContainText("$940");
  await page.getByRole("button", { name: "2.5 hr", exact: true }).click();
  await expect(totalRow(page)).toContainText("$275");
  await shot(page, "17c-book-length-between");
  expect(await accessibilityProblems(page), "the booking page, with a length between").toEqual([]);

  // The owner gives the bundle a six-hour price of its own, under the $580 worked out, and sells only the listed lengths. (An owner of this test's own: the
  // first has had the three sign-in codes an address may ask for in 15 minutes by now, in a fast run.)
  await signIn(page, PRICES_OWNER, "/admin/prices");
  const card = page.locator(".admin-card", { has: page.getByRole("heading", { name: "Paris + Dayglow", exact: true }) });
  await expect(card.getByLabel("Paris + Dayglow 1 hour price")).toHaveValue("115");
  await card.getByLabel("Add a duration (minutes)").fill("360");
  await card.getByLabel("Price ($)", { exact: true }).fill("560");
  await card.getByRole("button", { name: "Add", exact: true }).click();
  await expect(byText(page, "Duration added.")).toBeVisible();
  await expect(card.getByLabel("Paris + Dayglow 6 hours price")).toHaveValue("560");
  // Let the redraw's prefetches of the public pages finish before the next save: one drawn between two saves can be
  // kept after the second (the bundles' "2.5 hr" flake; "Conventions and gotchas", the test audit of 2026-11-30).
  await requestsSettled(page);
  await byLabel(page, "Other lengths").selectOption({ label: "Not allowed (listed lengths only)" });
  await page.locator("form", { has: page.getByLabel("Other lengths") }).getByRole("button", { name: "Save", exact: true }).click();
  await expect(byText(page, "Only the listed lengths can be booked now.")).toBeVisible();
  await shot(page, "17d-admin-bundle-prices");
  expect(await accessibilityProblems(page), "the admin's prices, with the bundles").toEqual([]);

  await page.goto("/rates");
  await expect(page.getByRole("region", { name: "Paris + Dayglow" }).getByRole("row", { name: /^6 hours/ })).toContainText("$560");
  await expect(byText(page, /^Need a different length\?/)).toHaveCount(0);
  // Only the seven listed lengths now: four, five and six hours behind More Durations.
  await page.goto("/book?studio=dayglow,paris");
  await next(page);
  // Six hours is not among those shown first (1, 1.5, 2 and 3 hours: question 187 in ProjectLibrary.md, the owners' requests of 2026-12-08).
  await page.getByRole("button", { name: "More Durations", exact: true }).click();
  await expect(page.locator(".duration-grid .duration-btn:not(.duration-more)")).toHaveText(["1 hr", "1.5 hr", "2 hr", "3 hr", "4 hr", "5 hr", "6 hr"]);
  await page.getByRole("button", { name: "6 hr", exact: true }).click();
  await expect(totalRow(page)).toContainText("$560");

  // Back as it was, for the tests that follow: the owner's list, and every half hour up to 10 hours.
  await page.goto("/admin/prices");
  await card.getByLabel("Paris + Dayglow 6 hours price").fill("");
  await card.getByRole("button", { name: "Save Paris + Dayglow prices" }).click();
  await expect(byText(page, "Bundle prices saved.")).toBeVisible();
  await expect(card.getByLabel("Paris + Dayglow 6 hours price")).toHaveCount(0);
  await requestsSettled(page);
  await byLabel(page, "Other lengths").selectOption({ label: "Allowed, in half hours" });
  await expect(byLabel(page, "Longest booking")).toHaveValue("600");
  await expect(byLabel(page, "Shown before “More” (hours)")).toHaveValue("1, 1.5, 2, 3");
  await page.locator("form", { has: page.getByLabel("Other lengths") }).getByRole("button", { name: "Save", exact: true }).click();
  await expect(byText(page, "The lengths that can be booked are saved.")).toBeVisible();
});

test("the owners write a seasonal question and an agreement, a client answers and accepts them, and the booking keeps them", async ({ page, browser }) => {
  // The owner's brief of 2026-11-22, items 6 and 7, with the brief's own example: the Christmas decor acknowledgment,
  // required for Dayglow in the season.
  const day = dateAhead(120);
  await signIn(page, FORMS_OWNER, "/admin/forms");
  await expect(page.getByRole("heading", { name: "Booking Forms & Agreements", level: 1 })).toBeVisible();
  await expect(onScreen(page.locator(".admin-card", { hasText: "At checkout every client reads" }))).toContainText("version 1");
  // The statements a client initials are rows here too (the owner, 2026-11-27): six to start with, published, the
  // owners' to change, and five of photography's and content creation's own (2026-11-28). Their figures are written as live values.
  const statementRows = page.locator("#questions").getByRole("row", { name: /Initials on a statement/ });
  await expect(statementRows).toHaveCount(11);
  await expect(statementRows.filter({ hasText: "I understand that if I cancel less than {refund window} before my start time, my payment is not refunded. *" })).toContainText("Every studio · Rentals");
  await expect(statementRows.filter({ hasText: "{photography refund window}" })).toContainText("Photography and content creation sessions");
  await expect(statementRows.filter({ hasText: "Published" })).toHaveCount(11);
  await byLabel(page, "Question, or statement to initial").fill("I understand the Christmas decor stays in place.");
  await byLabel(page, "Kind").selectOption({ label: "Tick box" });
  await page.locator("#question-form").getByRole("checkbox", { name: "Required" }).check();
  await page.locator("#question-form").getByRole("checkbox", { name: "Studio Dayglow" }).check();
  // Photography and content creation have ticks of their own (the owner, 2026-11-28).
  await page.locator("#question-form").getByRole("checkbox", { name: "Photography sessions" }).uncheck();
  await page.locator("#question-form").getByRole("checkbox", { name: "Content creation sessions" }).uncheck();
  await byLabel(page, "From (optional)").fill(addDays(day, -2));
  await byLabel(page, "Until (optional)").fill(addDays(day, 2));
  await page.getByRole("button", { name: "Add the question" }).click();
  await expect(byText(page, "Question added. It is a draft: clients are asked it once you publish it.")).toBeVisible();
  const decorRow = page.locator("#questions").getByRole("row", { name: /Christmas decor/ });
  await expect(decorRow).toContainText("Draft");
  await expect(decorRow).toContainText("Dayglow · Rentals");
  // The preview shows it for Dayglow on that day, as a draft, and not for Blanche.
  await byLabel(page, "Studio").selectOption({ label: "Studio Dayglow" });
  await byLabel(page, "Day").fill(day);
  await page.locator("#preview").getByRole("button", { name: "Show" }).click();
  const preview = onScreen(page.locator(".forms-preview").first());
  await expect(preview).toContainText("I understand the Christmas decor stays in place. * (draft)");
  await byLabel(page, "Studio").selectOption({ label: "Studio Blanche" });
  await page.locator("#preview").getByRole("button", { name: "Show" }).click();
  await expect(preview).toContainText("I understand that I am renting studio space only");
  await expect(preview).not.toContainText("Christmas decor");
  // The preview reads as a client does: today's figures in the statements, and a rental's five of the six.
  await expect(preview.locator(".initials-item")).toHaveCount(5);
  await expect(preview).toContainText("I understand that if I cancel less than 7 days before my start time, my payment is not refunded. *");
  await expect(preview).toContainText("I may reschedule once at no charge, that each further reschedule costs $20, and that a rescheduled booking is not refunded. *");
  // A photography session and a content creation session are previewed each by itself (the owner, 2026-11-28: they
  // have sets of their own): three of its own, and the three for every session.
  for (const kind of ["Photography session", "Content creation session"]) {
    await byLabel(page, "Booking").selectOption({ label: kind });
    await page.locator("#preview").getByRole("button", { name: "Show" }).click();
    await expect(page).toHaveURL(new RegExp(`previewType=${kind.startsWith("Photography") ? "photography" : "content"}`));
    await expect(preview.locator(".initials-item"), kind).toHaveCount(6);
    await expect(preview, kind).not.toContainText("renting studio space only");
    await expect(preview, kind).toContainText(kind.startsWith("Photography") ? "my edited pictures are delivered within 7 to 14 days" : "films reels and stories for me with an iPhone");
    await expect(preview, kind).toContainText("if I arrive late, the time is not added at the end. *");
    await expect(preview, kind).toContainText("before my session, my payment is not refunded. *");
  }
  await page.locator("#questions").getByRole("row", { name: /Christmas decor/ }).getByRole("button", { name: "Publish" }).click();
  await expect(byText(page, "Published: clients are asked it from now on.")).toBeVisible();

  // An agreement beside the policies, written as a draft and published.
  await byLabel(page, "Title").fill("Equipment terms");
  await byLabel(page, "Text").fill("Please handle the lights and stands with care.\n\nTell us at once if anything breaks.");
  await page.getByRole("button", { name: "Save the draft" }).click();
  await expect(byText(page, "Saved as a draft. Clients read the version published last until you publish this one.")).toBeVisible();
  await page.locator("#agreements").getByRole("row", { name: /Equipment terms/ }).getByRole("button", { name: "Publish" }).click();
  await expect(byText(page, /^Published as version 1\./)).toBeVisible();
  expect(await accessibilityProblems(page), "Booking Forms & Agreements").toEqual([]);

  // A client books Dayglow on that day: the question is asked, and the agreement is in the box to read.
  const client = await (await browser.newContext()).newPage();
  await client.goto("/book");
  await pickStudio(client, "Studio Dayglow");
  await next(client);
  await client.getByRole("button", { name: "1 hr", exact: true }).click();
  await byLabel(client, "Date").fill(day);
  await client.getByRole("button", { name: "10:00 AM", exact: true }).click();
  await next(client);
  await fillDetails(client, { name: "Cora Checkout", email: "cora.e2e@example.com", phone: "407-555-0144" });
  await next(client);
  await expect(onScreen(client.getByRole("region", { name: "Studio policies and booking terms" }))).toContainText("Please handle the lights and stands with care.");
  await expect(client.getByRole("checkbox", { name: /Christmas decor/ })).toBeVisible();
  // And the statements to initial (the owner, 2026-11-27), below the policies: a rental's five, none initialed for
  // the client, the initials those of the name just typed.
  const statements = client.getByRole("group", { name: "Please add your initials" });
  await expect(statements.getByRole("checkbox")).toHaveCount(5);
  await expect(statements).toContainText("One click beside each statement adds your initials, CC, taken from the full name you gave.");
  const studioOnly = statements.getByRole("checkbox", {
    name: "I understand that I am renting studio space only: no photographer, photography service or edited images are included, and I may bring my own photographer.",
  });
  await expect(studioOnly).not.toBeChecked();
  await expect(statements.getByRole("checkbox", { name: "I understand that if I cancel less than 7 days before my start time, my payment is not refunded." })).not.toBeChecked();
  await expect(statements.locator(".initials-box")).toHaveText(["Initial", "Initial", "Initial", "Initial", "Initial"]);
  // One click: her initials stand in the box.
  await studioOnly.check();
  await expect(statements.locator(".initials-box")).toHaveText(["CC", "Initial", "Initial", "Initial", "Initial"]);
  await shot(client, "05b-policies-step");
  expect(await accessibilityProblems(client), "the policies step with a question, an agreement and statements to initial").toEqual([]);
  // The tick for the whole of the policies does not stand for the statements.
  await client.getByRole("checkbox", { name: /Christmas decor/ }).check();
  await client.getByRole("region", { name: "Studio policies and booking terms" }).evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await client.getByRole("checkbox", { name: /I have read and agree/ }).check();
  await next(client);
  await expect(onScreen(client.locator(".flash-error"))).toHaveText("Please add your initials to each statement.");
  await client.getByRole("checkbox", { name: /Christmas decor/ }).uncheck();
  await agreeToPolicies(client);
  await expect(statements.locator(".initials-box")).toHaveText(["CC", "CC", "CC", "CC", "CC"]);
  await next(client);
  await expect(onScreen(client.locator(".flash-error"))).toHaveText("Please answer: I understand the Christmas decor stays in place.");
  await client.getByRole("checkbox", { name: /Christmas decor/ }).check();
  await next(client);
  await confirmAndGetRef(client, /^Confirm & pay/);
  // The client's booking lists what they agreed to, each to read again (the November 20 brief): the policies in the
  // very words they read, live values included, and the agreement's version.
  const agreed = onScreen(client.locator(".accepted-terms"));
  await expect(agreed).toContainText(/Studio Policies, version 1, accepted/);
  await expect(agreed).toContainText(/Equipment terms, version 1, accepted/);
  // And the statements she initialed, in the words she read.
  await expect(agreed).toContainText("You added your initials, CC, to:");
  await expect(agreed.getByRole("listitem").filter({ hasText: "I understand that" })).toHaveCount(4);
  await expect(agreed).toContainText("I understand that if I cancel less than 7 days before my start time, my payment is not refunded.");
  await agreed.getByRole("link", { name: "Studio Policies" }).click();
  await expect(client.getByRole("heading", { name: "Studio Policies", level: 1 })).toBeVisible();
  await expect(onScreen(client.locator(".accepted-words"))).toContainText("Cancellations & Rescheduling");
  await expect(onScreen(client.locator(".accepted-words"))).toContainText("Children must be supervised by an adult at all times.");
  expect(await accessibilityProblems(client), "the policies a client accepted").toEqual([]);
  // And as a PDF file, with the same link's key.
  const clientPdf = await client.request.get((await client.getByRole("link", { name: "Download as a PDF" }).getAttribute("href"))!);
  expect([clientPdf.status(), clientPdf.headers()["content-type"], (await clientPdf.body()).subarray(0, 5).toString("latin1")]).toEqual([200, "application/pdf", "%PDF-"]);
  await client.getByRole("link", { name: "Back to your booking" }).click();
  await onScreen(client.locator(".accepted-terms")).getByRole("link", { name: "Equipment terms" }).click();
  await expect(onScreen(client.locator(".accepted-words"))).toContainText("Tell us at once if anything breaks.");
  await client.context().close();

  // The appointment keeps what was accepted and answered, behind "View Signed Agreements" (the owners' Website Fixes of
  // 2026-11-30, item 9): the client, when, the initials beside each statement, the answers, and the words read.
  await page.goto(`/admin/calendar?view=day&date=${day}&studio=dayglow`);
  await page.getByRole("link", { name: /Cora Checkout/ }).click();
  const signedOpen = async () => {
    await page.getByRole("dialog", { name: /Cora Checkout/ }).getByRole("link", { name: "View Signed Agreements" }).click();
    const signed = page.getByRole("dialog", { name: "Signed agreements" });
    await expect(signed).toBeVisible();
    return signed;
  };
  let signed = await signedOpen();
  await expect(signed).toContainText("Cora Checkout");
  await expect(signed).toContainText(/Online, [A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}, \d{4}/);
  await expect(signed.locator(".signed-initialed li", { hasText: "and I may bring my own photographer." })).toContainText("CC");
  await expect(signed.locator(".signed-initialed li", { hasText: "as the policies set out." })).toContainText("CC");
  await expect(signed).toContainText(/I understand the Christmas decor stays in place\.\s*Yes/);
  await expect(signed.getByRole("region", { name: "Studio Policies" })).toContainText("Version 1, accepted");
  await expect(signed.getByRole("region", { name: "Equipment terms" })).toContainText("Tell us at once if anything breaks.");
  expect(await accessibilityProblems(page), "the signed agreements' pop-up").toEqual([]);
  // All of it as one PDF, for a dispute.
  const allPdf = await page.request.get((await signed.getByRole("link", { name: "Download PDF" }).getAttribute("href"))!);
  expect([allPdf.status(), allPdf.headers()["content-type"], (await allPdf.body()).subarray(0, 5).toString("latin1")]).toEqual([200, "application/pdf", "%PDF-"]);
  // A new version later: the booking keeps the one its client read.
  await page.goto("/admin/forms");
  await page.locator("#agreements").getByRole("row", { name: /Equipment terms/ }).getByRole("link", { name: "Edit", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Change Equipment terms" })).toBeVisible();
  await expect(byLabel(page, "Text")).toHaveValue("Please handle the lights and stands with care.\n\nTell us at once if anything breaks.");
  await byLabel(page, "Text").fill("Please handle the lights and stands with care. A damaged stand costs $40.");
  await page.getByRole("button", { name: "Save the draft" }).click();
  await page.locator("#agreements").getByRole("row", { name: /Equipment terms/ }).getByRole("button", { name: "Publish" }).click();
  await expect(byText(page, /^Published as version 2\./)).toBeVisible();
  await page.goto(`/admin/calendar?view=day&date=${day}&studio=dayglow`);
  await page.getByRole("link", { name: /Cora Checkout/ }).click();
  signed = await signedOpen();
  const equipment = signed.getByRole("region", { name: "Equipment terms" });
  await expect(equipment).toContainText("Version 1, accepted");
  await expect(equipment).toContainText("Tell us at once if anything breaks.");
  await expect(equipment).not.toContainText("A damaged stand costs $40.");
  const adminPdf = await page.request.get((await equipment.getByRole("link", { name: "Download as a PDF" }).getAttribute("href"))!);
  expect([adminPdf.status(), adminPdf.headers()["content-type"]]).toEqual([200, "application/pdf"]);
  // Nobody signed out downloads it.
  const stranger = await (await browser.newContext()).newPage();
  expect((await stranger.request.get((await equipment.getByRole("link", { name: "Download as a PDF" }).getAttribute("href"))!, { maxRedirects: 0 })).status()).toBe(303);
  expect((await stranger.request.get((await signed.getByRole("link", { name: "Download PDF" }).getAttribute("href"))!, { maxRedirects: 0 })).status()).toBe(303);
  await stranger.context().close();
  // Taken off again: the tests after this one book without them.
  await page.goto("/admin/forms");
  await page.locator("#questions").getByRole("row", { name: /Christmas decor/ }).getByRole("button", { name: "Take off" }).click();
  await expect(byText(page, /^Taken off: clients are no longer asked it\./)).toBeVisible();
  await page.locator("#agreements").getByRole("row", { name: /Equipment terms/ }).getByRole("button", { name: "Take off" }).click();
  await expect(byText(page, /^Taken off: clients no longer accept it\./)).toBeVisible();
});

test("one pair of angel wings is booked once for any overlapping time, and the owners see who has it", async ({ page, browser }) => {
  // The owner's admin brief of 2026-11-22, item 10: a prop in a limited number.
  const day = dateAhead(125);
  // Added with the other add-ons, with its description and how many there are (the owner, 2026-11-28: "admin should be
  // able to add items with description and images there"), and changed there. Props & Resources' old address leads to
  // them: one section for equipment and every add-on (question 169).
  await signIn(page, FORMS_OWNER, "/admin/props");
  await expect(page).toHaveURL(/\/admin\/equipment#category-other$/);
  await onScreen(page.locator("#addon-new-name")).fill("Angel wings");
  await onScreen(page.locator("#addon-new-price")).fill("40");
  await onScreen(page.locator("#addon-new-stock")).fill("1");
  await onScreen(page.locator("#addon-new-description")).fill("White feathered wings, one size.");
  await page.getByRole("button", { name: "Add add-on" }).click();
  await expect(byText(page, "Add-on added. Choose its picture below.")).toBeVisible();
  await expect(page).toHaveURL(/#item-angel-wings$/);
  const wings = page.locator("#item-angel-wings");
  await expect(wings).toContainText("White feathered wings, one size.");
  await expect(wings.getByRole("button", { name: "Choose a picture of Angel wings" })).toBeVisible();
  await wings.getByText("Edit Angel wings").click();
  await wings.locator("#addon-angel-wings-description").fill("White feathered wings, for children and adults.");
  await wings.getByRole("button", { name: "Save Angel wings" }).click();
  await expect(byText(page, "Add-on saved.")).toBeVisible();
  await expect(page.locator("#item-angel-wings")).toContainText("White feathered wings, for children and adults.");
  await expect(page.locator("#item-angel-wings")).toContainText("Price$40");

  // Wynn books them, with Blanche, at ten.
  const wynn = await (await browser.newContext()).newPage();
  await bookStudioFirstToPayment(wynn, { studios: ["Studio Blanche"], date: day, duration: "1 hr", time: "10:00 AM", customer: { name: "Wynn Wings", email: "wynn.e2e@example.com", phone: "407-555-0145" }, addons: ["Angel wings"] });
  await confirmAndGetRef(wynn, /^Confirm & pay/);
  await wynn.context().close();

  // Pia, in Paris at the same hour, cannot add them: they are on the set in Blanche.
  const pia = await (await browser.newContext()).newPage();
  await pia.goto("/book");
  await pickStudio(pia, "Studio Paris");
  await next(pia);
  await pia.getByRole("button", { name: "1 hr", exact: true }).click();
  await byLabel(pia, "Date").fill(day);
  await pia.getByRole("button", { name: "10:00 AM", exact: true }).click();
  await next(pia);
  await expect(pia.getByRole("checkbox", { name: /Angel wings/ })).toBeDisabled();
  await expect(byText(pia, "Already reserved at this time.")).toBeVisible();
  // At noon they are free.
  await pia.getByRole("button", { name: "← Back" }).click();
  await pia.getByRole("button", { name: "12:00 PM", exact: true }).click();
  await next(pia);
  await expect(pia.getByRole("checkbox", { name: /Angel wings/ })).toBeEnabled();
  await pia.context().close();

  // The owners see who has them reserved.
  await page.goto("/admin/equipment");
  const card = onScreen(page.locator("#item-angel-wings"));
  await expect(card).toContainText("Wynn Wings");
  await expect(card).toContainText("10:00 AM - 11:00 AM");
  expect(await accessibilityProblems(page), "Equipment & Add-ons").toEqual([]);

  // Away that day (at the repairer's): nobody can add them then, and the owners are told whose booking still has them.
  await byLabel(card, "First day out").fill(day);
  await card.getByRole("button", { name: "Block Angel wings" }).click();
  await expect(byText(page, new RegExp(`^Angel wings is away on ${longDateLabel(day)}: it cannot be booked then\\. A booking made before has it reserved then: VS-[0-9A-Z]{6} \\(Wynn Wings\\)\\.`))).toBeVisible();
  const ida = await (await browser.newContext()).newPage();
  await ida.goto(`/book?studio=paris&date=${day}&duration=60`);
  await next(ida);
  await ida.getByRole("button", { name: "12:00 PM", exact: true }).click();
  await next(ida);
  await expect(ida.getByRole("checkbox", { name: /Angel wings/ })).toBeDisabled();
  await expect(byText(ida, "Not available on this day.")).toBeVisible();
  await ida.context().close();
  await page.getByRole("button", { name: "Angel wings: available again" }).click();
  await expect(byText(page, "Angel wings can be booked again on every day.")).toBeVisible();
  // Taken off again: the tests after this one offer every add-on.
  await page.goto("/admin/equipment");
  await page.getByRole("button", { name: "Stop offering Angel wings" }).click();
  await expect(page.getByRole("button", { name: "Offer Angel wings" })).toBeVisible();
});

test("the owners add a seasonal decor setup, the Styled Setups page shows it, and a client booking its studio that day is told", async ({ page, browser }) => {
  // The owner, 2026-11-28: "On the old website, we have "decor setup", we don't have that on the new one, please add."
  test.setTimeout(240_000); // up to 90 s more while an old page of the setups is still served (below)
  const day = dateAhead(135);
  await signIn(page, SETUPS_OWNER, "/admin/setups");
  await expect(page.getByRole("heading", { name: "Seasonal setups", level: 1 })).toBeVisible();
  const form = page.locator("#new-setup");
  await byLabel(form, "Name").fill("Christmas 2026");
  await byLabel(form, "Studio").selectOption({ label: "Studio Paris" });
  await byLabel(form, "First day").fill(addDays(day, -2));
  await byLabel(form, "Last day").fill(addDays(day, 10));
  await byLabel(form, "Description").fill("A warm, romantic Christmas space inspired by timeless holiday elegance.");
  await form.getByLabel(/^Highlights/).fill("A classic Christmas fireplace moment.\nA rich red holiday corner.");
  // The admin page prefetches the public pages it links to. A prefetch of /styled-setups still being drawn from the old
  // setups when the new one is saved is stored after the save cleared the cache, and is what the guest below would get
  // (CI's production build, twice on 2026-12-08). Let it finish first; the next refresh, a minute on, would correct it.
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Add the setup" }).click();
  await expect(byText(page, "Setup added. Add its pictures below.")).toBeVisible();
  const card = page.locator("#setup-christmas-2026-paris");
  await expect(card).toContainText("Coming:");
  await expect(card.getByRole("button", { name: "Add pictures of Christmas 2026" })).toBeVisible();
  expect(await accessibilityProblems(page), "Admin → Seasonal setups").toEqual([]);

  // The page at the old website's address, with the setup to come and a button that books Paris on its first day.
  const guest = await (await browser.newContext()).newPage();
  // A page drawn from the old setups can still be served for up to a minute after the save, as "Known gaps" in
  // ProjectLibrary.md says (`webkit-production` on `master`, 2026-12-09, after the wait above): a visitor who opens it
  // again then sees the new setup, and so does this test.
  await expect(async () => {
    await guest.goto("/styled-setups");
    await expect(guest.getByRole("heading", { name: "Styled Setups", level: 1 })).toBeVisible();
    await expect(guest.getByRole("heading", { name: "Upcoming setups" })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 90_000, intervals: [5_000] });
  const setup = guest.locator("#christmas-2026-paris");
  await expect(setup.getByRole("heading", { name: "Christmas 2026" })).toBeVisible();
  await expect(setup).toContainText("Studio Paris · Coming");
  await expect(setup).toContainText("A rich red holiday corner.");
  await expect(setup).toContainText("this setup is fixed in the room and cannot be moved");
  await expect(setup.getByRole("link", { name: "Book Studio Paris" })).toHaveAttribute("href", `/book?studio=paris&date=${addDays(day, -2)}`);
  expect(await accessibilityProblems(guest), "the Styled Setups page").toEqual([]);

  // Booking Paris on a day of it: the client is told before choosing a time. Blanche that day: nothing.
  await guest.goto(`/book?studio=paris&date=${day}&duration=60`);
  await next(guest);
  await expect(guest.locator(".setup-notice")).toContainText("Christmas 2026 is in Studio Paris that day");
  await expect(guest.locator(".setup-notice")).toContainText("it stays in place and cannot be moved during your booking.");
  await guest.goto(`/book?studio=blanche&date=${day}&duration=60`);
  await next(guest);
  await expect(guest.getByRole("button", { name: "10:00 AM", exact: true })).toBeVisible();
  await expect(guest.locator(".setup-notice")).toHaveCount(0);
  await guest.context().close();

  // Deleted, it is gone from both.
  await card.getByRole("button", { name: "Delete Christmas 2026 (Studio Paris)" }).click();
  await expect(byText(page, "Setup deleted. Its pictures are still in the media library.")).toBeVisible();
});

test("a client joins the waitlist for a time that is taken, and the owners see and remove the place", async ({ page, browser }) => {
  // The owner's brief of 2026-11-22, item 4. Gil has Paris from ten to twelve; Hal wants that time too.
  const day = dateAhead(130);
  const gil = await (await browser.newContext()).newPage();
  await bookStudioFirstToPayment(gil, { studios: ["Studio Paris"], date: day, duration: "2 hr", time: "10:00 AM", customer: { name: "Gil Early", email: "gil.e2e@example.com", phone: "407-555-0146" } });
  await confirmAndGetRef(gil, /^Confirm & pay/);
  await gil.context().close();

  const hal = await (await browser.newContext()).newPage();
  await hal.goto("/book");
  await pickStudio(hal, "Studio Paris");
  await next(hal);
  await hal.getByRole("button", { name: "2 hr", exact: true }).click();
  await byLabel(hal, "Date").fill(day);
  await expect(hal.getByRole("button", { name: "1:00 PM", exact: true })).toBeVisible();
  await expect(hal.getByRole("button", { name: "10:00 AM", exact: true })).toHaveCount(0);
  await hal.getByRole("button", { name: "Join the waitlist" }).click();
  await byLabel(hal, "Between").selectOption({ label: "1:00 PM" });
  await byLabel(hal, "And").selectOption({ label: "5:00 PM" });
  await byLabel(hal, "First name").fill("Hal");
  await byLabel(hal, "Last name").fill("Later");
  await byLabel(hal, "Email address").fill("hal.e2e@example.com");
  await hal.getByRole("button", { name: "Put me on the waitlist" }).click();
  // The afternoon is free: nothing to wait for.
  await expect(onScreen(hal.locator(".waitlist-join .flash-error"))).toContainText(/^A time that fits is free now: 1:00 PM/);
  await byLabel(hal, "Between").selectOption({ label: "10:00 AM" });
  await byLabel(hal, "And").selectOption({ label: "12:00 PM" });
  await hal.getByRole("button", { name: "Put me on the waitlist" }).click();
  await expect(onScreen(hal.locator(".waitlist-join"))).toContainText("You are on the waitlist. We will email hal.e2e@example.com if a time opens up between 10:00 AM and 12:00 PM.");
  expect(await accessibilityProblems(hal), "the waitlist on the booking page").toEqual([]);
  // A link chooses the studios, the day and the length, as the waitlist's email does.
  await hal.goto(`/book?studio=paris,dayglow&date=${day}&duration=60`);
  await expect(hal.getByRole("checkbox", { name: /Studio Paris/ })).toBeChecked();
  await expect(hal.getByRole("checkbox", { name: /Studio Dayglow/ })).toBeChecked();
  await next(hal);
  await expect(hal.getByRole("button", { name: "1 hr", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(byLabel(hal, "Date")).toHaveValue(day);
  await hal.context().close();

  // The owners see the place, and can take it off.
  await signIn(page, FORMS_OWNER, "/admin/waitlist");
  const row = page.getByRole("row", { name: /Hal Later/ });
  await expect(row).toContainText("10:00 AM - 12:00 PM");
  await expect(row).toContainText("Studio Paris, 2 hours");
  await expect(row).toContainText("Waiting since");
  expect(await accessibilityProblems(page), "the waitlist").toEqual([]);
  await row.getByRole("button", { name: "Take off" }).click();
  await expect(byText(page, "Taken off the waitlist: they will not be emailed.")).toBeVisible();
  await expect(page.getByRole("row", { name: /Hal Later/ })).toContainText("Taken off");
});

test("a fully booked day: the calendar draws every appointment once and apart, at every zoom, and the booking page offers none of it", async ({ page, browser }) => {
  // The owner's admin brief of 2026-11-22, item 13. Its rules (the photographer, a prop, a closure, a move, a
  // cancellation) meet on one day in src/server/full-day.test.ts; this is the calendar a person reads on that day.
  const day = dateAhead(136);
  await signIn(page, FULL_DAY_OWNER, `/admin/calendar/new?date=${day}`);
  const ids: Record<string, string> = {};
  for (const studio of ["Blanche", "Paris", "Dayglow"]) ids[studio] = (await page.getByRole("checkbox", { name: `Studio ${studio}` }).getAttribute("value"))!;

  // Ada books all three studios from nine to eleven on the booking page. What it sent, with the policies she
  // accepted, books the rest of the day in the same way, straight to the server.
  const client = await (await browser.newContext()).newPage();
  let sent = null as Record<string, unknown> | null;
  await client.route("**/api/bookings", async (route) => {
    sent ??= route.request().postDataJSON();
    await route.continue();
  });
  await bookStudioFirstToPayment(client, { studios: ["Studio Blanche", "Studio Paris", "Studio Dayglow"], date: day, duration: "2 hr", time: "9:00 AM", customer: { name: "Ada Ames", email: "ada.e2e@example.com", phone: "407-555-0160" } });
  await confirmAndGetRef(client, /^Confirm & pay/);
  const book = (name: string, studios: string[], startHours: number, hours: number) =>
    client.request.post("/api/bookings", {
      data: {
        ...sent,
        requestId: undefined,
        expectedTotalCents: undefined,
        studioIds: studios.map((studio) => ids[studio]),
        startMinute: startHours * 60,
        durationMinutes: hours * 60,
        customer: { name, email: `${name.split(" ")[0].toLowerCase()}.e2e@example.com`, phone: "407-555-0160" },
      },
    });
  // Blanche: Ada · Bea 11:15-1:15 · Dee 1:30-3:30 · Gus 3:45-6:45. Paris: Ada · Cy 11:15-2:15 (with Dayglow) · Eve
  // 2:30-4:30 · Hal 4:45-6:45. Dayglow: Ada · Cy · Fay 2:30-6:30. Each keeps its studio's 15 minutes after it.
  const rest: [string, string[], number, number][] = [
    ["Bea Bell", ["Blanche"], 11.25, 2],
    ["Cy Cole", ["Paris", "Dayglow"], 11.25, 3],
    ["Dee Dunn", ["Blanche"], 13.5, 2],
    ["Eve Eng", ["Paris"], 14.5, 2],
    ["Fay Fox", ["Dayglow"], 14.5, 4],
    ["Gus Gray", ["Blanche"], 15.75, 3],
    ["Hal Hunt", ["Paris"], 16.75, 2],
  ];
  for (const [name, studios, start, hours] of rest) expect((await book(name, studios, start, hours)).status(), name).toBe(201);
  const twice = await book("Ivy Ivers", ["Paris"], 12, 1);
  expect([twice.status(), (await twice.json()).code]).toEqual([409, "slot_taken"]);

  // The booking page offers nothing that day, to a studio or to a bundle, and the day before or after as usual.
  const other = day.endsWith("-01") ? addDays(day, 1) : addDays(day, -1);
  for (const studios of ["paris", "blanche,paris,dayglow"]) {
    await client.goto(`/book?studio=${studios}&date=${day}&duration=60`);
    await next(client);
    // Every day reads "not available" until the month's answer comes: the open day first, then the full one.
    await expect(client.getByRole("button", { name: longDateLabel(other), exact: true })).toBeEnabled();
    await expect(client.getByRole("button", { name: `${longDateLabel(day)}, not available` })).toBeDisabled();
  }
  await client.context().close();

  // The calendar: eight appointments, each drawn once, a bundle across its studios side by side, none over another,
  // each with its client's name and time in full, in its studio's or bundle's colour.
  await page.goto(`/admin/calendar?view=day&date=${day}`);
  await expect(onScreen(page.locator(".cal-count"))).toHaveText("8 appointments this day");
  const layout = () =>
    onScreen(page.locator(".cal-day")).evaluate((grid) => {
      const box = (element: Element) => {
        const { left, right, top, bottom } = element.getBoundingClientRect();
        return { left, right, top, bottom };
      };
      return {
        columns: [...grid.querySelectorAll(".cal-body .cal-col")].map(box),
        appointments: [...grid.querySelectorAll(".cal-lanes .cal-appt")].map((link) => ({
          name: link.querySelector(".cal-appt-name")!.textContent!,
          box: box(link),
          inner: box(link.querySelector(".cal-appt-in")!),
          lines: [".cal-appt-name", ".cal-appt-time"].map((line) => box(link.querySelector(line)!)),
          clipped: [...link.querySelectorAll(".cal-appt-name, .cal-appt-time")].some((line) => line.scrollWidth > line.clientWidth),
          color: getComputedStyle(link).borderLeftColor,
        })),
      };
    });
  // `lines`: each appointment's name and time inside its box, not cut short. Not at the smallest sizes, where an
  // appointment is a line of its time and client, with the rest in its pop-up and its title.
  const readable = async (where: string, lines = true) => {
    const { columns, appointments } = await layout();
    expect(appointments.map((appointment) => appointment.name).sort(), where).toEqual(["Ada Ames", "Bea Bell", "Cy Cole", "Dee Dunn", "Eve Eng", "Fay Fox", "Gus Gray", "Hal Hunt"]);
    for (const [index, a] of appointments.entries()) {
      for (const b of appointments.slice(index + 1)) {
        const sideBySide = a.box.right <= b.box.left + 1 || b.box.right <= a.box.left + 1;
        const oneAfterTheOther = a.box.bottom <= b.box.top + 1 || b.box.bottom <= a.box.top + 1;
        expect(sideBySide || oneAfterTheOther, `${where}: ${a.name} and ${b.name} overlap`).toBe(true);
      }
      if (!lines) continue;
      for (const line of a.lines) expect(line.top >= a.inner.top - 1 && line.bottom <= a.inner.bottom + 1, `${where}: ${a.name}'s lines fit`).toBe(true);
      expect(a.clipped, `${where}: ${a.name}'s name and time are not cut short`).toBe(false);
    }
    const of = (name: string) => appointments.find((appointment) => appointment.name === name)!;
    // Columns Blanche, Paris, Dayglow: Ada across all three, Cy across Paris and Dayglow.
    expect(Math.abs(of("Ada Ames").box.left - columns[0].left) < 4 && Math.abs(of("Ada Ames").box.right - columns[2].right) < 4, `${where}: Ada across the three`).toBe(true);
    expect(Math.abs(of("Cy Cole").box.left - columns[1].left) < 4 && Math.abs(of("Cy Cole").box.right - columns[2].right) < 4, `${where}: Cy across Paris and Dayglow`).toBe(true);
    const colours = ["Ada Ames", "Cy Cole", "Bea Bell", "Eve Eng", "Fay Fox"].map((name) => of(name).color);
    expect(new Set(colours).size, `${where}: the three studios and the two bundles each in a colour of their own`).toBe(5);
    expect([of("Dee Dunn").color, of("Gus Gray").color], `${where}: Blanche's in Blanche's colour`).toEqual([of("Bea Bell").color, of("Bea Bell").color]);
    expect(of("Hal Hunt").color).toBe(of("Eve Eng").color);
    return of("Ada Ames").box.bottom - of("Ada Ames").box.top;
  };
  const normal = await readable("zoom Normal");
  await shot(page, "17f-calendar-full-day");
  expect(await accessibilityProblems(page), "the calendar of a full day").toEqual([]);
  const zoom = () => page.getByRole("combobox", { name: "Zoom" });
  await zoom().selectOption({ label: "1.5×" });
  await expect(page).toHaveURL(/zoom=1\.5/);
  await expect.poll(() => heightOf(page.getByRole("link", { name: /Ada Ames/ }))).toBeGreaterThan(normal * 1.4);
  await readable("zoom 1.5");
  await zoom().selectOption({ label: "2×" });
  await expect.poll(() => heightOf(page.getByRole("link", { name: /Ada Ames/ }))).toBeGreaterThan(normal * 1.9);
  await readable("zoom 2");
  await zoom().selectOption({ label: "0.5×" });
  await expect.poll(() => heightOf(page.getByRole("link", { name: /Ada Ames/ }))).toBeLessThan(normal * 0.6);
  await readable("zoom 0.5", false);
  await zoom().selectOption({ label: "0.25×" });
  await expect(page).toHaveURL(/zoom=0\.25/);
  await expect.poll(() => heightOf(page.getByRole("link", { name: /Ada Ames/ }))).toBeLessThan(normal * 0.3);
  await readable("zoom 0.25", false);
  expect(await accessibilityProblems(page), "the calendar at its smallest").toEqual([]);
  // On an iPad held upright, too.
  await page.setViewportSize({ width: 768, height: 1024 });
  await readable("zoom 0.25 at 768px", false);
  await page.setViewportSize({ width: 1280, height: 900 });

  // The week of that day (the owners' Website Fixes of 2026-11-30, item 10): every appointment as wide as every other,
  // at least 128 pixels, its times as "10:00 am"; when the days do not fit, the grid scrolls sideways under the hours.
  await page.goto(`/admin/calendar?view=week&date=${day}`);
  const week = onScreen(page.locator(".cal-week"));
  await expect(week.getByRole("link", { name: /Ada Ames/ })).toBeVisible();
  // One width up to the browser's rounding of the day columns, which are fractions of a pixel (125.5 and 126.4 were
  // read on 2026-12-01, when the test's week fell on other days of the week).
  const widths = await week.locator(".cal-appt").evaluateAll((links) => links.map((link) => link.getBoundingClientRect().width));
  expect(widths.length).toBeGreaterThan(1);
  expect(Math.max(...widths) - Math.min(...widths), `the week's appointments are one width: ${widths.map((w) => w.toFixed(1)).join(", ")}`).toBeLessThan(1.5);
  expect(Math.min(...widths)).toBeGreaterThanOrEqual(125);
  await expect(week.locator(".cal-axis")).toContainText("9:00 am");
  const sideways = await week.evaluate((box) => ({ scrolls: box.scrollWidth > box.clientWidth, width: box.clientWidth }));
  if (sideways.scrolls) {
    const axisBefore = (await week.locator(".cal-axis").boundingBox())!.x;
    await week.evaluate((box) => box.scrollBy(400, 0));
    await expect.poll(() => week.evaluate((box) => box.scrollLeft)).toBeGreaterThan(0);
    expect(Math.round((await week.locator(".cal-axis").boundingBox())!.x)).toBe(Math.round(axisBefore));
  }
  await page.goto(`/admin/calendar?view=day&date=${day}&zoom=0.25`);

  // A press on the bundle opens it over the calendar.
  await page.getByRole("link", { name: /Ada Ames/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Ada Ames");
  await expect(dialog).toContainText("Studio bundle rental");
  for (const studio of ["Blanche", "Paris", "Dayglow"]) await expect(dialog).toContainText(`Studio ${studio}`);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("the owner cancels a booking with a full refund and blocks a morning", async ({ page }) => {
  await signIn(page, OWNER, "/admin/bookings");
  const row = page.getByRole("row", { name: /Bob Brown/ }).first(); // Bob's Blanche booking on the near date
  await row.getByText("Cancel", { exact: true }).click();
  await expect(byLabel(row, "Refund to card ($)")).toHaveValue("88");
  await row.getByRole("button", { name: "Cancel booking" }).click();
  await expect(byText(page, "Booking cancelled. $88 refunded to the card.")).toBeVisible();

  await (await menuLink(page, "Availability & Blocked Time")).click();
  await expect(page.getByRole("heading", { name: "Availability & Blocked Time", level: 1 })).toBeVisible();
  await byLabel(page, "Studio Paris").check();
  await byLabel(page, "First day").fill(NEAR);
  await byLabel(page, "Start").fill("09:00");
  await byLabel(page, "End").fill("12:00");
  await byLabel(page, "Reason").selectOption({ label: "Maintenance" });
  await byLabel(page, "Note").fill("Repainting");
  await page.getByRole("button", { name: "Block", exact: true }).click();
  await expect(byText(page, "Blocked: 1 day. Clients can no longer book that time.")).toBeVisible();
  // The list of blocks to come (the month's table above it has rows too).
  const blocksList = page.locator("#blocks");
  await expect(blocksList.getByRole("row", { name: /Repainting/ })).toContainText("Paris");
  await expect(blocksList.getByRole("row", { name: /Repainting/ })).toContainText("Maintenance");

  // The whole studio closed for three days, as the owner's admin brief of 2026-11-22 describes (December 24 to 26):
  // every studio, the entire day.
  const closed = [dateAhead(45), addDays(dateAhead(45), 1), addDays(dateAhead(45), 2)];
  await byLabel(page, "Select All Studios").check();
  await byLabel(page, "First day").fill(closed[0]);
  await byLabel(page, "Last day").fill(closed[2]);
  await byLabel(page, "Block Entire Day").check();
  await byLabel(page, "Reason").selectOption({ label: "Holiday Closure" });
  await page.getByRole("button", { name: "Block", exact: true }).click();
  await expect(byText(page, "Blocked: 3 days. Clients can no longer book that time.")).toBeVisible();
  const closure = blocksList.getByRole("row", { name: /Holiday Closure/ });
  await expect(closure).toContainText("All studios");
  await expect(closure).toContainText("Entire day");
  await expect(closure).toContainText("(3 days)");
  // It is in the month, day by day.
  await expect(onScreen(page.locator(".avail-chip", { hasText: "Holiday Closure" }))).toHaveCount(closed.filter((day) => day.startsWith(closed[0].slice(0, 7))).length);
  await shot(page, "18b-availability");
  expect(await accessibilityProblems(page), "Availability & Blocked Time").toEqual([]);
  // A block over appointments is refused, and names them: nothing is cancelled for it.
  await byLabel(page, "Select All Studios").check();
  await byLabel(page, "First day").fill(NEAR);
  await byLabel(page, "Block Entire Day").check();
  await page.getByRole("button", { name: "Block", exact: true }).click();
  await expect(onScreen(page.locator(".flash-error"))).toContainText(/^Nothing was blocked\. \d+ appointments hold part of that time(, and part of it is blocked already)?: VS-.*Move or cancel the appointments first/);
  // On the booking page those three days cannot be pressed.
  await page.goto("/book");
  await pickStudio(page, "Studio Paris");
  await next(page);
  await page.getByRole("button", { name: "1 hr", exact: true }).click();
  await byLabel(page, "Date").fill(closed[1]);
  await expect(page.getByRole("button", { name: `${longDateLabel(closed[1])}, not available` })).toBeDisabled();
  // The day after may be in the next month: the calendar is taken there.
  await byLabel(page, "Date").fill(addDays(closed[2], 1));
  await expect(page.getByRole("button", { name: `${longDateLabel(addDays(closed[2], 1))}` })).toBeEnabled();
  // The closure is removed again: later tests book in those weeks.
  await page.goto("/admin/availability");
  await page.locator("#blocks").getByRole("row", { name: /Holiday Closure/ }).getByRole("button", { name: "Remove" }).click();
  await expect(byText(page, "Removed: 3 days no longer blocked.")).toBeVisible();

  // The blocked morning is gone from the booking screen.
  await page.goto("/book");
  await pickStudio(page, "Studio Paris");
  await next(page);
  await byLabel(page, "Date").fill(NEAR);
  await page.getByRole("button", { name: "1 hr", exact: true }).click();
  await expect(page.getByRole("button", { name: "12:00 PM", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "10:00 AM", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "11:30 AM", exact: true })).toHaveCount(0);
});

test("the owner sets how to get in, and only a customer with a confirmed booking is told", async ({ page }) => {
  const GETTING_IN = "Door code 4821#. Third floor, suite 301.";
  await signIn(page, SECOND_OWNER, "/admin/settings");
  // Boxes side by side are level, however many lines their labels take (the owner, 2026-11-29: "align by the box, not
  // by the first line"): a two-line label beside a one-line one.
  await expect(byLabel(page, "Minimum notice (hours)")).toBeVisible();
  const tops = await page.locator(".settings-grid .form-control").evaluateAll((boxes) => boxes.map((box) => box.getBoundingClientRect().top));
  const labels = await page.locator(".settings-grid .form-label").evaluateAll((all) => all.map((label) => label.getBoundingClientRect().height));
  expect(Math.max(...labels)).toBeGreaterThan(Math.min(...labels) * 1.5); // some label takes two lines
  for (const a of tops) for (const b of tops) if (Math.abs(a - b) < 40) expect(Math.abs(a - b)).toBeLessThan(1);
  await shot(page, "05x-settings-level");
  await byLabel(page, "How clients get into the building").fill(GETTING_IN);
  await page.getByRole("button", { name: "Save instructions" }).click();
  await expect(byText(page, /Saved\. New confirmation emails/)).toBeVisible();

  // Public pages say that the email explains it, and never contain the text itself. (The code alone, 4821, can
  // turn up by chance inside one of the random ids a page carries; the text as written cannot.)
  await page.goto("/faq");
  await expect(byText(page, "How do I get into the building?")).toBeVisible();
  expect(await page.content()).not.toContain("Door code 4821#");
  await page.goto("/book");
  await expect(page.getByRole("heading", { name: "Reserve Your Studio" })).toBeVisible();
  expect(await page.content()).not.toContain("Door code 4821#");

  // A new booking's page and its confirmation email carry it.
  await bookStudioFirstToPayment(page, { studios: ["Studio Paris"], date: DOOR_DAY, duration: "1 hr", time: "3:00 PM", customer: jane });
  await confirmAndGetRef(page, "Confirm & pay $68");
  await expect(byText(page, GETTING_IN)).toBeVisible();
  await shot(page, "18-getting-in");
  const mail = await latestEmail(page, "booking_confirmation", jane.email);
  expect(mail.body).toContain(`Getting in:\n${GETTING_IN}`);

  // Once the booking is cancelled, its page no longer shows it.
  await page.getByRole("button", { name: "Cancel booking" }).click();
  await page.getByRole("button", { name: "Yes, cancel it" }).click();
  await expect(page.getByRole("heading", { name: "Booking Cancelled" })).toBeVisible();
  await expect(byText(page, GETTING_IN)).toHaveCount(0);
});

test("the owners change an email's wording, and the next one is written in it until they go back to the site's", async ({ page }) => {
  const erin = { name: "Erin Hale", email: "erin.e2e@example.com", phone: "407-555-0122" };
  await signIn(page, EMAILS_OWNER, "/admin/emails");
  await expect(page.getByRole("row", { name: /Booking confirmed/ })).toContainText("Default");
  await page.getByRole("link", { name: "Booking confirmed" }).click();
  await expect(page.getByRole("heading", { name: "Booking confirmed" })).toBeVisible();
  const text = byLabel(page, "Text");
  const preview = page.getByTestId("email-preview");
  await expect(preview).toContainText("Your booking at The Visuals Photo Studio is confirmed.");
  const original = await text.inputValue();
  const opening = "Your booking at {{studio_name}} is confirmed.";

  // A part the email does not have is named as it is typed, and nothing is saved until it is put right.
  await text.fill(original.replace(opening, `Thank you, {{frist_name}}! ${opening}`));
  await expect(byText(page, "{{frist_name}} isn't available in this email. See the list of placeholders next to the text.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await text.fill(original.replace(opening, `Thank you, {{first_name}}! ${opening}`));
  await expect(preview).toContainText("Thank you, Jane! Your booking at The Visuals Photo Studio is confirmed.");
  await shot(page, "19-email-editor");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(byText(page, "Saved. Future emails will use this template.")).toBeVisible();
  await expect(byText(page, /Uses your custom template, saved .* by owner13@studio\.test\./)).toBeVisible();

  // The next confirmation is written in it, with the client's own details.
  await bookStudioFirstToPayment(page, { studios: ["Studio Paris"], date: EMAIL_DAY, duration: "1 hr", time: "3:00 PM", customer: erin });
  const ref = await confirmAndGetRef(page, /^Confirm & pay \$/);
  const mail = await latestEmail(page, "booking_confirmation", erin.email);
  expect(mail.body).toContain(`Thank you, Erin! ${opening.replace("{{studio_name}}", "The Visuals Photo Studio")}`);
  expect(mail.body).toContain(`Reference: ${ref}`);

  // Back to the site's wording, which the emails after it are written in.
  await page.goto("/admin/emails/booking_confirmation");
  await page.getByRole("button", { name: "Use the default template" }).click();
  await page.getByRole("button", { name: "Yes, use the default" }).click();
  await expect(byText(page, "Done. This email uses the default template again.")).toBeVisible();
  await expect(text).toHaveValue(original);
  await page.goto("/admin/emails");
  await expect(page.getByRole("row", { name: /Booking confirmed/ })).toContainText("Default");
});

test("the owners change a membership plan, and stop offering it and offer it again", async ({ page }) => {
  const NAME = "Studio Paris, 5 hours a month";
  const plan = () => page.locator("form.membership-plan", { hasText: `Save ${NAME}` });
  await signIn(page, EMAILS_OWNER, "/admin/memberships");
  await expect(plan()).toContainText("Studio Paris: $300 a month for 5 hours");
  await byLabel(plan(), "Hours a month").fill("5.5");
  await byLabel(plan(), "Price a month ($)").fill("310");
  await plan().getByRole("button", { name: `Save ${NAME}` }).click();
  await expect(byText(page, "Plan saved. A new price or number of hours applies to members who join after it.")).toBeVisible();
  await expect(plan()).toContainText("Studio Paris: $310 a month for 5.5 hours");
  await requestsSettled(page);

  await plan().getByRole("button", { name: `Stop offering ${NAME}` }).click();
  await expect(byText(page, "The plan is no longer offered. Its members keep it.")).toBeVisible();
  await expect(plan()).toContainText("Not offered");
  await requestsSettled(page);
  await plan().getByRole("button", { name: `Offer ${NAME} again` }).click();
  await expect(byText(page, "The plan is offered again.")).toBeVisible();
  await requestsSettled(page);

  // Back as it was, for the tests after this one.
  await byLabel(plan(), "Hours a month").fill("5");
  await byLabel(plan(), "Price a month ($)").fill("300");
  await plan().getByRole("button", { name: `Save ${NAME}` }).click();
  await expect(plan()).toContainText("Studio Paris: $300 a month for 5 hours");
  await requestsSettled(page);
});

test("a client buys a membership, gets its code, sees it in their account and cancels it", async ({ page }) => {
  const max = { name: "Max Member", email: "max.member.e2e@example.com", phone: "407-555-0133" };
  // The live site's address for memberships leads to the new page.
  await page.goto("/studio-memberships");
  await page.waitForURL((url) => url.pathname === "/memberships");
  await expect(page.getByRole("heading", { name: "Studio Memberships" })).toBeVisible();
  // A card for each studio or bundle, with its plans, the price an hour, the benefits and the terms (brief of 2026-11-24).
  const paris = page.getByRole("region", { name: "Studio Paris" });
  await expect(paris).toContainText("Membership benefits");
  await expect(paris).toContainText("Unused hours remain available after membership cancellation.");
  await expect(paris.getByRole("link", { name: "Membership terms" })).toHaveAttribute("href", "/memberships#terms");
  await expect(page.getByRole("region", { name: "All three studios" })).toContainText("$780");
  const plan = paris.locator(".membership-option", { hasText: "5 hours a month" });
  await expect(plan).toContainText("$300");
  await expect(plan).toContainText("$60 an hour");
  await plan.getByRole("link", { name: "Join: Studio Paris, 5 hours a month" }).click();

  await expect(page.getByRole("heading", { name: "Studio Paris, 5 hours a month" })).toBeVisible();
  // Each value checked: the name was lost here on 2026-11-28, and "Pay" then did nothing (`fillDetails`).
  await fillDetails(page, max);
  await expect(byText(page, /No card processor is connected/)).toBeVisible();
  await page.getByRole("checkbox", { name: /membership terms/ }).check();
  expect(await accessibilityProblems(page)).toEqual([]);
  await page.getByRole("button", { name: "Pay $300 and join" }).click();
  await expect(page.getByRole("heading", { name: "Welcome! Your membership has started." })).toBeVisible();
  const code = (await onScreen(page.locator(".copy-code-text")).innerText()).trim();
  expect(code).toMatch(/^[A-Z]{1,3}-MB-\d{4}(-\d+)?$/);
  const welcome = await latestEmail(page, "membership_started", max.email);
  expect(welcome.subject).toBe("Your membership: Studio Paris, 5 hours a month");
  expect(welcome.body).toContain(`Your membership code: ${code}`);

  // The code pays for an hour in Paris: nothing to pay, no card.
  await bookStudioFirstToPayment(page, { studios: ["Studio Paris"], date: MEMBER_DAY, duration: "1 hr", time: "11:00 AM", customer: max, code });
  await expect(byText(page, "Nothing to pay: your code covers this booking. No card is needed.")).toBeVisible();
  await expect(totalRow(page)).toContainText("$0");
  // Studio Blanche chosen instead after the code was applied: its hours are for Paris, so they are not used, and the
  // screen says why (the tester's finding of 2026-11-18). Back to Paris, they pay for it again.
  const swapStudio = async (from: string, to: string) => {
    // Back to the studios, however many steps that is.
    for (let step = 0; step < 8 && !(await page.getByRole("heading", { name: "Select studio(s)" }).isVisible()); step++) {
      await page.getByRole("button", { name: "← Back" }).click();
    }
    await pickStudio(page, from);
    await pickStudio(page, to);
    await next(page);
    await page.getByRole("button", { name: "11:00 AM", exact: true }).click();
    await next(page);
    await agreeToPolicies(page);
    await next(page);
  };
  await swapStudio("Studio Paris", "Studio Blanche");
  await expect(byText(page, `The hours of membership ${code} are for Studio Paris: they cannot pay for these studios. They are not used on this booking and stay yours.`)).toBeVisible();
  await expect(totalRow(page)).toContainText("$88");
  await swapStudio("Studio Blanche", "Studio Paris");
  await expect(byText(page, "Nothing to pay: your code covers this booking. No card is needed.")).toBeVisible();
  const memberRef = await confirmAndGetRef(page, "Confirm booking");
  await expect(byText(page, "Membership hours (1 hour)")).toBeVisible();

  // The owners see the member and the hour the booking took, and give an hour back.
  await signIn(page, EMAILS_OWNER, "/admin/memberships");
  await page.getByRole("link", { name: max.name }).click();
  await expect(page.getByRole("heading", { name: max.name })).toBeVisible();
  await expect(page.locator(".history-table")).toContainText("Booking VS-");
  await byLabel(page, "Hours to add (a minus takes away)").fill("1");
  await byLabel(page, "Why").fill("A gift for the first visit");
  await page.getByRole("button", { name: "Change the hours" }).click();
  await expect(byText(page, "Hours changed. The member sees them in their account.")).toBeVisible();
  await expect(page.locator(".reward-facts dd").first()).toHaveText("5 hours");
  await expect(page.locator(".history-table")).toContainText("A gift for the first visit");
  expect(await accessibilityProblems(page)).toEqual([]);

  // Signed out of the owner's account first: signed in, the sign-in page goes straight on to the account.
  await page.context().clearCookies();
  await signIn(page, max.email, "/account/membership");
  const card = page.locator(".membership-card", { hasText: "Studio Paris, 5 hours a month" });
  await expect(card).toContainText("Active. The next month is billed on");
  await expect(card).toContainText(code);
  await expect(card.locator(".reward-facts dd").first()).toHaveText("5 hours");
  // Every change to the hours, the booking that used one among them (the tester's finding of 2026-11-18).
  await expect(card.getByRole("listitem").filter({ hasText: "The first month paid" })).toContainText("+5 hours");
  await expect(card.getByRole("listitem").filter({ hasText: `Booking ${memberRef}` })).toContainText("−1 hour");
  await expect(card.getByRole("link", { name: memberRef })).toHaveAttribute("href", `/account/appointments#${memberRef}`);
  await expect(card.getByRole("listitem").filter({ hasText: "Changed by the studio" })).toContainText("+1 hour");
  await card.getByRole("button", { name: "Cancel membership" }).click();
  await card.getByRole("button", { name: "Yes, cancel it" }).click();
  await expect(card).toContainText("Cancelled: no more monthly payments.");
  await expect(card.getByRole("button", { name: "Cancel membership" })).toHaveCount(0);
  // The message saying so stays once the page is drawn again (the tester's finding).
  await expect(card.locator(".flash-success")).toHaveText("Your membership is cancelled. No more monthly payments will be taken, and your hours stay on your code.");
  const goodbye = await latestEmail(page, "membership_cancelled", max.email);
  expect(goodbye.body).toContain(`The hours left on your code ${code} stay yours to use: 5 hours.`);

  // The account's first page and My Rewards give the hours left too (the owner's answer of 2026-11-23).
  await page.goto("/account");
  const usable = onScreen(page.locator(".account-card", { hasText: "Rewards you can use" }));
  await expect(usable.locator(".reward-facts div", { hasText: "Membership hours left" }).locator("dd")).toHaveText("5 hours");
  await expect(usable.getByRole("link", { name: "My membership" })).toHaveAttribute("href", "/account/membership");
  await page.goto("/account/rewards");
  await expect(onScreen(page.locator(".admin-card", { hasText: "Credit and codes" })).locator(".reward-facts div", { hasText: "Membership hours left" }).locator("dd")).toHaveText("5 hours");
});

test("the owner changes an add-on's price and a studio's guest number, and customers see both", async ({ page }) => {
  // The add-ons are kept with the equipment, in one section (question 169); the old address leads there.
  await signIn(page, SECOND_OWNER, "/admin/addons");
  await expect(page.getByRole("heading", { name: "Equipment & Add-ons", level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/equipment#category-other$/);
  await page.locator("#item-pet-fee summary", { hasText: "Edit Pet fee" }).click();

  // A decimal comma is pointed out by the browser before anything is sent: it is never saved as $1,250.
  await onScreen(page.locator("#addon-pet-fee-price")).fill("12,50");
  await page.getByRole("button", { name: "Save Pet fee" }).click();
  await expect(onScreen(page.locator("#addon-pet-fee-price:invalid"))).toHaveCount(1);
  await expect(byText(page, "Add-on saved.")).toHaveCount(0);

  await onScreen(page.locator("#addon-pet-fee-price")).fill("45");
  await page.getByRole("button", { name: "Save Pet fee" }).click();
  await expect(byText(page, "Add-on saved.")).toBeVisible();
  await expect(page.locator("#item-pet-fee")).toContainText("Price$45");
  // The next save is not pressed while this one's screen is still fetching the pages it links to (`requestsSettled`).
  await requestsSettled(page);

  // A description of several paragraphs, at the box's limit of 2,000 characters, is saved and keeps its paragraphs.
  // Studios are on a page of their own, each in a part that opens (the owners' Website Fixes of 2026-12-01, items 2 and 6).
  await page.goto("/admin/studios");
  await page.locator("summary", { hasText: "Studio Paris" }).click();
  const opening = "A vintage Parisian apartment.\n\nNatural light all day.\n\n";
  const description = opening + "x".repeat(2000 - opening.length);
  await onScreen(page.locator("#studio-paris-description")).fill(description);
  await onScreen(page.locator("#studio-paris-guests")).fill("5");
  await page.getByRole("button", { name: "Save Studio Paris" }).click();
  await expect(byText(page, "Studio saved.")).toBeVisible();
  await shot(page, "19-admin-studios");
  // Its name is the owners' to change (question 29); and a studio a booking still to come holds stays on the site.
  await expect(onScreen(page.locator("#studio-paris-name"))).toHaveValue("Studio Paris");
  await page.getByRole("button", { name: "Take Studio Paris off the site" }).click();
  await expect(byText(page, /Not taken off: \d+ bookings? still to come holds? it\. Move or cancel (it|them) first/)).toBeVisible();
  await expect(page.locator("#studios-off")).toHaveCount(0);
  await page.goto("/studios");
  await expect(page.locator("p", { hasText: "A vintage Parisian apartment." })).toHaveCSS("white-space", "pre-line");

  await page.goto("/rates");
  await expect(page.getByRole("row", { name: /Pet fee/ })).toContainText("$45");
  await expect(page.locator(".rates-grid:not(.session-prices, .bundle-prices) > .rate-card", { hasText: "Studio Paris" })).toContainText("Up to 5 guests included.");
  await page.goto("/faq");
  const pets = page.locator("details.faq-item", { hasText: "Can I bring my pet?" });
  await pets.locator("summary").click();
  await expect(pets.locator(".faq-answer")).toContainText("A pet fee of $45 applies");

  // The answer about pets follows what the owner says an add-on is for, whatever it is called.
  await page.goto("/admin/equipment#new-addon");
  await onScreen(page.locator("#addon-new-name")).fill("Animal guest");
  await onScreen(page.locator("#addon-new-price")).fill("30");
  await onScreen(page.locator("#addon-new-kind")).selectOption({ label: "Bringing a pet" });
  await onScreen(page.locator("#addon-new-studio")).selectOption({ label: "Studio Paris only" });
  await page.getByRole("button", { name: "Add add-on" }).click();
  await expect(byText(page, "Add-on added.")).toBeVisible();
  await page.goto("/faq");
  await pets.locator("summary").click();
  await expect(pets.locator(".faq-answer")).toContainText("Pets are welcome in Studio Dayglow and Studio Paris only.");
  await expect(pets.locator(".faq-answer")).toContainText("The other studios and all common areas are pet-free.");
  await expect(pets.locator(".faq-answer")).toContainText("A pet fee of $45 for Studio Dayglow and $30 for Studio Paris applies");

  // A customer reaches the payment step with the pet fee on their booking...
  const shop = await page.context().newPage();
  await shop.goto("/book");
  await pickStudio(shop, "Studio Dayglow");
  await next(shop);
  await byLabel(shop, "Date").fill(WITHDRAWN_DAY);
  await shop.getByRole("button", { name: "1 hr", exact: true }).click();
  await shop.getByRole("button", { name: "11:00 AM", exact: true }).click();
  await next(shop);
  await fillDetails(shop, bob);
  await shop.getByRole("checkbox", { name: /Pet fee/ }).check();
  await agreeToPolicies(shop);
  await next(shop);
  await expect(shop.getByRole("button", { name: "Confirm & pay $123" })).toBeVisible();

  // ...when the owner stops offering it. It disappears for customers, and stays in the admin.
  await page.goto("/admin/equipment");
  await page.getByRole("button", { name: "Stop offering Pet fee" }).click();
  await expect(byText(page, /It is no longer offered/)).toBeVisible();
  // The pet fee's own card says so (an add-on another test took off says it too).
  await expect(onScreen(page.locator("#item-pet-fee"))).toContainText("Hidden: not offered for now");

  // The customer is told why, sees what is offered now, and books without it: they are not left stuck.
  await shop.getByRole("button", { name: "Confirm & pay $123" }).click();
  await expect(onScreen(shop.locator(".flash-error"))).toContainText("An add-on you chose is no longer offered.");
  await shop.getByRole("button", { name: "Confirm & pay $78" }).click();
  await shop.waitForURL(/\/booking\/VS-[0-9A-Z]{6}\?t=/);
  await expect(shop.getByRole("heading", { name: "Booking Confirmed" })).toBeVisible();
  await expect(totalRow(shop)).toContainText("$78");
  await shop.close();
  await page.goto("/rates");
  await expect(page.getByRole("heading", { name: "Studio Rates" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Pet fee/ })).toHaveCount(0);
  await page.goto("/faq");
  await pets.locator("summary").click();
  await expect(pets.locator(".faq-answer")).toContainText("Pets are welcome in Studio Paris only.");
});

test("a booking made with a discount code is moved without paying the discount a second time", async ({ page }) => {
  // The third and last sign-in code this address may ask for in one run.
  await signIn(page, SECOND_OWNER, "/admin/codes");
  await onScreen(page.locator("#code-value")).fill("10");
  await onScreen(page.locator("#code-email")).fill(bob.email);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  const created = byText(page, /Code created: VS-[0-9A-Z]{4}-[0-9A-Z]{4}/);
  await expect(created).toBeVisible();
  const discountCode = /VS-[0-9A-Z]{4}-[0-9A-Z]{4}/.exec(await created.innerText())![0];

  // A code for weekday bookings only, not on holidays (question 80): the list says its days.
  await onScreen(page.locator("#code-value")).fill("15");
  await onScreen(page.locator("#code-text")).fill("WEEKDAYS-E2E");
  await page.getByRole("group", { name: "Days of the week" }).getByRole("checkbox", { name: "Saturday" }).uncheck();
  await page.getByRole("group", { name: "Days of the week" }).getByRole("checkbox", { name: "Sunday" }).uncheck();
  await page.getByRole("checkbox", { name: /^Not on holidays \(the holidays and special dates/ }).check();
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(byText(page, "Code created: WEEKDAYS-E2E")).toBeVisible();
  await expect(page.getByRole("row", { name: /WEEKDAYS-E2E/ })).toContainText("For bookings on weekdays (Monday to Friday), not on holidays");

  // At checkout, applied for a Saturday: not used, and the client reads which days it works for and why.
  await page.goto("/book");
  await pickStudio(page, "Studio Paris");
  await next(page);
  await byLabel(page, "Date").fill(CODE_DAYS_SATURDAY);
  await page.getByRole("button", { name: "1 hr", exact: true }).click();
  await page.getByRole("button", { name: "10:00 AM", exact: true }).click();
  await next(page);
  await fillDetails(page, bob);
  await byLabel(page, "Have a code?").fill("WEEKDAYS-E2E");
  await page.getByRole("button", { name: "Apply" }).click();
  const saturdayWords = new Date(`${CODE_DAYS_SATURDAY}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  await expect(
    byText(page, `That code works only for bookings on weekdays (Monday to Friday), not on holidays. ${saturdayWords} is a Saturday. Choose another date, or book without the code.`),
  ).toBeVisible();
  await expect(byText(page, /Code WEEKDAYS-E2E \(15% off/)).toHaveCount(0);
  await page.goto("/admin/codes");

  // While signed in: three free hours for Jane, for the next tests. The site sends one by itself after
  // five visits; the owner can also hand one out. A free hour is a reward, and a reward is used once.
  for (let made = 1; made <= 3; made++) {
    await onScreen(page.locator("#code-kind")).selectOption({ label: "One free hour (one studio)" });
    await onScreen(page.locator("#code-email")).fill(jane.email);
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("row", { name: /1 hour free/ })).toHaveCount(made);
  }
  const rows = await page.getByRole("row", { name: /1 hour free/ }).allInnerTexts();
  freeHourCodes = rows.map((row) => /VS-[0-9A-Z]{4}-[0-9A-Z]{4}/.exec(row)![0]);
  expect(new Set([...freeHourCodes, discountCode]).size).toBe(4);
  for (const row of rows) {
    expect(row).toContain(jane.email);
    expect(row).toContain("0 of 1");
  }

  // Studio Paris for an hour is $68. The code takes 10% off: $61.20 is paid.
  await bookStudioFirstToPayment(page, {
    studios: ["Studio Paris"],
    date: MOVE_FROM,
    duration: "1 hr",
    time: "3:00 PM",
    customer: bob,
    code: discountCode,
  });
  await expect(totalRow(page)).toContainText("$61.20");
  const discountedRef = await confirmAndGetRef(page, "Confirm & pay $61.20");

  // Moving it gives a code for the whole $68: the discount code is used up and checkout takes one code.
  await page.getByRole("button", { name: "Reschedule" }).click();
  await expect(
    byText(page, /You will get a code worth \$68, valid for 90 days.* That is what you paid plus the \$6\.80 your discount code took off\./),
  ).toBeVisible();
  await page.getByRole("button", { name: "Yes, send my code" }).click();
  await expect(byText(page, /Your code is worth \$68 /)).toBeVisible();
  const moveCode = (await onScreen(page.locator(".notice .booking-ref")).innerText()).trim();
  expect(moveCode).toMatch(/^[A-Z]{1,3}-RS-\d{4}(-\d+)?$/);

  // The same booking a week later costs nothing more.
  await bookStudioFirstToPayment(page, {
    studios: ["Studio Paris"],
    date: MOVE_TO,
    duration: "1 hr",
    time: "3:00 PM",
    customer: bob,
    code: moveCode,
  });
  await expect(byText(page, "Nothing to pay: your code covers this booking. No card is needed.")).toBeVisible();
  await expect(totalRow(page)).toContainText("$0");
  const paidByCodeRef = await confirmAndGetRef(page, "Confirm booking");

  // The owner checks both codes from the admin (the owner's answer of 2026-11-23): what a client sees, and whose each
  // is, where it came from and what it paid for.
  await page.goto("/admin/codes");
  const check = page.locator("#code-check");
  await check.getByLabel("Code", { exact: true }).fill(moveCode.toLowerCase());
  await check.getByRole("button", { name: "Check balance" }).click();
  await expect(page).toHaveURL(new RegExp(`check=${moveCode.toLowerCase()}`));
  const answer = check.getByRole("status");
  for (const words of ["Reschedule code", moveCode, "Already used", "$0 remaining", bob.email, `Reschedule credit, for ${discountedRef}`, "$68", `${paidByCodeRef}, ${bob.name}`, "(Confirmed): $68"]) {
    await expect(answer).toContainText(words);
  }
  await expect(answer.getByRole("link", { name: bob.email })).toBeVisible();
  await check.getByLabel("Code", { exact: true }).fill(discountCode);
  await check.getByRole("button", { name: "Check balance" }).click();
  await expect(answer).toContainText("Discount code");
  await expect(answer).toContainText("10% off");
  await expect(answer).toContainText("Already used");
  await expect(answer).toContainText(`${discountedRef}, ${bob.name}`);
  await expect(answer).toContainText("(Cancelled): $6.80");
  expect(await accessibilityProblems(page), "a code checked in the admin").toEqual([]);
  await check.getByLabel("Code", { exact: true }).fill("NO-SUCH-CODE");
  await check.getByRole("button", { name: "Check balance" }).click();
  await expect(answer).toContainText("There is no code NO-SUCH-CODE.");

  // The owners' Website Fixes of 2026-11-30, item 21: a code for Studio Blanche alone, two hours, that never expires;
  // and each code's history, its bookings linked.
  await onScreen(page.locator("#code-value")).fill("20");
  await onScreen(page.locator("#code-text")).fill("BLANCHE-E2E");
  await page.getByRole("group", { name: "Studios and bundles the code is for" }).getByRole("checkbox", { name: "Studio Blanche", exact: true }).check();
  await page.getByRole("group", { name: "Lengths the code is for" }).getByRole("checkbox", { name: "2 hours", exact: true }).check();
  await page.locator(".code-expiry").getByRole("radio", { name: "Never" }).check();
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(byText(page, "Code created: BLANCHE-E2E")).toBeVisible();
  const blancheRow = page.getByRole("row", { name: /BLANCHE-E2E/ });
  await expect(blancheRow).toContainText("Only Studio Blanche; 2 hours");
  await expect(blancheRow).toContainText("Never");
  await followLink(page, page.getByRole("row", { name: new RegExp(discountCode) }).getByRole("link", { name: discountCode }));
  await expect(page.getByRole("heading", { name: `Code ${discountCode}`, level: 1 })).toBeVisible();
  const uses = onScreen(page.locator(".data-table"));
  await expect(uses).toContainText(bob.name);
  await expect(uses).toContainText(bob.email);
  await expect(uses).toContainText("Studio Paris");
  await expect(uses).toContainText("$6.80");
  expect(await accessibilityProblems(page), "a code's history").toEqual([]);
  await followLink(page, uses.getByRole("link", { name: bob.name }).first());
  await expect(page).toHaveURL(new RegExp(`/admin/appointments/${discountedRef}`));
});

test("a free hour takes one hour off a booking of one studio, and is not for several studios", async ({ page }) => {
  // Two studios together: the code is refused, with the reason.
  await page.goto("/book");
  await pickStudio(page, "Studio Blanche");
  await pickStudio(page, "Studio Paris");
  await next(page);
  await byLabel(page, "Date").fill(FREE_HOUR_DAY);
  await page.getByRole("button", { name: "1 hr", exact: true }).click();
  await page.getByRole("button", { name: "10:00 AM", exact: true }).click();
  await next(page);
  await fillDetails(page, jane);
  await byLabel(page, "Have a code?").fill(freeHourCodes[0]);
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(
    byText(page, "A free hour is for one studio. It cannot be used when several studios are booked together."),
  ).toBeVisible();

  // One studio for an hour and a half: the hour is free ($88) and the other half hour is paid ($132 less $88).
  await bookStudioFirstToPayment(page, {
    studios: ["Studio Blanche"],
    date: FREE_HOUR_DAY,
    duration: "1.5 hr",
    time: "10:00 AM",
    customer: jane,
    code: freeHourCodes[0],
  });
  await expect(byText(page, `Free hour, code ${freeHourCodes[0]}`)).toBeVisible();
  await expect(totalRow(page)).toContainText("$44");
  await confirmAndGetRef(page, "Confirm & pay $44");
  await expect(page.locator(".price-row", { hasText: "Free hour" })).toContainText("-$88");
  await shot(page, "20-free-hour");

  // A reward is used once: the same code is refused for a second booking.
  await page.goto("/book");
  await pickStudio(page, "Studio Paris");
  await next(page);
  await byLabel(page, "Date").fill(FREE_HOUR_DAY);
  await page.getByRole("button", { name: "1 hr", exact: true }).click();
  await page.getByRole("button", { name: "2:00 PM", exact: true }).click();
  await next(page);
  await fillDetails(page, jane);
  await byLabel(page, "Have a code?").fill(freeHourCodes[0]);
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(byText(page, "That code has already been used.")).toBeVisible();

  // One studio for one hour, with her second free hour: nothing to pay, and no card is asked for.
  await bookStudioFirstToPayment(page, {
    studios: ["Studio Paris"],
    date: FREE_HOUR_DAY,
    duration: "1 hr",
    time: "2:00 PM",
    customer: jane,
    code: freeHourCodes[1],
  });
  await expect(byText(page, "Nothing to pay: your code covers this booking. No card is needed.")).toBeVisible();
  await expect(totalRow(page)).toContainText("$0");
  await confirmAndGetRef(page, "Confirm booking");
});

test("the account lists every reward with its status, and a code is copied with one press", async ({ page, browserName }) => {
  // Chromium is given the clipboard here; WebKit has no such permissions, and lets a press write to it.
  if (browserName === "chromium") await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page, jane.email, "/account/rewards");
  await expect(page.getByRole("heading", { name: "My Rewards", level: 1 })).toBeVisible();

  // Three rewards: two were used, each for a named appointment, and one can still be used.
  const rewards = onScreen(page.locator("li.reward"));
  await expect(rewards).toHaveCount(3);
  await expect(onScreen(page.locator("li.reward-redeemed"))).toHaveCount(2);
  for (const used of freeHourCodes.slice(0, 2)) {
    const reward = onScreen(page.locator("li.reward", { hasText: used }));
    await expect(reward).toContainText("Free Studio Hour");
    await expect(reward).toContainText("Redeemed");
    await expect(reward).toContainText(/Used on .+ for your appointment on .+ \(VS-[0-9A-Z]{6}\)\./);
    await expect(reward.getByRole("button")).toHaveCount(0); // a used code is not offered for copying
  }
  const spare = onScreen(page.locator("li.reward", { hasText: freeHourCodes[2] }));
  await expect(spare).toContainText("Available");
  // One free hour is left to use, and the figures say until when (the owner's answer of 2026-11-23).
  const figures = onScreen(page.locator(".admin-card", { hasText: "My Loyalty Rewards" })).locator(".reward-facts div", { hasText: "Free hours to use" }).locator("dd");
  await expect(figures).toHaveText(/^1, the first until [A-Z][a-z]{2} \d{1,2}, \d{4}$/);
  await expect(spare).toContainText(/Issued/);
  await expect(spare).toContainText(/Expires/);
  await shot(page, "20a-account-rewards");

  // Copy Code puts the code on the clipboard and says so.
  await spare.getByRole("button", { name: `Copy code ${freeHourCodes[2]}` }).click();
  await expect(spare.getByRole("button", { name: `Copy code ${freeHourCodes[2]}` })).toHaveText("Copied");
  // Reading it back takes a permission only Chromium can be given here.
  if (browserName === "chromium") expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(freeHourCodes[2]);

  // The overview offers the same reward, and the appointments made with the others.
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  const usable = onScreen(page.locator(".account-card", { hasText: "Rewards you can use" }));
  await expect(usable).toContainText(freeHourCodes[2]);
  await expect(
    onScreen(page.locator(".account-card", { hasText: "My Loyalty Rewards" })).locator(".reward-facts div", { hasText: "Free hours to use" }).locator("dd"),
  ).toHaveText(/^1, the first until /);
  await expect(usable).not.toContainText(freeHourCodes[0]);
  await expect(onScreen(page.locator(".account-card", { hasText: "Your next appointment" }))).toContainText("upcoming appointments in all");
});

test("the owners look a customer up, see what they paid, and correct their stamps and rewards", async ({ page }) => {
  await signIn(page, FIFTH_OWNER, "/admin/customers");
  await expect(page.getByRole("heading", { name: "Customers", exact: true })).toBeVisible();
  await expect(page.getByRole("row", { name: /Bob Brown/ })).toBeVisible();

  // Found by a part of the name, and opened.
  await byLabel(page, "Name or email").fill("jane");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(byText(page, /1 customer for "jane"/)).toBeVisible();
  await expect(page.getByRole("row", { name: /Bob Brown/ })).toHaveCount(0);
  await page.getByRole("link", { name: "Jane Smith" }).click();
  await expect(page.getByRole("heading", { name: "Jane Smith", level: 1 })).toBeVisible();
  await expect(onScreen(page.locator(".admin-card", { hasText: "Contact" }))).toContainText(jane.email);

  // Everything she paid this year, added up, with a receipt for each booking; and the file of the year.
  const year = todayInStudio().slice(0, 4);
  const payments = onScreen(page.locator("#payments"));
  // Her cancelled booking's refund waits for an owner (question 178): nothing of it is counted as refunded.
  await expect(payments).toContainText(`${year}: $345.00 paid`);
  await expect(payments).not.toContainText(`$64.60 refunded`);
  await expect(payments.locator(".receipt-list li")).toHaveCount(4);
  const janesPage = `/admin/customers/${encodeURIComponent(jane.email)}`;
  const file = await page.request.get(`${janesPage}/receipts/year/${year}/pdf`);
  expect(file.status()).toBe(200);
  expect((await file.body()).subarray(0, 5).toString("latin1")).toBe("%PDF-");
  // Her appointments, each a link to its own page, and whether each reward was used.
  await expect(onScreen(page.locator("#appointments"))).toContainText("Released for rescheduling");
  const rewards = onScreen(page.locator("#rewards"));
  await expect(rewards.locator("li.reward")).toHaveCount(3);
  await expect(rewards.locator("li.reward", { hasText: freeHourCodes[0] })).toContainText(/Redeemed on .+ for the appointment on/);
  // The pet fee the owners returned to her is listed as credit, not as a reward.
  await expect(onScreen(page.locator(".admin-card", { hasText: "Credit and discount codes" }))).toContainText("A pet fee returned");
  await shot(page, "20b-admin-customer");
  expect(await accessibilityProblems(page), "a customer's page, with appointments, payments and rewards").toEqual([]);

  // Five visits she made before the site counted them: five stamps, which complete a free hour at once.
  await byLabel(page, "What to do").selectOption({ label: "Add stamps" });
  await byLabel(page, "How many").fill("5");
  await byLabel(page, "Why").fill("Five visits on the old booking system");
  await page.getByRole("button", { name: "Change stamps" }).click();
  await expect(
    byText(page, "5 stamps added. The customer now has 5 stamps. That completed 1 free hour, emailed to the customer just now."),
  ).toBeVisible();
  await expect(rewards.locator("li.reward")).toHaveCount(4);
  await expect(rewards.locator("li.reward", { hasText: /[A-Z]-LR-\d{4}/ })).toContainText("Available");
  await expect(onScreen(page.locator("#loyalty"))).toContainText(`5 stamps added by ${FIFTH_OWNER}. Five visits on the old booking system`);
  const earned = await latestEmail(page, "loyalty_code", jane.email);
  expect(earned.subject).toBe("You have earned a free hour in the studio");

  // The Loyalty page has her too (question 160): found by her email, with her stamps and her new free hour, by client
  // and by code.
  await page.goto(`/admin/loyalty?q=${encodeURIComponent(jane.email)}`);
  const janeOnLoyalty = onScreen(page.locator("#loyalty-clients li", { hasText: jane.email }));
  await janeOnLoyalty.locator("summary").click();
  await expect(janeOnLoyalty).toContainText(/[A-Z]-LR-\d{4}/);
  await expect(janeOnLoyalty).toContainText("Stamps added or removed by staff: +5.");
  expect(await accessibilityProblems(page), "the Loyalty page, by client").toEqual([]);
  await page.getByRole("link", { name: "By code" }).click();
  await expect(onScreen(page.locator("#loyalty-codes tr", { hasText: /[A-Z]-LR-\d{4}/ }))).toContainText("Available");
  expect(await accessibilityProblems(page), "the Loyalty page, by code").toEqual([]);
  await page.goto(janesPage);

  // A stamp cannot be changed without saying why: the browser asks for the reason before anything is sent.
  await byLabel(page, "How many").fill("1");
  await page.getByRole("button", { name: "Change stamps" }).click();
  await expect(onScreen(page.locator("#stamp-reason:invalid"))).toHaveCount(1);

  // The free hour that was handed out once too often is cancelled, with a reason, and then given back.
  const spare = rewards.locator("li.reward", { hasText: freeHourCodes[2] });
  await byLabel(spare, "Reason for canceling").fill("Handed out once too often");
  await spare.getByRole("button", { name: "Cancel this reward" }).click();
  await expect(byText(page, `Reward ${freeHourCodes[2]} cancelled. It can no longer be used, and the customer sees it as Canceled.`)).toBeVisible();
  await expect(spare).toContainText("Canceled");
  await byLabel(spare, "Reason for restoring").fill("It was the right number after all");
  await spare.getByRole("button", { name: "Restore this reward" }).click();
  await expect(byText(page, `Reward ${freeHourCodes[2]} restored.`)).toBeVisible();
  await expect(spare).toContainText("Available");
  await expect(rewards).toContainText(`${freeHourCodes[2]} cancelled by ${FIFTH_OWNER}. Handed out once too often`);
  await expect(rewards).toContainText(`${freeHourCodes[2]} restored by ${FIFTH_OWNER}. It was the right number after all`);

  // From an appointment, the client's name leads to this page.
  await onScreen(page.locator("#appointments")).getByRole("link").first().click();
  await expect(page.getByRole("heading", { name: "Jane Smith", level: 1 })).toBeVisible();
  await followLink(page, onScreen(page.locator(".detail-list")).getByRole("link", { name: "Jane Smith" }));
  await expect(page).toHaveURL(new RegExp(`/admin/customers/${encodeURIComponent(jane.email).replace(/[.]/g, "\\.")}`));

  // Loyalty switched off and on again starts every client's stamps over, and the free hours they hold stay valid
  // (the owner's answer of 2026-11-17). The fee for a further reschedule is on the same page, in dollars.
  await page.goto("/admin/settings");
  await expect(byLabel(page, "Fee for each extra reschedule ($)")).toHaveValue("20");
  // How long the copies of emails and the sign-in records are kept (the owner's answer of 2026-11-21).
  await expect(byLabel(page, "Keep email and sign-in history (years)")).toHaveValue("5");
  const loyaltySwitch = page.getByRole("checkbox", { name: /Turn on the loyalty program/ });
  await expect(loyaltySwitch).toBeChecked();
  // The page settled before the box is changed: a press on a form not yet started, or one the development server
  // reloads while compiling, loses the save's message ("Settings saved." not shown once on master, 2026-11-30).
  await requestsSettled(page);
  await loyaltySwitch.uncheck();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(byText(page, "Settings saved.")).toBeVisible();
  await page.goto(janesPage);
  await expect(onScreen(page.locator("#loyalty"))).toContainText("Loyalty is turned off in Settings, so stamps aren't counted and can't be changed.");
  await page.goto("/admin/settings");
  await expect(loyaltySwitch).not.toBeChecked();
  await expect(byText(page, /Stamps count from/)).toHaveCount(0);
  await requestsSettled(page);
  await loyaltySwitch.check();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(byText(page, "Settings saved.")).toBeVisible();
  await expect(byText(page, /Free hours already\s+sent stay valid\. Stamps count from \w+, \w+ \d+, \d{4}, \d+:\d\d [AP]M\./)).toBeVisible();
  await expect(byLabel(page, "Fee for each extra reschedule ($)")).toHaveValue("20");
  // Saved, not only said: the box is still ticked when the page is read again.
  await page.reload();
  await expect(loyaltySwitch).toBeChecked();
  await page.goto(janesPage);
  const loyalty = onScreen(page.locator("#loyalty"));
  await expect(loyalty).toContainText("when loyalty was turned back on");
  await expect(loyalty.locator(".stamp-facts div", { hasText: "Stamps in all" })).toContainText("0");
  // The five stamps added before are still on record, marked as not counted, and her free hours are as they were.
  await expect(loyalty).toContainText("Five visits on the old booking system (Before loyalty was turned back on: not counted.)");
  await expect(rewards.locator("li.reward")).toHaveCount(4);
  await expect(rewards.locator("li.reward", { hasText: /[A-Z]-LR-\d{4}/ })).toContainText("Available");

  // Who opened her records, for the owners (question 27): this page, once however often it was opened since, and the
  // file of the year downloaded above.
  const log = onScreen(page.locator("#access-log"));
  await expect(log).toContainText("Only owners see this list.");
  await expect(log.locator("li", { hasText: `opened the receipts of ${year}.` })).toHaveCount(1);
  await expect(log.locator("li", { hasText: "opened this page." })).toHaveCount(1);
  await expect(log.locator("li").first()).toContainText("(Owner");
});

test("a Studio Attendant runs the calendar and looks clients up, and a Photographer sets the photographer's time too", async ({ page, browser }) => {
  // The owners add an attendant and a photographer. (The second sign-in code of the fifth owner.)
  await signIn(page, FIFTH_OWNER, "/admin/staff");
  await byLabel(page, "Email").fill(MANAGER);
  await byLabel(page, "Name").fill("Mia");
  await onScreen(page.locator("#staff-level")).selectOption({ label: "Studio Attendant" });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(byText(page, "Added as Studio Attendant. They can sign in at /account with their email address.")).toBeVisible();
  await byLabel(page, "Email").fill(PHOTOGRAPHER);
  await byLabel(page, "Name").fill("Pat");
  await onScreen(page.locator("#staff-level")).selectOption({ label: "Photographer" });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(byText(page, "Added as Photographer. They can sign in at /account with their email address.")).toBeVisible();
  const mia = onScreen(page.locator(".admin-card", { hasText: MANAGER }));
  await expect(mia).toContainText("Studio Attendant");
  await expect(onScreen(page.locator(".admin-card", { hasText: PHOTOGRAPHER }))).toContainText("Photographer");
  await shot(page, "20c-admin-staff-levels");
  await page.goto("/account");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL((url) => url.pathname === "/");

  // The manager signs in. Her menu is the pages she can open, and no more.
  await signIn(page, MANAGER);
  await page.getByRole("link", { name: "Studio calendar" }).click();
  await expect(page.getByRole("heading", { name: "Calendar", exact: true })).toBeVisible();
  await expect(onScreen(page.locator(".admin-nav"))).toHaveText("TodayCalendarDay sheetBookings & clientsWaitlistLoyaltyCustomersScheduleAvailability & Blocked TimeStaff ScheduleEquipment calendar");

  // She sees a day nobody assigned to her, with the client's contact details, and no price.
  await page.goto(`/admin/calendar?view=day&date=${NEAR}`);
  await page.getByRole("link", { name: /Jane Smith/ }).click();
  // Without prices at her level, the pop-up says so; its Edit leads to the appointment's page.
  const janes = page.getByRole("dialog", { name: /Jane Smith/ });
  await expect(janes).toContainText("You don’t have access to prices and payments.");
  // What the client signed is behind its button (item 9 of the Website Fixes of 2026-11-30), so the pop-up names no
  // price at all.
  await expect(janes.getByRole("link", { name: "View Signed Agreements" })).toBeVisible();
  const janesWords = (await janes.textContent()) ?? "";
  expect(janesWords).toContain("Jane Smith");
  expect(janesWords).not.toContain("$");
  await janes.getByRole("link", { name: "Edit", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Jane Smith", level: 1 })).toBeVisible();
  const appointment = onScreen(page.locator(".admin-main"));
  await expect(appointment).toContainText(jane.email);
  expect(await appointment.innerText()).not.toContain("$");
  await expect(page.getByRole("button", { name: "Reschedule Pending", exact: true })).toBeEnabled();

  // The client's name leads to their page: appointments, stamps and rewards, and nothing about money.
  await onScreen(page.locator(".detail-list")).getByRole("link", { name: "Jane Smith" }).click();
  await expect(onScreen(page.locator("#appointments"))).toContainText("Released for rescheduling");
  await expect(onScreen(page.locator("#rewards li.reward"))).toHaveCount(4);
  await expect(page.locator("#payments")).toHaveCount(0);
  expect(await onScreen(page.locator(".admin-main")).innerText()).not.toContain("$");
  await expect(page.getByRole("button", { name: "Change stamps" })).toHaveCount(0); // not switched on for managers
  // Her visit is in the access log; the log itself is the owners'.
  await expect(page.locator("#access-log")).toHaveCount(0);

  // She can block time in a studio, and cannot touch opening hours.
  await (await menuLink(page, "Availability & Blocked Time")).click();
  await expect(page.getByRole("heading", { name: "Availability & Blocked Time", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Block", exact: true })).toBeVisible();
  await expect(byText(page, /opening hours/)).toHaveCount(0);

  // What the owners keep, and what they have not switched on for managers, cannot be found.
  for (const path of ["/admin/bookings", "/admin/prices", "/admin/studios", "/admin/equipment", "/admin/staff", "/admin/codes", "/admin/settings", "/admin/photography", "/admin/content"]) {
    await openNotFound(page, path);
    await expect(byText(page, "Studio Admin")).toHaveCount(0);
  }
  // The admin's own address leads an attendant to the calendar, not to "not found" (the owners' decision of 2026-11-27).
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/calendar$/);
  await expect(page.getByRole("heading", { name: "Calendar", level: 1 })).toBeVisible();
  const janesPage = `/admin/customers/${encodeURIComponent(jane.email)}`;
  expect((await page.request.get(`${janesPage}/receipts/year/${todayInStudio().slice(0, 4)}/pdf`)).status()).toBe(404);

  // The photographer has the same menu, and Photography: the photographer's hours, days off and blocked time, without
  // the sessions on sale. Content Creation stays the owners'.
  const photographerContext = await browser.newContext();
  const pat = await photographerContext.newPage();
  await signIn(pat, PHOTOGRAPHER, "/admin/calendar");
  await expect(onScreen(pat.locator(".admin-nav"))).toHaveText("TodayCalendarDay sheetBookings & clientsWaitlistLoyaltyCustomersScheduleAvailability & Blocked TimeStaff ScheduleEquipment calendarWhat you offerPhotography");
  await (await menuLink(pat, "Photography")).click();
  await expect(pat.getByRole("heading", { name: "Working hours" })).toBeVisible();
  await expect(pat.getByRole("heading", { name: "Blocked time" })).toBeVisible();
  await expect(pat.getByRole("heading", { name: "Sessions offered" })).toHaveCount(0);
  await openNotFound(pat, "/admin/content");
  await photographerContext.close();
});

test("staff mark the times they can't work, and the owners assign, change and remove shifts (the Staff Schedule)", async ({ page, browser }) => {
  // After the attendant's test: Mia is an attendant, Pat a photographer.
  const day = dateAhead(12);
  const month = day.slice(0, 7);
  const cell = (on: typeof page) => on.locator(`.sched-month td:has(input[value="${day}"])`);

  // Mia marks two hours of a day as unavailable, with a note. She has no shifts to assign.
  await signIn(page, MANAGER, `/admin/schedule?month=${month}`);
  await expect(page.getByRole("heading", { name: "Staff Schedule", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Assign shift" })).toHaveCount(0);
  await page.locator(`input[type="checkbox"][name="day"][value="${day}"]`).check();
  await page.getByLabel("All day").uncheck();
  await page.locator("#off-start").fill("10:00");
  await page.locator("#off-end").fill("12:00");
  await page.locator("#off-note").fill("Dentist");
  await page.getByRole("button", { name: "Mark unavailable" }).click();
  await expect(byText(page, "Marked unavailable: 1 day.")).toBeVisible();
  await expect(onScreen(page.locator("#unavailable"))).toContainText(`${longDateLabel(day)}, 10:00 am - 12:00 pm · Dentist`);
  await expect(cell(page)).toContainText("off 10:00 am");
  expect(await accessibilityProblems(page), "the Staff Schedule of an attendant").toEqual([]);

  // The owner sees her there, and assigns shifts to Pat and to Mia; Mia's clashes with the time she marked.
  const ownerContext = await browser.newContext();
  const owner = await ownerContext.newPage();
  await signIn(owner, SCHEDULE_OWNER, `/admin/schedule?month=${month}`);
  await expect(cell(owner)).toContainText("Mia: unavailable 10:00 am - 12:00 pm. Dentist");
  await owner.locator(`input[type="checkbox"][name="day"][value="${day}"]`).check();
  await owner.locator("#shift-for").selectOption({ label: "Pat" });
  await owner.locator("#shift-start").fill("09:00");
  await owner.locator("#shift-end").fill("17:00");
  await owner.getByRole("button", { name: "Assign shift" }).click();
  await expect(byText(owner, "Shifts assigned: 1.")).toBeVisible();
  await owner.locator(`input[type="checkbox"][name="day"][value="${day}"]`).check();
  await owner.locator("#shift-for").selectOption({ label: "Mia" });
  await owner.getByRole("button", { name: "Assign shift" }).click();
  await expect(byText(owner, /Shifts assigned: 1\. Mia marked this time as unavailable/)).toBeVisible();
  await expect(cell(owner)).toContainText("Pat: shift 9:00 am - 5:00 pm");
  expect(await accessibilityProblems(owner), "the Staff Schedule of an owner").toEqual([]);

  // Only Pat's, then Pat's shift ends earlier, and Mia's is removed.
  await owner.getByRole("navigation", { name: "Show one person" }).getByRole("link", { name: "Pat", exact: true }).click();
  await expect(cell(owner)).not.toContainText("Mia");
  const shifts = onScreen(owner.locator("#shifts"));
  await shifts.getByText("Edit", { exact: true }).click();
  await shifts.locator('input[name="shiftEnd"]').fill("15:00");
  await shifts.getByRole("button", { name: "Save" }).click();
  await expect(byText(owner, "Shift changed.")).toBeVisible();
  await expect(cell(owner)).toContainText("Pat: shift 9:00 am - 3:00 pm");
  await owner.getByRole("navigation", { name: "Show one person" }).getByRole("link", { name: "Everyone" }).click();
  await owner.getByRole("button", { name: `Remove the shift of Mia on ${longDateLabel(day)}` }).click();
  await expect(byText(owner, "Shift removed.")).toBeVisible();
  await expect(cell(owner)).not.toContainText("Mia: shift");

  // Pat sees the shift, and only her own schedule, until the owner lets her manage it: one person at a time, on the
  // Staff page (the owners' answers of 2026-12-08, 19; question 179).
  const patContext = await browser.newContext();
  const pat = await patContext.newPage();
  await signIn(pat, PHOTOGRAPHER, "/admin/schedule");
  await expect(onScreen(pat.locator("#shifts"))).toContainText(`${longDateLabel(day)}, 9:00 am - 3:00 pm`);
  await expect(pat.getByRole("button", { name: "Assign shift" })).toHaveCount(0);
  await owner.goto("/admin/staff");
  const patCard = owner.locator(".admin-card", { hasText: PHOTOGRAPHER });
  await patCard.getByLabel(/Manages the Staff Schedule/).check();
  await patCard.getByRole("button", { name: /^Save who manages the Staff Schedule/ }).click();
  await expect(byText(owner, "Saved. They can now manage the Staff Schedule.")).toBeVisible();
  await expect(owner.locator(".admin-card", { hasText: PHOTOGRAPHER }).getByLabel(/Manages the Staff Schedule/)).toBeChecked();
  // The day's own month: late in a month it is the next one, which the page does not open on by itself.
  await pat.goto(`/admin/schedule?month=${month}`);
  await expect(pat.getByRole("button", { name: "Assign shift" })).toBeVisible();
  await expect(cell(pat)).toContainText("Mia");
  // And back: the next tests expect her as she was.
  await owner.locator(".admin-card", { hasText: PHOTOGRAPHER }).getByLabel(/Manages the Staff Schedule/).uncheck();
  await owner.locator(".admin-card", { hasText: PHOTOGRAPHER }).getByRole("button", { name: /^Save who manages the Staff Schedule/ }).click();
  await expect(byText(owner, "Saved. They now see only their own schedule.")).toBeVisible();
  await ownerContext.close();
  await patContext.close();
});

test("a client without a photographer books a session, and the photographer cannot be booked twice", async ({ page }) => {
  // The third and last sign-in code of this address. Create a discount for sessions only, named by the owner: the
  // site keeps it in capitals, as it reads what a client types.
  await signIn(page, THIRD_OWNER, "/admin/codes");
  await byLabel(page, "Kind").selectOption({ label: "Percent off a session (photography or content creation)" });
  await byLabel(page, "Percent off (1 to 100)").fill("20");
  await byLabel(page, "Code (optional)").fill("photo-twenty");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  const discountCode = "PHOTO-TWENTY";
  await expect(byText(page, `Code created: ${discountCode}`)).toBeVisible();
  await expect(page.getByRole("row", { name: new RegExp(discountCode) })).toContainText("Photography and content creation sessions");

  // The way in is on the studio booking page.
  await page.goto("/book");
  const callout = page.getByRole("complementary", { name: "Don’t have a photographer?" });
  await expect(callout).toContainText(
    "No problem! You can book a professional photoshoot with our in-house photographer, including studio rental.",
  );
  // On a computer it stands to the right of the steps and stays in view while the page scrolls (question 182).
  await expect(callout).toBeInViewport();
  const steps = (await page.locator(".wizard-container").first().boundingBox())!;
  expect((await callout.boundingBox())!.x, "the callout beside the steps").toBeGreaterThan(steps.x + steps.width);
  await page.mouse.wheel(0, 600);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
  await expect(callout).toBeInViewport({ ratio: 1 });
  await callout.getByRole("link", { name: "Book a Photographer" }).click();
  await expect(page.getByRole("heading", { name: "Book a Photographer" })).toBeVisible();

  // A session in Studio Blanche: its length, its price and what it includes. The card is the control: no bare radio
  // button is drawn beside it, and the card says which studio is chosen.
  const blancheCard = onScreen(page.locator("label.studio-option", { hasText: "Studio Blanche" }));
  await expect(blancheCard.getByRole("radio")).toHaveCSS("opacity", "0");
  await pickStudio(page, "Studio Blanche");
  await expect(blancheCard.getByRole("radio")).toBeChecked();
  await next(page);
  await byLabel(page, "Date").fill(PHOTO_DAY);
  const oneHour = page.getByRole("button", { name: /1 hour · \$375/ });
  await expect(oneHour).toContainText("Studio included. 1-2 outfits, 20 edited images.");
  await oneHour.click();
  await page.getByRole("button", { name: "10:00 AM", exact: true }).click();
  await next(page);
  await fillDetails(page, jane);
  // Typed as a client might.
  await byLabel(page, "Have a code?").fill("Photo-Twenty");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(byText(page, `Code ${discountCode} (20% off session)`)).toBeVisible();
  await agreeToPolicies(page);
  // A session has the studio's photographer: it is not told that it has none, and it initials its own refund window.
  await expect(page.getByRole("checkbox", { name: /renting studio space only/ })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: /^I understand that if I cancel less than .+ before my session, my payment is not refunded\.$/ })).toBeChecked();
  await expect(page.locator(".initials-item input")).toHaveCount(6);
  await next(page);
  await expect(byText(page, /Photography session, Studio Blanche, 1 hour/)).toBeVisible();
  await expect(totalRow(page)).toContainText("$300");
  await shot(page, "21-photography-pay");
  const janesSession = await confirmAndGetRef(page, "Confirm & pay $300");
  await expect(byText(page, /With our in-house photographer, studio included/)).toBeVisible();
  const mail = await latestEmail(page, "booking_confirmation", jane.email);
  expect(mail.body).toContain("Photography session with our in-house photographer, studio included: 1-2 outfits, 20 edited images.");

  // The photographer is taken from 10:00 to 11:00 and for 15 minutes after, whatever the studio.
  await page.goto("/book/photography");
  await pickStudio(page, "Studio Paris");
  await next(page);
  await byLabel(page, "Date").fill(PHOTO_DAY);
  await page.getByRole("button", { name: /1 hour · \$315/ }).click();
  await expect(page.getByRole("button", { name: "11:15 AM", exact: true })).toBeVisible();
  for (const taken of ["9:15 AM", "10:00 AM", "11:00 AM"]) {
    await expect(page.getByRole("button", { name: taken, exact: true })).toHaveCount(0);
  }

  // Studio Paris itself is free at 10:00, for someone who brings their own photographer.
  await page.goto("/book");
  await pickStudio(page, "Studio Paris");
  await next(page);
  await byLabel(page, "Date").fill(PHOTO_DAY);
  await page.getByRole("button", { name: "1 hr", exact: true }).click();
  await expect(page.getByRole("button", { name: "10:00 AM", exact: true })).toBeVisible();

  // The owners block the photographer's afternoon.
  await page.goto("/admin/photography");
  const hoursOff = page.getByRole("form", { name: "Some hours of one day" });
  await byLabel(hoursOff, "Date").fill(PHOTO_DAY);
  await byLabel(hoursOff, "From").fill("13:00");
  await byLabel(hoursOff, "To").fill("16:00");
  await byLabel(hoursOff, "Note").fill("Wedding");
  await hoursOff.getByRole("button", { name: "Block", exact: true }).click();
  await expect(byText(page, "Time blocked. No session can be booked in it.")).toBeVisible();
  await expect(page.getByRole("row", { name: /Wedding/ })).toContainText("1:00 PM");

  // And two whole days off after it (the owner's answer of 2026-11-23): the photographer blacks out days completely.
  const [offFrom, offTo] = [addDays(PHOTO_DAY, 1), addDays(PHOTO_DAY, 2)];
  const daysOff = page.getByRole("form", { name: "Whole days off" });
  await byLabel(daysOff, "First day off").fill(offFrom);
  await byLabel(daysOff, "Last day off (empty for one day)").fill(offTo);
  await byLabel(daysOff, "Note").fill("Holiday");
  await daysOff.getByRole("button", { name: "Block whole days" }).click();
  await expect(byText(page, `The photographer is off on ${longDateLabel(offFrom)} to ${longDateLabel(offTo)}: no session can be booked then.`)).toBeVisible();
  await expect(page.getByRole("row", { name: /Holiday/ })).toContainText(`Whole days: ${longDateLabel(offFrom)} to ${longDateLabel(offTo)}`);
  // Not over Jane's session: it is named, and nothing is blocked.
  await byLabel(daysOff, "First day off").fill(PHOTO_DAY);
  await daysOff.getByRole("button", { name: "Block whole days" }).click();
  await expect(byText(page, new RegExp(`^The photographer has a session on those days: ${janesSession} \\(Jane Smith, .*\\)\\. Move or cancel it first, or leave that day out\\.$`))).toBeVisible();
  await expect(page.getByRole("row", { name: /Whole day: / })).toHaveCount(0);
  await shot(page, "22-admin-photography");
  expect(await accessibilityProblems(page), "the photographer's blocked time").toEqual([]);

  // The session is on the calendar, marked as photography.
  await page.goto(`/admin/calendar?view=day&date=${PHOTO_DAY}`);
  await expect(page.getByRole("link", { name: /Jane Smith/ })).toContainText("Photography");

  // The blocked afternoon is gone from the sessions on offer, in a studio that is itself free all day.
  await page.goto("/book/photography");
  await pickStudio(page, "Studio Dayglow");
  await next(page);
  await byLabel(page, "Date").fill(PHOTO_DAY);
  await page.getByRole("button", { name: /1 hour · \$315/ }).click();
  await expect(page.getByRole("button", { name: "11:45 AM", exact: true })).toBeVisible();
  for (const blocked of ["1:00 PM", "2:30 PM", "3:45 PM"]) {
    await expect(page.getByRole("button", { name: blocked, exact: true })).toHaveCount(0);
  }
  await expect(page.getByRole("button", { name: "4:00 PM", exact: true })).toBeVisible();

  // The days off are muted in the month calendar of sessions, on the same step as the times; the day after them can be
  // chosen.
  const monthOf = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const title = onScreen(page.locator(".month-cal-title"));
  for (const [day, free] of [[offFrom, false], [offTo, false], [addDays(offTo, 1), true]] as const) {
    if ((await title.innerText()) !== monthOf(day)) await page.getByRole("button", { name: "Following month" }).click();
    await expect(title).toHaveText(monthOf(day));
    await expect(onScreen(page.locator(".month-cal"))).toHaveAttribute("aria-busy", "false");
    const button = page.getByRole("button", { name: free ? longDateLabel(day) : `${longDateLabel(day)}, not available`, exact: true });
    await expect(button).toBeVisible();
    if (free) await expect(button).toBeEnabled();
    else await expect(button).toBeDisabled();
  }
});

// Content creation is a test of its own (the test audit of 2026-11-30, item 5): it only borrows the photographer's
// first day off, set by the test before.
test("the owners put a content creation session on sale, and a client books it on a day the photographer is off", async ({ page }) => {
  const offFrom = addDays(PHOTO_DAY, 1);
  await signIn(page, THIRD_OWNER, "/admin/content");
  // Content Creation (the owner's answer of 2026-11-23, question 69): nothing of it is offered until the owners put a
  // session on sale, under Admin → Content Creation.
  await page.goto("/book");
  await expect(page.getByRole("complementary", { name: "Want reels or stories made for you?" })).toHaveCount(0);
  await page.goto("/admin/content");
  await expect(page.locator("#sessions-on-sale")).toContainText("No content creation session is offered yet");
  const sale = page.getByRole("form", { name: "Add a session" });
  await byLabel(sale, "Studio").selectOption({ label: "Studio Paris" });
  await byLabel(sale, "Length").selectOption("60");
  await byLabel(sale, "Price ($)").fill("150");
  await byLabel(sale, "Includes").fill("3 reels and 5 stories");
  await sale.getByRole("button", { name: "Add session" }).click();
  await expect(byText(page, "Session put on sale. Clients can book it on /book/content now.")).toBeVisible();
  expect(await accessibilityProblems(page), "Admin → Content Creation").toEqual([]);

  // A client books one on its own page, on a day the photographer is off: the content creator is not.
  await page.goto("/book");
  await page.getByRole("complementary", { name: "Want reels or stories made for you?" }).getByRole("link", { name: "Book Content Creation" }).click();
  await expect(page.getByRole("heading", { name: "Book Content Creation" })).toBeVisible();
  await pickStudio(page, "Studio Paris");
  await next(page);
  await byLabel(page, "Date").fill(offFrom);
  await page.getByRole("button", { name: /1 hour · \$150/ }).click();
  await page.getByRole("button", { name: "10:00 AM", exact: true }).click();
  await next(page);
  await fillDetails(page, jane);
  await agreeToPolicies(page);
  await next(page);
  await expect(byText(page, /Content creation session, Studio Paris/)).toBeVisible();
  await expect(totalRow(page)).toContainText("$150");
  await confirmAndGetRef(page, "Confirm & pay $150");
  await expect(byText(page, /With our in-house content creator, studio included/)).toBeVisible();
  const contentMail = await latestEmail(page, "booking_confirmation", jane.email);
  expect(contentMail.body).toContain("Content creation session with our in-house content creator, studio included: 3 reels and 5 stories.");
  expect(contentMail.body).not.toContain("edited images");

  // On the calendar, marked as content creation.
  await page.goto(`/admin/calendar?view=day&date=${offFrom}`);
  await expect(page.getByRole("link", { name: /Jane Smith/ })).toContainText("Content Creation");
});

test("a booking whose answer is lost on the way is found when the customer presses again, and is charged once", async ({ page }) => {
  const lena = { name: "Lena Lost", email: "lena.lost@example.com", phone: "407-555-0166" };
  await bookStudioFirstToPayment(page, { studios: ["Studio Paris"], date: LOST_DAY, duration: "1 hr", time: "10:00 AM", customer: lena });
  // The booking reaches the server, which makes it and charges the card; its answer never reaches the phone.
  let lost = false;
  await page.route("**/api/bookings", async (route) => {
    if (lost) return route.continue();
    lost = true;
    await route.fetch();
    await route.abort("connectionreset");
  });
  await page.getByRole("button", { name: "Confirm & pay $68" }).click();
  await expect(onScreen(page.locator(".flash-error"))).toContainText("we cannot tell whether your booking went through");

  // Pressed again, the same attempt: the customer is taken to the booking that was made.
  const ref = await confirmAndGetRef(page, "Confirm & pay $68");
  await expect(totalRow(page)).toContainText("$68");
  // One booking, one confirmation, one charge.
  const outbox = await page.context().newPage();
  await outbox.goto("/dev/outbox");
  const confirmations = outbox.locator(".admin-card", { hasText: `To ${lena.email} · booking_confirmation` });
  await expect(confirmations).toHaveCount(1);
  await expect(confirmations).toContainText(ref);
  await outbox.close();
});

test("a refund the card processor refuses is shown to the owner, who records it once it is made by hand in Square", async ({ page }) => {
  const rita = { name: "Rita Refused", email: "rita.refused@example.com", phone: "407-555-0177" };
  await bookStudioFirstToPayment(page, { studios: ["Studio Paris"], date: REFUSED_DAY, duration: "1 hr", time: "10:00 AM", customer: rita });
  // Paid with a pretend card whose refunds are all refused (the pretend processor's MOCK_TOKEN_REFUNDS_REFUSED).
  await page.route("**/api/bookings", (route) =>
    route.continue({ postData: JSON.stringify({ ...route.request().postDataJSON(), paymentToken: "mock-card-refunds-refused" }) }),
  );
  const ref = await confirmAndGetRef(page, "Confirm & pay $68");
  await page.unroute("**/api/bookings");

  // The fifth owner's third sign-in code. A refund of $20 for goodwill: the processor refuses it.
  await signIn(page, FIFTH_OWNER, `/admin/bookings?from=${REFUSED_DAY}&to=${REFUSED_DAY}`);
  const row = page.getByRole("row", { name: /Rita Refused/ });
  await row.getByText("Refund", { exact: true }).click();
  await byLabel(row, "Amount ($)").fill("20");
  await byLabel(row, "Reason").fill("Goodwill");
  await row.getByRole("button", { name: "Send refund" }).click();
  await expect(byText(page, "$20 refund recorded; it has not gone through yet and will be retried.")).toBeVisible();

  // The overview shows it first, with Square's reason. Once the owner has refunded it in Square, they record it there.
  await page.goto("/admin");
  const problem = onScreen(page.locator("#refunds-processing")).getByRole("row", { name: new RegExp(ref) });
  await expect(problem).toContainText("Failed");
  await expect(problem).toContainText("The card account is closed (test mode).");
  expect(await accessibilityProblems(page), "the overview with a refund that failed").toEqual([]);
  await problem.getByText("Refunded it in Square", { exact: true }).click();
  await problem.getByRole("button", { name: "Yes, I refunded $20 in Square" }).click();
  await expect(byText(page, "Recorded: the refund was made in Square. The site no longer tries to make it.")).toBeVisible();
  await expect(onScreen(page.locator("#refunds-processing"))).toHaveCount(0);
  // The booking's history says who recorded it.
  await page.goto(`/admin/appointments/${ref}`);
  await expect(byText(page, "A refund of $20 that the site could not make was made by hand in Square")).toBeVisible();
});

test("the studio moves a Saturday booking to a weekday, which costs less, and the owner refunds the difference to the card", async ({ page }) => {
  const wes = { name: "Wes Weekend", email: "wes.weekend@example.com", phone: "407-555-0188" };
  // Paris for an hour on a Saturday: $72 (a weekday hour is $68).
  await bookStudioFirstToPayment(page, { studios: ["Studio Paris"], date: REPRICE_SATURDAY, duration: "1 hr", time: "10:00 AM", customer: wes });
  const ref = await confirmAndGetRef(page, "Confirm & pay $72");
  const clientPage = page.url();

  // The owner chooses a weekday: before moving, the page says what the price becomes.
  await signIn(page, PRICES_OWNER, `/admin/appointments/${ref}`);
  await byLabel(page, "New date").fill(REPRICE_WEEKDAY);
  await page.getByRole("button", { name: "Show free times" }).click();
  await expect(
    byText(page, /is priced as a weekday: the booking’s total becomes \$68 instead of \$72\. The client will then have paid \$4 more than its price: it is theirs, to refund\./),
  ).toBeVisible();
  await page.getByLabel(/Free start times on/).selectOption({ label: "10:00 AM - 11:00 AM" });
  // One way to move (the owners' Website Fixes of 2026-11-30, item 24): no "Who asked for this move?"; the form says
  // what the move does by the terms, and an administrator can let it off.
  await expect(page.getByRole("group", { name: "Who asked for this move?" })).toHaveCount(0);
  await expect(onScreen(page.locator(".move-terms"))).toContainText("It counts as the client's reschedule, their free one");
  expect(await accessibilityProblems(page), "the move form").toEqual([]);
  await page.getByRole("checkbox", { name: /^Don’t count this move/ }).check();
  await page.getByRole("button", { name: "Move booking" }).click();
  await expect(byText(page, /Moved to .* The client has been emailed\./)).toBeVisible();

  // The owners are told of the refund this promises, and the Overview lists it until it is made.
  const told = await latestEmail(page, "owner_refund_owed", OWNER);
  expect(told.subject).toBe(`ACTION NEEDED: $4 to refund for ${ref}`);
  expect(told.body).toContain(`${PRICES_OWNER} moved booking ${ref} from `);
  expect(told.body).toContain(`/admin/appointments/${ref}`);
  await page.goto("/admin");
  const toMake = onScreen(page.locator("#refunds-action-required"));
  await expect(toMake.getByRole("row", { name: new RegExp(ref) })).toContainText("$4");
  expect(await accessibilityProblems(page), "the Overview, with a refund to make").toEqual([]);
  await toMake.getByRole("link", { name: ref }).click();
  await expect(page.getByRole("heading", { name: wes.name, level: 1 })).toBeVisible();

  // The payment card: what was paid, nothing owed, and the $4 paid beyond the new price. No receipt link in test mode.
  const facts = onScreen(page.locator(".payment-facts"));
  await expect(facts.locator("div", { hasText: "Paid" })).toContainText("$72");
  await expect(facts.locator("div", { hasText: "Outstanding balance" })).toContainText("None");
  await expect(facts.locator("div", { hasText: "Remaining credit" })).toContainText("$4");
  await expect(totalRow(page)).toContainText("To be refunded");
  await expect(page.getByRole("link", { name: "Receipt in Square" })).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Rescheduled/ })).toContainText("Priced as a weekday: $68 instead of $72");
  expect((await latestEmail(page, "booking_moved", wes.email)).body).toContain(
    "Its new day is priced as a weekday, so its total is now $68 instead of $72.\nYou have paid $4 more than that: we will refund it to you.",
  );
  expect(await accessibilityProblems(page), "an appointment with credit left").toEqual([]);
  await shot(page, "17g-appointment-credit-left");

  // The client's page says so too.
  await page.goto(clientPage);
  await expect(totalRow(page)).toContainText("To be refunded");
  await expect(totalRow(page)).toContainText("$4");

  // The studio agrees: the owner refunds it to the card.
  await page.goto(`/admin/appointments/${ref}`);
  await expect(byLabel(page, "Refund to the card ($)")).toHaveValue("4");
  await page.getByRole("button", { name: "Refund to the card" }).click();
  await expect(byText(page, "$4 refunded to the card.")).toBeVisible();
  await expect(onScreen(page.locator(".payment-facts")).locator("div", { hasText: "Remaining credit" })).toContainText("None");
  await expect(onScreen(page.locator(".payment-facts")).locator("div", { hasText: "Paid" })).toContainText("$68 after $4 refunded");
  await expect(page.getByRole("heading", { name: "Refund the remaining credit" })).toHaveCount(0);
  // Refunded, it has left the Overview's list.
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();
  await expect(page.locator("#refunds-action-required").getByRole("link", { name: ref })).toHaveCount(0);
  await page.goto(`/admin/appointments/${ref}`);
  // The summary says what was paid, what was refunded and what that leaves (the owners' payment summary of
  // 2026-11-20), here and on the client's page.
  for (const where of [null, clientPage]) {
    if (where) await page.goto(where);
    await expect(onScreen(page.locator(".price-row", { hasText: "Charged to card" }))).toContainText("$72");
    await expect(onScreen(page.locator(".price-row", { hasText: "Refunded" }))).toContainText("-$4");
    await expect(totalRow(page)).toContainText("Paid, less refunds");
    await expect(totalRow(page)).toContainText("$68");
  }
  await page.goto(`/admin/appointments/${ref}`);

  // Moved back to the Saturday, it owes again the $4 that was refunded (the tester's finding of 2026-11-18), and the
  // card says why, not that the card was never charged.
  await byLabel(page, "New date").fill(REPRICE_SATURDAY);
  await page.getByRole("button", { name: "Show free times" }).click();
  await expect(byText(page, /is priced as a weekend day: the booking’s total becomes \$72 instead of \$68\. The client will then owe \$4\./)).toBeVisible();
  await page.getByLabel(/Free start times on/).selectOption({ label: "10:00 AM - 11:00 AM" });
  await page.getByRole("checkbox", { name: /^Don’t count this move/ }).check();
  await page.getByRole("button", { name: "Move booking" }).click();
  await expect(byText(page, /Moved to .* The client has been emailed\./)).toBeVisible();
  await expect(onScreen(page.locator(".payment-facts")).locator("div", { hasText: "Outstanding balance" })).toContainText("$4");
  await expect(byText(page, /The price went up after payment \(moved to a more expensive day, or changed to cost more, such as equipment added\)\. Collect the difference in the studio/)).toBeVisible();
  expect((await latestEmail(page, "booking_moved", wes.email)).body).toContain("Still to pay: $4, at the studio or with a payment link we email you.");

  // The studio's moves cost the client nothing and used up nothing. Now he asks for another time himself: his free move,
  // made for him (the owners' decision of 2026-11-27).
  const moveTo = async (time: string) => {
    await byLabel(page, "New date").fill(REPRICE_SATURDAY);
    await page.getByRole("button", { name: "Show free times" }).click();
    await page.getByLabel(/Free start times on/).selectOption({ label: time });
  };
  await moveTo("12:00 PM - 1:00 PM");
  await expect(page.getByRole("checkbox", { name: /No fee this time/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Move booking" }).click();
  await expect(byText(page, /Moved to .* The client has been emailed\.$/)).toBeVisible();
  expect((await latestEmail(page, "booking_moved", wes.email)).body).toContain("To move it again, ask the studio: each further move costs $20.");
  // And once more: it costs him $20, which the form says before it is moved, and an owner could let go.
  await moveTo("2:00 PM - 3:00 PM");
  await expect(onScreen(page.locator(".move-terms"))).toContainText(
    "They have used their free move, so this one costs them $20: it is added to what the booking owes, to take at the studio or through a payment link.",
  );
  await expect(page.getByRole("checkbox", { name: /No fee this time/ })).not.toBeChecked();
  await page.getByRole("button", { name: "Move booking" }).click();
  await expect(byText(page, /Moved to .* The client has been emailed\. \$20 was added for this move, to pay at the studio or through a payment link\./)).toBeVisible();
  await expect(onScreen(page.locator("#charges"))).toContainText("Reschedule fee");
  await expect(onScreen(page.locator(".payment-facts")).locator("div", { hasText: "Outstanding balance" })).toContainText("$24");
  expect((await latestEmail(page, "booking_moved", wes.email)).body).toContain(
    "This move costs $20: under the rental terms, each move after the free one does.\nStill to pay: $24, at the studio or with a payment link we email you.",
  );
  expect(await accessibilityProblems(page), "an appointment with a reschedule fee").toEqual([]);
  // His own page shows the fee, and says who moves the booking from now on.
  await page.goto(clientPage);
  await expect(onScreen(page.locator(".price-row", { hasText: "Reschedule fee" }))).toContainText("$20");
  await expect(onScreen(page.locator(".contact-for-changes"))).toContainText(
    "This booking was already moved, so it cannot be moved again online. The studio can move it for you: each further move costs $20.",
  );
});

test("a client changes their account's email address with a code sent to the new one", async ({ page }) => {
  // Question 27: a client may change their own address. An address that already holds someone's bookings is refused.
  const before = "ruth.old@example.com";
  const after = "ruth.new@example.com";
  await signIn(page, before);
  const card = onScreen(page.locator("#email-address"));
  await expect(card).toContainText(`Your bookings, receipts, stamps and codes are kept under ${before}`);
  await byLabel(card, "New email address").fill(jane.email);
  await card.getByRole("button", { name: "Email a code to the new address" }).click();
  await expect(card.getByRole("alert")).toContainText("We already have bookings or codes under that address.");

  await byLabel(card, "New email address").fill(after);
  await card.getByRole("button", { name: "Email a code to the new address" }).click();
  await expect(card).toContainText(`We sent a 6-digit code to ${after}.`);
  const mail = await latestEmail(page, "email_change_code", after);
  const code = /: (\d{6})$/.exec(mail.subject)?.[1];
  expect(code, mail.subject).toBeTruthy();
  await byLabel(card, `6-digit code sent to ${after}`).fill(code!);
  await card.getByRole("button", { name: "Change my email address" }).click();
  await expect(card.getByRole("status")).toContainText(`Your email address is now ${after}.`);
  await expect(onScreen(page.locator(".account-who"))).toContainText(`Signed in as ${after}`);
  expect((await latestEmail(page, "email_changed", before)).body).toContain(`was changed from ${before} to ${after}`);
});

test("a back arrow at the top left of each subpage goes back to the page before, as it was", async ({ page }) => {
  // The owners' Website Fixes of 2026-11-30, item 12: "a small back arrow in the upper-left corner of each subpage ...
  // return the user to the previous page while preserving any selected filters, calendar dates, or entered information".
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Back", exact: true })).toHaveCount(0); // none on the home page
  await followLink(page, page.locator(".site-nav").getByRole("link", { name: "Rates", exact: true }));
  await followLink(page, page.locator(".site-nav").getByRole("link", { name: "Contact", exact: true }));
  await byLabel(page, "Your name").fill("Back Arrow");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Studio Rates" })).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  // Opened on its own, with no page before it in the tab: to the home page.
  const alone = await (await page.context().browser()!.newContext()).newPage();
  await alone.goto("/faq");
  await alone.getByRole("button", { name: "Back", exact: true }).click();
  await expect(alone).toHaveURL(/\/$/);
  await alone.context().close();

  // The admin: none on the Overview; from a day of the calendar back to the week it came from, its date and filter kept.
  await signIn(page, BACK_OWNER, "/admin");
  await expect(page.getByRole("button", { name: "Back", exact: true })).toHaveCount(0);
  const week = `/admin/calendar?view=week&date=${dateAhead(200)}&studio=paris`;
  await page.goto(week);
  await followLink(page, page.locator(".cal-head a").first());
  await expect(page).toHaveURL(/view=day/);
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page).toHaveURL((url) => `${url.pathname}${url.search}` === week);
});

test("the owners list their equipment beside the paid add-ons, a client reserves some, staff add an add-on from the calendar, and the client signs in person on the iPad", async ({ page }) => {
  // Four features in one client's visit: more than the usual two minutes.
  test.setTimeout(240_000);
  // The owners' Website Fixes of 2026-12-01, items 1, 3 and 5. A client books Studio Paris online, and reserves the
  // projector (the equipment inventory, questions 155 and 156: premium, $10 per appointment, one of it).
  const pia = { name: "Pia Park", email: "pia.e2e@example.com", phone: "407-555-0177" };
  const date = dateAhead(152);
  await bookStudioFirstToPayment(page, { studios: ["Studio Paris"], date, duration: "1 hr", time: "2:00 PM", customer: pia, addons: ["Projector"] });
  await expect(page.locator(".price-summary", { hasText: "Projector" }).last()).toContainText("Projector$10");
  const ref = await confirmAndGetRef(page, /^Confirm & pay/);

  // The inventory: an owner adds a piece of premium equipment, which comes under its category with its details.
  await signIn(page, IPAD_OWNER, "/admin/equipment");
  const added = page.locator("#new-equipment");
  await byLabel(added, "Category").selectOption("premium");
  await byLabel(added, "Brand and model").fill("Godox BD-II");
  await byLabel(added, "Dimensions").fill("21″");
  await byLabel(added, "Heading on the website").fill("Lighting Modifiers");
  await byLabel(added, "Name").fill("Beauty dish");
  await byLabel(added, "Price per appointment ($)").fill("12");
  await byLabel(added, "Description").fill("A white beauty dish for soft, even portrait light.");
  await added.getByRole("button", { name: "Add equipment", exact: true }).click();
  await expect(byText(page, "Added. Choose its picture below.")).toBeVisible();
  const dish = page.locator("#category-premium .prop-card", { hasText: "Beauty dish" });
  await expect(dish).toContainText("$12 per appointment");
  await expect(dish).toContainText("Godox BD-II");
  // Pia's projector is among its upcoming reservations.
  await expect(page.locator("#category-premium .prop-card", { hasText: "Projector" })).toContainText("Pia Park");

  // The equipment calendar of her day: the projector, in Studio Paris, for her appointment.
  await page.goto(`/admin/equipment-calendar?date=${date}`);
  const projector = page.locator("#reserved .equipment-day-item", { hasText: "Projector" });
  await expect(projector).toContainText("Studio Paris");
  await expect(projector).toContainText(`Pia Park (${ref})`);
  await expect(page.locator("#free")).toContainText("Beauty dish");

  // The public page lists it, under Info, by category and heading, with the props and extras after.
  await page.goto("/");
  await openMenuDropdown(page, "Info");
  await followLink(page, page.locator(".site-nav").getByRole("link", { name: "Equipment & Add-ons" }));
  // In the owners' four sections (their requests of 2026-12-08, question 180 in ProjectLibrary.md): the lighting kit
  // that comes with a booking first, then each heading, premium and complimentary together.
  await expect(page.getByRole("heading", { name: "Lighting Included with Your Booking" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Lighting Modifiers" })).toBeVisible();
  await expect(page.locator(".equipment-card", { hasText: "Beauty dish" })).toContainText("$12 / appointment");
  await expect(page.locator(".equipment-card", { hasText: "Beauty dish" })).toContainText("Godox BD-II");
  await expect(page.locator(".equipment-card", { hasText: "Octagonal" })).toContainText("Complimentary");

  // Item 3: an extra guest added to her appointment from the calendar's pop-up, on an iPad held upright.
  await page.setViewportSize({ width: 820, height: 1180 });
  const popup = `/admin/calendar?view=day&date=${date}&open=${ref}`;
  await page.goto(popup);
  const dialog = page.getByRole("dialog", { name: /Pia Park/ });
  await expect(dialog.getByRole("heading", { name: "Change add-ons" })).toBeVisible();
  const addonChoice = dialog.getByLabel("Add-on", { exact: true });
  await addonChoice.selectOption({ label: (await addonChoice.locator("option", { hasText: "Extra guest" }).first().innerText()).trim() });
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(byText(page, /Extra guest added\./)).toBeVisible();
  await expect(page.getByRole("dialog", { name: /Pia Park/ }).locator(".appt-addon-list")).toContainText("Extra guest");

  // Item 5: the client signs in person. One press opens the screen; it covers the website and names her booking.
  await expect(page.getByRole("dialog", { name: /Pia Park/ })).toContainText("Not signed in person yet.");
  await page.getByRole("dialog", { name: /Pia Park/ }).getByRole("button", { name: "Sign Agreement" }).click();
  await page.waitForURL(/\/sign\/[A-Za-z0-9_-]+$/);
  await expect(page.getByRole("heading", { name: "Studio Agreement" })).toBeVisible();
  await expect(byLabel(page, "First name")).toHaveValue("Pia");
  await expect(byLabel(page, "Last name")).toHaveValue("Park");
  await expect(byLabel(page, "Email")).toHaveValue(pia.email);
  await expect(page.locator(".kiosk")).toContainText("Studio Paris, 1 hour");
  // Nothing of the admin is on it.
  await expect(page.locator(".kiosk").getByRole("link")).toHaveCount(0);
  // Signing without initials and a signature is refused, and what she typed stays.
  await page.getByRole("button", { name: "Sign the agreement" }).click();
  await expect(page.locator(".kiosk .flash-error")).toBeVisible();
  await expect(byLabel(page, "First name")).toHaveValue("Pia");
  for (const box of await page.locator(".kiosk .initials-item input[type=checkbox]").all()) await box.check();
  const pad = (await page.locator(".signature-pad-box").boundingBox())!;
  await page.mouse.move(pad.x + 20, pad.y + pad.height * 0.7);
  await page.mouse.down();
  await page.mouse.move(pad.x + pad.width * 0.4, pad.y + pad.height * 0.3, { steps: 8 });
  await page.mouse.move(pad.x + pad.width * 0.8, pad.y + pad.height * 0.6, { steps: 8 });
  await page.mouse.up();
  await expect(byText(page, "Signed.")).toBeVisible();
  await shot(page, "40-sign-in-person");
  await page.getByRole("button", { name: "Sign the agreement" }).click();
  // A neutral screen: no name, no booking.
  await expect(page.getByRole("heading", { name: "Thank you!" })).toBeVisible();
  await expect(page).toHaveURL(/\/sign\/done$/);
  expect(await page.locator(".kiosk").innerText()).not.toContain("Pia");

  // Back in the admin: the appointment says it is signed, the record shows her signature, and its PDF opens.
  await page.goto(popup);
  await expect(page.getByRole("dialog", { name: /Pia Park/ })).toContainText(/Signed in person on .*, by Pia Park\./);
  await page.goto(`/admin/appointments/${ref}?agreements=1`);
  const signed = page.locator(".signed-in-person");
  await expect(signed.getByRole("img", { name: "Signature of Pia Park" })).toBeVisible();
  const pdf = await page.request.get(await signed.getByRole("link", { name: "Download this as a PDF" }).getAttribute("href").then((href) => href!));
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");

  // Leaving, she books her next visit with the team on the iPad. A free time of the calendar is no longer a place to tap
  // (the owners, 2026-12-03: it "interferes with scrolling"); New booking opened with the studio, the day and the time
  // chosen still starts there, an hour long.
  const next = dateAhead(167);
  await page.goto(`/admin/calendar?view=day&date=${next}&studio=blanche`);
  await expect(page.getByRole("link", { name: /^New booking in / })).toHaveCount(0);
  // Followed to its end before the address is changed: WebKit cut the page's rest off when `goto` came at once (CI's
  // webkit-production on eeedaa5, 2026-12-05: "interrupted by another navigation").
  await followLink(page, page.getByRole("link", { name: "New booking", exact: true }));
  await expect(page).toHaveURL(new RegExp(`/admin/calendar/new\\?date=${next}&studio=`));
  await page.goto(`${page.url()}&start=660`);
  await expect(page.getByRole("heading", { name: "2. Time and client" })).toBeVisible();
  await expect(byLabel(page, "Free start times")).toHaveValue("660");
  await expect(byLabel(page, "Length")).toHaveValue("60");
  await byLabel(page, "Client’s name").fill(pia.name);
  await byLabel(page, "Client’s email").fill(pia.email);
  await byLabel(page, "Client’s phone").fill(pia.phone);
  await page.getByRole("button", { name: "Book for the client" }).click();
  await expect(byText(page, /^Booked\. The client has been emailed their confirmation\./)).toBeVisible();
  await expect(onScreen(page.locator(".admin-main"))).toContainText("11:00 AM");
});

test("a client reserves equipment from their booking's page after booking, pays the premium one there, and it is chosen again when she moves it", async ({ page }) => {
  // Question 155, part 2: complimentary equipment at once, premium once it is paid by card on the page (question 171:
  // reserved only once paid, checked free again before the card is charged); the studio's team is told; and the
  // reschedule says the equipment goes with the booking moved.
  const quinn = { name: "Quinn Reed", email: "quinn.e2e@example.com", phone: "407-555-0178" };
  const day = dateAhead(156);
  // The day she moves to: the next weekday after it. dateAhead(157) alone can be the same day (a run that starts on a
  // Thursday: both land on a Monday), where 11:00 is still hers until the new booking is confirmed (failed 2026-12-10).
  const movedTo = [157, 158, 159].map((days) => dateAhead(days)).find((other) => other > day)!;
  await bookStudioFirstToPayment(page, { studios: ["Studio Blanche"], date: day, duration: "1 hr", time: "11:00 AM", customer: quinn });
  const ref = await confirmAndGetRef(page, /^Confirm & pay/);
  const booking = page.url();

  const section = page.getByRole("region", { name: "Reserve Additional Equipment" });
  await expect(section).toContainText("Nothing is reserved for this appointment yet.");
  await byLabel(section, "35″ Octagonal Softbox").selectOption("1");
  await byLabel(section, "Amaran 150c").selectOption("1");
  await section.getByRole("button", { name: "Save equipment" }).click();
  // What it costs first, and nothing reserved until it is paid.
  await expect(byText(section, /^Premium equipment is reserved once it is paid: \$[\d.,]+ by card\./)).toBeVisible();
  await expect(section).toContainText("Nothing is reserved for this appointment yet.");
  await section.getByRole("button", { name: /^Pay \$[\d.,]+ and reserve$/ }).click();
  await expect(byText(section, /^Your equipment is paid for and reserved\. The price is \$15 more\. \$[\d.,]+ was paid by card\./)).toBeVisible();
  await expect(section).toContainText("Reserved for this appointment: Amaran 150c, 35″ Octagonal Softbox.");
  const told = await latestEmail(page, "owner_equipment_changed", OWNER);
  expect(told.subject).toBe(`Equipment changed: ${ref}`);
  expect(told.body).toContain("Now: Amaran 150c ($15), 35″ Octagonal Softbox");

  // Paid: the page owes nothing, and what was paid for is taken off by the studio.
  await page.goto(booking);
  await expect(page.getByRole("button", { name: /now by card$/ })).toHaveCount(0);
  await expect(section).toContainText("What you paid for is taken off by the studio.");

  // Moving it says, before it is confirmed, that the equipment goes with it (question 168).
  await page.getByRole("button", { name: "Reschedule" }).click();
  await expect(byText(page, "The equipment you reserved is chosen again for your new time; if an item is not free then, you are told before you book.")).toBeVisible();
  await page.getByRole("button", { name: "Yes, send my code" }).click();
  const code = (await onScreen(page.locator(".notice .booking-ref")).innerText()).trim();
  // The booking screen opens with her studio, the length, her equipment and the code (question 175).
  await page.getByRole("link", { name: "Book your new time" }).click();
  await expect(page).toHaveURL(/\/book\?studio=blanche&duration=60&addons=.+&code=/);
  await next(page);
  await byLabel(page, "Date").fill(movedTo);
  await page.getByRole("button", { name: "11:00 AM", exact: true }).click();
  await next(page);
  await fillDetails(page, quinn);
  await expect(onScreen(page.locator(".price-row", { hasText: "Amaran 150c" }))).toBeVisible();
  await expect(byLabel(page, "Have a code?")).toHaveValue(code);
  // Going on without pressing Apply uses the code: she pays only the difference (the tester's pass A of 2026-12-11, F1:
  // she was charged in full and kept both bookings).
  await next(page);
  await expect(page.getByRole("heading", { name: "Policies & booking form", level: 3 })).toBeVisible();
  await page.goBack();
  await expect(onScreen(page.locator(".price-row", { hasText: `Reschedule code ${code}` }))).toBeVisible();
  // Her old booking keeps its time meanwhile.
  await page.goto(booking);
  await expect(page.getByRole("heading", { name: "Booking Cancelled" })).toHaveCount(0);
});
