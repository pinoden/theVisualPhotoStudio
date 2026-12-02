import { readFileSync } from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PageBlocks } from "@/components/site/PageBlocks";
import { addons, bundlePrices, photoPackages, settings, siteDocuments, siteVersions } from "@/db/schema";
import { builtInPages } from "@/lib/site/built-in-pages";
import { CONDITIONS } from "@/lib/site/conditions";
import { liveValues } from "@/lib/site/live-values";
import { parsePage } from "@/lib/site/page";
import type { AuthUser } from "./auth";
import { loadCatalog } from "./catalog";
import {
  AS_BUILT,
  BUILT_VERSION,
  createPage,
  deletePage,
  duplicatePage,
  emptyOldTrash,
  ensureBuiltInPages,
  linksToPage,
  listPages,
  listPageVersions,
  loadPageForEditing,
  loadPublishedPage,
  restorePage,
  restorePageVersion,
  savePageDraft,
  savePageSettings,
  TRASH_DAYS,
  unpublishPage,
} from "./pages";
import { saveAccessInstructions } from "./settings";
import { createTestWorld, daysAfter, expectOk, NOW, type TestWorld } from "./testing";
import { loadBusiness } from "./website";

/**
 * The public pages that were written in the code, made pages of the admin
 * (requirement 29's content inventory): they start with the wording they had,
 * read the settings as they did, and follow a change of the settings as the
 * code did, while every word of them is the owners' to change.
 */
let world: TestWorld;
let owner: AuthUser;

beforeAll(async () => {
  world = await createTestWorld();
});
afterAll(() => world.close());
beforeEach(async () => {
  await world.reset();
  owner = await world.addUser("owner@studio.test", "owner", "Olivia");
  await ensureBuiltInPages(world.db, NOW);
});

const setting = (key: string, value: unknown) => world.db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } });

/** The lines of 2026-11-28 about a weekday's booking, as the pages the site starts with have them and migration 0083 adds them. */
const WEEKDAY_FAQ = "<p>{if weekday moves}A studio rental booked for a weekday is moved to a weekday (Monday to Friday, not a holiday): its code does not work for a weekend.</p>";
const WEEKDAY_POLICIES =
  "<li>{if weekday moves}A studio rental booked for a weekday can be rescheduled to another weekday only (Monday to Friday, not a holiday): its reschedule code cannot be used for a weekend.</li>";

/** The lines about codes after a late cancellation as the pages the site starts with have them since 2026-11-28 (migration 0084). */
const CREDIT_FAQ =
  "<li>{if not codes kept late}A discount code or free hour used for a booking comes back when you cancel in time for a refund. Cancelled later, or after the booking was moved, it is used up. Studio credit used for the booking does not come back by itself then: contact us, and we look at each case.</li>";
const CREDIT_POLICIES =
  "<li>{if not codes kept late}A discount code or free hour applied to an appointment is returned only when the appointment is cancelled in time for a refund. If it is cancelled later, or after it has been rescheduled, the code is used up. Studio credit applied to it is not returned automatically in that case: contact the studio, which decides each case.</li>";

/** A published page as a visitor reads it: its words, without the HTML. */
async function words(slug: string): Promise<string> {
  const page = await loadPublishedPage(world.db, slug, NOW);
  expect(page, slug).not.toBeNull();
  const html = renderToStaticMarkup(<PageBlocks blocks={page!.content.blocks} site={page!.site} />);
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

const idOf = async (slug: string) => (await world.db.select({ id: siteDocuments.id }).from(siteDocuments).where(eq(siteDocuments.slug, slug)))[0].id;

describe("the pages the website was built with", () => {
  it("are put into a database once, published, each with its first version", async () => {
    const pages = await listPages(world.db, owner);
    expect(pages!.map((page) => page.path).sort()).toEqual(["/", "/contact", "/equipment", "/faq", "/memberships", "/policies", "/rates", "/services", "/studios", "/styled-setups"]);
    expect(pages!.every((page) => page.state === "live" && page.builtIn)).toBe(true);
    expect(pages!.find((page) => page.home)!.title).toBe("Home");
    const versions = await listPageVersions(world.db, owner, await idOf("faq"));
    expect(versions).toMatchObject([{ number: 1, publishedBy: AS_BUILT, current: true }]);
    // A second time, nothing is added.
    expect(await ensureBuiltInPages(world.db, NOW)).toBe(0);
    expect(await world.db.select().from(siteDocuments)).toHaveLength(10);
  });

  it("are stored exactly as written: every block and value is one the site knows", async () => {
    for (const page of builtInPages()) {
      expect(parsePage(page.content), page.key).toEqual(page.content);
      const [row] = await world.db.select().from(siteDocuments).where(eq(siteDocuments.builtIn, page.key));
      expect(row.published, page.key).toEqual(page.content);
    }
  });

  it("name only live values and conditions that exist", async () => {
    const names = new Set(liveValues(await loadCatalog(world.db), await loadBusiness(world.db)).map((value) => value.name));
    for (const page of builtInPages()) {
      for (const [, inside] of JSON.stringify(page.content).matchAll(/\{([^{}"]+)\}/g)) {
        const condition = /^if (?:not )?(.+)$/.exec(inside)?.[1];
        expect(condition ? Object.hasOwn(CONDITIONS, condition) : names.has(inside), `${page.key}: {${inside}}`).toBe(true);
      }
    }
  });

  it("read as the pages written in the code did, with the settings as they are", async () => {
    const faq = await words("faq");
    expect(faq).toContain("Guest Information");
    expect(faq).toContain("We are at 7457 Aloma Ave, Suite 301, Winter Park, FL 32792. The studios are on the 3rd floor.");
    expect(faq).toContain("Bookings open 180 days ahead and close 24 hours before the start time.");
    expect(faq).toContain("Cancel 7 days (168 hours) or more before your start time and your payment is refunded to your card automatically, less the 5% payment processing fee.");
    expect(faq).toContain("Yes, until 2 days before it starts.");
    // The first reschedule is free and made online; each further one is the studio's to make, for the fee (the owners'
    // decision of 2026-11-20, built 2026-11-27).
    expect(faq).toContain("You can move a booking once free of charge. To move it again, contact the studio: each further move costs $20.");
    expect(faq).not.toContain("A booking can be moved once.");
    expect(faq).toContain("The code is valid for 90 days.");
    // A late cancellation uses up the code or credit, as it keeps money paid (the owners' decision of 2026-11-27).
    expect(faq).toContain("A discount code or free hour used for a booking comes back when you cancel in time for a refund. Cancelled later, or after the booking was moved, it is used up.");
    // Studio credit then waits for the studio's word (the owner, 2026-11-28).
    expect(faq).toContain("Studio credit used for the booking does not come back by itself then: contact us, and we look at each case.");
    // The bundles have prices of their own, so no percentage is promised (question 81).
    expect(faq).not.toContain("You get");
    expect(faq).toContain("Pets are welcome in Studio Dayglow only. The other studios and all common areas are pet-free.");
    expect(faq).not.toContain("Pets are welcome in every studio.");
    expect(faq).toContain("A pet fee of $40 applies per reservation");
    expect(faq).toContain("Studio Blanche up to 6, Studio Dayglow up to 6 and Studio Paris up to 4");
    expect(faq).toContain("When you have visited us 5 times, on separate days");
    // Nobody has written how to get in yet, so the question about it is not there; and no marker or name in braces shows.
    expect(faq).not.toContain("How do I get into the building?");
    expect(faq).not.toMatch(/\{[a-z]/);

    const policies = await words("policies");
    expect(policies).toContain("Cancellations made 7 days (168 hours) or more before the appointment are eligible for a full refund, excluding the non-refundable payment processing fee (5%).");
    expect(policies).toContain("may be rescheduled at no additional charge until 2 days before the appointment.");
    expect(policies).toContain("An appointment may be rescheduled once at no additional charge. Each additional reschedule is arranged with the studio and costs $20.");
    expect(policies).toContain(
      "A discount code or free hour applied to an appointment is returned only when the appointment is cancelled in time for a refund. If it is cancelled later, or after it has been rescheduled, the code is used up. Studio credit applied to it is not returned automatically in that case: contact the studio, which decides each case.",
    );
    expect(policies).toContain("Sessions are booked at least 14 days ahead.");
    expect(policies).toContain("Pets are permitted in Studio Dayglow only");
    expect(policies).toContain("Pets (Studio Dayglow only)");
    expect(policies).toContain("A pet fee of $40 applies per reservation and must be added when booking.");
    expect(policies).not.toContain("Pets are permitted in every studio");
    expect(policies).toContain("A minimum $70 cleaning fee may be charged");
    expect(policies).toContain("The Visuals Photo Studio reserves the right to end a session");
    expect(policies).not.toContain("Pets are not permitted.");
    expect(policies).not.toMatch(/\{[a-z]/);

    const services = await words("services");
    expect(services).toContain("Sessions start at $315. Please book at least 14 days ahead.");
    expect(services).toContain("Book a Photographer");
    expect(services).not.toContain("Ask About a Session");

    // The bundles' own prices, each bundle's listed lengths (the owner's brief of 2026-11-24, item 4); the section
    // that says a percentage off is not shown while they have them.
    const rates = await words("rates");
    expect(rates).toContain("Studio Bundles");
    expect(rates).not.toContain("Book Studio Bundles");
    expect(rates).toMatch(/Paris \+ Dayglow.*\$115.*per hour.*1\.5 hours.*\$172.*5 hours.*\$490.*Up to 10 guests included/);
    expect(rates).toMatch(/All three studios.*\$180.*10 hours.*\$1,500.*Up to 16 guests included/);
    expect(rates).not.toContain("2.5 hours"); // a length between is booked, not listed
    expect(rates).toContain("Need a different length? Every studio and bundle can be booked for 1 to 10 hours");
    expect(rates).toContain("Add-ons");

    const home = await words("");
    expect(home).toContain("Where Every Frame Tells a Story");
    expect(home).toContain("Studio Blanche");
    expect(home).toContain("(407) 663-6109");
  });

  it("get the new words about a further reschedule from migration 0076, where the owners left the old ones as they were", async () => {
    const OLD_FAQ = "Moving it again costs {reschedule fee} each time, which is taken off the code.";
    const NEW_FAQ = "To move it again, contact the studio: each further move costs {reschedule fee}.";
    const OLD_POLICIES = "Each additional reschedule costs {reschedule fee}, which is deducted from the reschedule credit.";
    const NEW_POLICIES = "Each additional reschedule is arranged with the studio and costs {reschedule fee}.";
    // A database from before: its guest information and policies say the fee comes off the code. On the policies the
    // owners have a draft too, and on a page of their own they wrote the sentence their way.
    const stored = async (slug: string) => (await world.db.select().from(siteDocuments).where(eq(siteDocuments.slug, slug)))[0];
    const back = (value: unknown) => JSON.parse(JSON.stringify(value).replace(NEW_FAQ, OLD_FAQ).replace(NEW_POLICIES, OLD_POLICIES));
    for (const slug of ["faq", "policies"]) {
      const row = await stored(slug);
      expect(JSON.stringify(row.published), slug).toMatch(/contact the studio|arranged with the studio/);
      await world.db.update(siteDocuments).set({ published: back(row.published), draft: slug === "policies" ? back(row.published) : null }).where(eq(siteDocuments.id, row.id));
    }
    const own = expectOk(await createPage(world.db, owner, { title: "Our Terms" }, NOW)).id;
    const theirs = parsePage({ blocks: [{ type: "Section", props: { content: [{ type: "Text", props: { html: "<p>Each additional reschedule costs {reschedule fee}, paid at the desk.</p>" } }] } }] });
    await world.db.update(siteDocuments).set({ published: theirs }).where(eq(siteDocuments.id, own));
    expect(await words("faq")).toContain("Moving it again costs $20 each time, which is taken off the code.");
    const versionsBefore = (await world.db.select().from(siteVersions)).length;

    const migration = readFileSync(path.join(process.cwd(), "drizzle", "0076_further_moves_copy.sql"), "utf8");
    await world.db.execute(sql.raw(migration));
    expect(await words("faq")).toContain("You can move a booking once free of charge. To move it again, contact the studio: each further move costs $20.");
    expect(await words("policies")).toContain("Each additional reschedule is arranged with the studio and costs $20.");
    // Stored as the pages are written in the code today, the draft too; and each page's history has the change.
    for (const slug of ["faq", "policies"] as const) {
      const row = await stored(slug);
      expect(row.published, slug).toEqual(builtInPages().find((page) => page.slug === slug)!.content);
      expect(row.publishedBy, slug).toBe("the site");
    }
    expect((await stored("policies")).draft).toEqual((await stored("policies")).published);
    expect((await stored("faq")).draft).toBeNull();
    const versions = await world.db.select().from(siteVersions);
    expect(versions).toHaveLength(versionsBefore + 2);
    expect(versions.filter((version) => version.note === "A further reschedule is arranged with the studio")).toHaveLength(2);
    // The owners' own sentence is theirs.
    expect((await world.db.select().from(siteDocuments).where(eq(siteDocuments.id, own)))[0].published).toEqual(theirs);
    // Run again, it changes nothing.
    await world.db.execute(sql.raw(migration));
    expect(await world.db.select().from(siteVersions)).toHaveLength(versionsBefore + 2);
  });

  it("say nothing of codes used up while the owners give them back after any cancellation, and get the line from migration 0077", async () => {
    await setting("lateCancelKeepsCode", true);
    expect(await words("faq")).not.toContain("it is used up");
    expect(await words("policies")).not.toContain("the code or credit is used up");
    await setting("lateCancelKeepsCode", false);

    // A database from before has neither line. On a page of their own the owners reworded the line it would follow.
    const NEW_FAQ = "<li>{if not codes kept late}A discount code, free hour or studio credit used for a booking comes back when you cancel in time for a refund. Cancelled later, or after the booking was moved, it is used up.</li>";
    const NEW_POLICIES =
      "<li>{if not codes kept late}A discount code, free hour or studio credit applied to an appointment is returned only when the appointment is cancelled in time for a refund. If it is cancelled later, or after it has been rescheduled, the code or credit is used up.</li>";
    const stored = async (slug: string) => (await world.db.select().from(siteDocuments).where(eq(siteDocuments.slug, slug)))[0];
    // Nor the lines of 2026-11-28 about a weekday's booking, which migration 0083 brings (the next test).
    const beforeWeekdays = (value: unknown) => JSON.parse(JSON.stringify(value).replace(WEEKDAY_FAQ, "").replace(WEEKDAY_POLICIES, ""));
    // And with the lines about studio credit as they read before migration 0084 (the test after the next).
    const beforeCredit = (value: unknown) => JSON.parse(JSON.stringify(value).replace(CREDIT_FAQ, NEW_FAQ).replace(CREDIT_POLICIES, NEW_POLICIES));
    const without = (value: unknown) => JSON.parse(JSON.stringify(beforeWeekdays(beforeCredit(value))).replace(NEW_FAQ, "").replace(NEW_POLICIES, ""));
    for (const slug of ["faq", "policies"]) {
      const row = await stored(slug);
      expect(JSON.stringify(row.published), slug).toContain("{if not codes kept late}");
      await world.db.update(siteDocuments).set({ published: without(row.published) }).where(eq(siteDocuments.id, row.id));
      expect(JSON.stringify((await stored(slug)).published), slug).not.toContain("{if not codes kept late}");
    }
    const own = expectOk(await createPage(world.db, owner, { title: "Our Terms" }, NOW)).id;
    const theirs = parsePage({ blocks: [{ type: "Section", props: { content: [{ type: "Text", props: { html: "<ul><li>Once an appointment has been rescheduled, it cannot be refunded.</li></ul>" } }] } }] });
    await world.db.update(siteDocuments).set({ published: theirs }).where(eq(siteDocuments.id, own));

    const migration = readFileSync(path.join(process.cwd(), "drizzle", "0077_codes_after_late_cancel_copy.sql"), "utf8");
    await world.db.execute(sql.raw(migration));
    for (const slug of ["faq", "policies"] as const) expect((await stored(slug)).published, slug).toEqual(beforeWeekdays(beforeCredit(builtInPages().find((page) => page.slug === slug)!.content)));
    expect(await words("policies")).toContain("the code or credit is used up");
    expect((await world.db.select().from(siteDocuments).where(eq(siteDocuments.id, own)))[0].published).toEqual(theirs);
    // Run again, it adds no second line.
    const versions = (await world.db.select().from(siteVersions)).length;
    await world.db.execute(sql.raw(migration));
    expect(await world.db.select().from(siteVersions)).toHaveLength(versions);
    expect(JSON.stringify((await stored("policies")).published).split("{if not codes kept late}")).toHaveLength(2);
  });

  it("say that a weekday's booking is moved to a weekday while the owners keep that rule, and get the lines from migration 0083", async () => {
    // The owner, 2026-11-28: "if the original booking was a weekday, they can't book for weekend".
    expect(await words("faq")).toContain("A studio rental booked for a weekday is moved to a weekday (Monday to Friday, not a holiday): its code does not work for a weekend.");
    expect(await words("policies")).toContain("A studio rental booked for a weekday can be rescheduled to another weekday only (Monday to Friday, not a holiday): its reschedule code cannot be used for a weekend.");
    // Switched off under Settings, or with moving switched off, the pages say nothing of it.
    await setting("weekdayCodeOnWeekdays", false);
    expect(await words("faq")).not.toContain("booked for a weekday");
    expect(await words("policies")).not.toContain("booked for a weekday");
    await setting("weekdayCodeOnWeekdays", true);
    await setting("maxReschedules", 0);
    expect(await words("policies")).not.toContain("booked for a weekday");
    await setting("maxReschedules", 1);

    // A database from before has neither line. On a page of their own the owners reworded the line it would follow.
    const stored = async (slug: string) => (await world.db.select().from(siteDocuments).where(eq(siteDocuments.slug, slug)))[0];
    const without = (value: unknown) => JSON.parse(JSON.stringify(value).replace(WEEKDAY_FAQ, "").replace(WEEKDAY_POLICIES, ""));
    for (const slug of ["faq", "policies"]) {
      const row = await stored(slug);
      expect(JSON.stringify(row.published), slug).toContain("{if weekday moves}");
      await world.db.update(siteDocuments).set({ published: without(row.published) }).where(eq(siteDocuments.id, row.id));
      expect(JSON.stringify((await stored(slug)).published), slug).not.toContain("{if weekday moves}");
    }
    const own = expectOk(await createPage(world.db, owner, { title: "Our Terms" }, NOW)).id;
    const theirs = parsePage({ blocks: [{ type: "Section", props: { content: [{ type: "Text", props: { html: "<ul><li>Once an appointment has been rescheduled, it cannot be refunded.</li></ul>" } }] } }] });
    await world.db.update(siteDocuments).set({ published: theirs }).where(eq(siteDocuments.id, own));

    const migration = readFileSync(path.join(process.cwd(), "drizzle", "0083_weekday_moves_copy.sql"), "utf8");
    await world.db.execute(sql.raw(migration));
    for (const slug of ["faq", "policies"] as const) expect((await stored(slug)).published, slug).toEqual(builtInPages().find((page) => page.slug === slug)!.content);
    expect((await world.db.select().from(siteDocuments).where(eq(siteDocuments.id, own)))[0].published).toEqual(theirs);
    // Run again, it adds no second line.
    const versions = (await world.db.select().from(siteVersions)).length;
    await world.db.execute(sql.raw(migration));
    expect(await world.db.select().from(siteVersions)).toHaveLength(versions);
    for (const slug of ["faq", "policies"]) expect(JSON.stringify((await stored(slug)).published).split("{if weekday moves}"), slug).toHaveLength(2);
  });

  it("ask a client to contact the studio about studio credit after a late cancellation, and get the words from migration 0084", async () => {
    // The owner, 2026-11-28: "we should not issue them studio credit right away. We will decide it on case to case basics".
    expect(await words("faq")).toContain("Studio credit used for the booking does not come back by itself then: contact us, and we look at each case.");
    // A database from before has the lines of migration 0077. On a page of their own the owners reworded it.
    const OLD_FAQ = "<li>{if not codes kept late}A discount code, free hour or studio credit used for a booking comes back when you cancel in time for a refund. Cancelled later, or after the booking was moved, it is used up.</li>";
    const OLD_POLICIES =
      "<li>{if not codes kept late}A discount code, free hour or studio credit applied to an appointment is returned only when the appointment is cancelled in time for a refund. If it is cancelled later, or after it has been rescheduled, the code or credit is used up.</li>";
    const stored = async (slug: string) => (await world.db.select().from(siteDocuments).where(eq(siteDocuments.slug, slug)))[0];
    const before = (value: unknown) => JSON.parse(JSON.stringify(value).replace(CREDIT_FAQ, OLD_FAQ).replace(CREDIT_POLICIES, OLD_POLICIES));
    for (const slug of ["faq", "policies"]) {
      const row = await stored(slug);
      await world.db.update(siteDocuments).set({ published: before(row.published) }).where(eq(siteDocuments.id, row.id));
      expect(JSON.stringify((await stored(slug)).published), slug).not.toContain("we look at each case");
    }
    const own = expectOk(await createPage(world.db, owner, { title: "Our Terms" }, NOW)).id;
    const theirs = parsePage({ blocks: [{ type: "Section", props: { content: [{ type: "Text", props: { html: "<ul><li>Studio credit is used up by a late cancellation.</li></ul>" } }] } }] });
    await world.db.update(siteDocuments).set({ published: theirs }).where(eq(siteDocuments.id, own));

    const migration = readFileSync(path.join(process.cwd(), "drizzle", "0084_studio_credit_ask_the_studio_copy.sql"), "utf8");
    await world.db.execute(sql.raw(migration));
    for (const slug of ["faq", "policies"] as const) expect((await stored(slug)).published, slug).toEqual(builtInPages().find((page) => page.slug === slug)!.content);
    expect((await world.db.select().from(siteDocuments).where(eq(siteDocuments.id, own)))[0].published).toEqual(theirs);
    // Run again, it changes nothing.
    const versions = (await world.db.select().from(siteVersions)).length;
    await world.db.execute(sql.raw(migration));
    expect(await world.db.select().from(siteVersions)).toHaveLength(versions);
  });

  it("say that a late cancellation gets a credit code while the owners give one, and get the lines from migration 0086", async () => {
    // The owner, 2026-11-28: "between 7 and 2 days ... a code for the booking automatically", and nothing in the last 48 hours.
    expect(await words("faq")).toContain("Cancel later than that, but 2 days or more before your start time, and nothing goes back to your card: what you paid is given to you as a credit code for a new booking, valid for 90 days.");
    expect(await words("faq")).toContain("Cancel less than 2 days before your start time and nothing is refunded or credited. In a real emergency, contact us.");
    expect(await words("faq")).not.toContain("Closer to the start than that, a cancellation is not refunded.");
    expect(await words("policies")).toContain("Cancellations made less than 2 days before the appointment receive no refund or credit. A real emergency may be refunded at the owner's discretion.");
    // Switched off, the pages say what they said before.
    await setting("cancelCodeEnabled", false);
    expect(await words("faq")).toContain("Closer to the start than that, a cancellation is not refunded.");
    expect(await words("faq")).not.toContain("credit code for a new booking");
    expect(await words("policies")).not.toContain("receive no refund or credit");
    await setting("cancelCodeEnabled", true);

    // A database from before has the old lines. On a page of their own the owners reworded them.
    const FAQ_LINES = [
      "<li>{if not cancel code}Closer to the start than that, a cancellation is not refunded.</li>",
      "<li>{if cancel code}Cancel later than that, but {cancel code until} or more before your start time, and nothing goes back to your card: what you paid is given to you as a credit code for a new booking, valid for {reschedule code valid}.</li>",
      "<li>{if cancel code}Cancel less than {cancel code until} before your start time and nothing is refunded or credited. In a real emergency, contact us.</li>",
    ].join("");
    const POLICY_LINES = [
      "<li>{if cancel code}Cancellations made less than {refund window} but {cancel code until} or more before the appointment are not refunded to the card: the amount paid is returned as a credit code for a new booking, valid for {reschedule code valid}.</li>",
      "<li>{if cancel code}Cancellations made less than {cancel code until} before the appointment receive no refund or credit. A real emergency may be refunded at the owner's discretion.</li>",
    ].join("");
    const stored = async (slug: string) => (await world.db.select().from(siteDocuments).where(eq(siteDocuments.slug, slug)))[0];
    const before = (value: unknown) =>
      JSON.parse(JSON.stringify(value).replace(JSON.stringify(FAQ_LINES).slice(1, -1), "<li>Closer to the start than that, a cancellation is not refunded.</li>").replace(JSON.stringify(POLICY_LINES).slice(1, -1), ""));
    for (const slug of ["faq", "policies"]) {
      const row = await stored(slug);
      expect(JSON.stringify(row.published), slug).toContain("{if cancel code}");
      await world.db.update(siteDocuments).set({ published: before(row.published) }).where(eq(siteDocuments.id, row.id));
      expect(JSON.stringify((await stored(slug)).published), slug).not.toContain("{if cancel code}");
    }
    const own = expectOk(await createPage(world.db, owner, { title: "Our Terms" }, NOW)).id;
    const theirs = parsePage({ blocks: [{ type: "Section", props: { content: [{ type: "Text", props: { html: "<ul><li>Closer to the start, a cancellation is not refunded.</li></ul>" } }] } }] });
    await world.db.update(siteDocuments).set({ published: theirs }).where(eq(siteDocuments.id, own));

    const migration = readFileSync(path.join(process.cwd(), "drizzle", "0086_late_cancel_code_copy.sql"), "utf8");
    await world.db.execute(sql.raw(migration));
    for (const slug of ["faq", "policies"] as const) expect((await stored(slug)).published, slug).toEqual(builtInPages().find((page) => page.slug === slug)!.content);
    expect((await world.db.select().from(siteDocuments).where(eq(siteDocuments.id, own)))[0].published).toEqual(theirs);
    const versions = (await world.db.select().from(siteVersions)).length;
    await world.db.execute(sql.raw(migration));
    expect(await world.db.select().from(siteVersions)).toHaveLength(versions);
  });

  it("each tell search engines a title and a description of their own, and get them from migration 0087 where the owners wrote none", async () => {
    // The owner, 2026-11-28: "optimize each page for search engines".
    const pages = builtInPages();
    const titles = new Set(pages.map((page) => page.content.meta.title));
    const descriptions = new Set(pages.map((page) => page.content.meta.description));
    expect(titles.size).toBe(pages.length);
    expect(descriptions.size).toBe(pages.length);
    for (const page of pages) {
      expect(page.content.meta.title.length, page.key).toBeGreaterThan(20);
      expect(page.content.meta.title.length, page.key).toBeLessThanOrEqual(60);
      expect(page.content.meta.title, page.key).toContain("The Visuals Photo Studio");
      expect(page.content.meta.description.length, page.key).toBeGreaterThan(80);
      expect(page.content.meta.description.length, page.key).toBeLessThanOrEqual(160);
    }

    // A database from before has neither. On one page the owners wrote a description of their own; another waits as a draft.
    const stored = async (slug: string) => (await world.db.select().from(siteDocuments).where(eq(siteDocuments.slug, slug)))[0];
    const empty = (content: unknown) => ({ ...(content as object), meta: { title: "", description: "", hidden: false } });
    for (const slug of ["rates", "contact", "faq"]) {
      const row = await stored(slug);
      await world.db.update(siteDocuments).set({ published: empty(row.published) }).where(eq(siteDocuments.id, row.id));
    }
    const contact = await stored("contact");
    const theirs = { ...(contact.published as object), meta: { title: "", description: "Our own words.", hidden: true } };
    await world.db.update(siteDocuments).set({ published: theirs }).where(eq(siteDocuments.id, contact.id));
    const faq = await stored("faq");
    await world.db.update(siteDocuments).set({ draft: empty(faq.published) }).where(eq(siteDocuments.id, faq.id));

    const migration = readFileSync(path.join(process.cwd(), "drizzle", "0087_search_titles_and_descriptions.sql"), "utf8");
    await world.db.execute(sql.raw(migration));
    const meta = (content: unknown) => (content as { meta: unknown }).meta;
    expect(meta((await stored("rates")).published)).toEqual({ title: "Photo Studio Rates in Winter Park | The Visuals Photo Studio", description: pages.find((page) => page.key === "rates")!.content.meta.description, hidden: false });
    expect(meta((await stored("contact")).published)).toEqual({ title: "", description: "Our own words.", hidden: true });
    expect(meta((await stored("faq")).draft)).toMatchObject({ title: "Guest Information & FAQ | The Visuals Photo Studio" });
    expect(meta((await stored("faq")).published)).toMatchObject({ title: "Guest Information & FAQ | The Visuals Photo Studio" });
    // Visitors read it; run again, nothing changes.
    expect((await loadPublishedPage(world.db, "rates", NOW))!.content.meta.title).toBe("Photo Studio Rates in Winter Park | The Visuals Photo Studio");
    const versions = (await world.db.select().from(siteVersions)).length;
    await world.db.execute(sql.raw(migration));
    expect(await world.db.select().from(siteVersions)).toHaveLength(versions);
  });

  it("say the percentage off for several studios while no bundle has prices of its own", async () => {
    await world.db.delete(bundlePrices);
    expect(await words("faq")).toContain("You get 20% off when you book 2, 22% off when you book 3 or more.");
    const rates = await words("rates");
    expect(rates).toContain("Book Studio Bundles");
    expect(rates).toContain("20% off when you book 2, 22% off when you book 3 or more.");
    expect(rates).not.toContain("Up to 10 guests included");
  });

  it("say that a booking can be moved once, and name no fee, while the owners set none", async () => {
    await setting("rescheduleFeeCents", 0);
    const faq = await words("faq");
    expect(faq).toContain("Yes, until 2 days before it starts.");
    expect(faq).toContain("A booking can be moved once.");
    expect(faq).not.toContain("Moving it again costs");
    const policies = await words("policies");
    expect(policies).toContain("may be rescheduled at no additional charge until 2 days before the appointment.");
    expect(policies).not.toContain("Each additional reschedule costs");
  });

  it("follow a change of the settings by themselves", async () => {
    await setting("maxReschedules", 0);
    await world.db.update(addons).set({ active: false }).where(eq(addons.kind, "pet"));
    await world.db.update(photoPackages).set({ active: false });
    await saveAccessInstructions(world.db, "Ring 301 at the door.");
    await setting("multiStudioPercent", {});

    const faq = await words("faq");
    expect(faq).not.toContain("Can I move my booking to another time?");
    expect(faq).not.toContain("You can move the booking instead");
    expect(faq).not.toContain("Can I bring my pet?");
    expect(faq).not.toContain("You get");
    expect(faq).toContain("How do I get into the building?");
    // The door code itself is never on a public page.
    expect(faq).not.toContain("Ring 301");

    const policies = await words("policies");
    expect(policies).toContain("Cancellations made less than 7 days before the appointment are non-refundable.");
    expect(policies).not.toContain("may be rescheduled");
    expect(policies).not.toContain("Once an appointment has been rescheduled");
    expect(policies).toContain("Pets are not permitted.");
    expect(policies).not.toContain("Pets (");
    expect(policies).not.toContain("Photography sessions with our in-house photographer");

    const services = await words("services");
    expect(services).toContain("Ask About a Session");
    expect(services).not.toContain("Book a Photographer");

    expect(await words("rates")).not.toContain("Book Studio Bundles");
  });

  it("name each studio's pet fee when they differ, and say so when every studio takes pets", async () => {
    const [dayglowFee] = await world.db.select().from(addons).where(eq(addons.kind, "pet"));
    await world.db.insert(addons).values({ slug: "pet-fee-paris", name: "Pet fee", description: "", priceCents: 3000, kind: "pet", studioId: world.ids.paris });
    let faq = await words("faq");
    expect(faq).toContain("Pets are welcome in Studio Dayglow and Studio Paris only.");
    expect(faq).toContain("A pet fee of $40 for Studio Dayglow and $30 for Studio Paris applies per reservation");
    expect(dayglowFee.priceCents).toBe(4000);

    // A pet fee for any booking: every studio takes pets.
    await world.db.update(addons).set({ studioId: null }).where(eq(addons.id, dayglowFee.id));
    faq = await words("faq");
    expect(faq).toContain("Pets are welcome in every studio. The common areas are pet-free.");
    expect(faq).not.toContain("only. The other studios");
    const policies = await words("policies");
    expect(policies).toContain("Pets are permitted in every studio and must be added to the reservation in advance.");
    expect(policies).not.toContain("Pets (");
    expect(policies).toContain("Pets A maximum of 2 pets per reservation");
  });

  it("never come back by themselves once deleted, and wait in the trash for good", async () => {
    const faq = await idOf("faq");
    expectOk(await deletePage(world.db, owner, faq, NOW));
    expect(await ensureBuiltInPages(world.db, NOW)).toBe(0);
    expect(await loadPublishedPage(world.db, "faq", NOW)).toBeNull();
    // An address freed by a deleted page is the owners' to use.
    const own = expectOk(await createPage(world.db, owner, { title: "Questions", slug: "faq" }, NOW)).id;
    expect(own).not.toBe(faq);
    expect(await emptyOldTrash(world.db, daysAfter(NOW, TRASH_DAYS + 5))).toBe(0);
    expect(await world.db.select().from(siteDocuments).where(eq(siteDocuments.id, faq))).toHaveLength(1);
    // Brought back while the address is taken, it gets one of its own.
    expect(await restorePage(world.db, owner, faq)).toMatchObject({ ok: true, path: "/faq-2" });
  });

  it("say where the website links to one, before it leaves the website", async () => {
    expect(await linksToPage(world.db, await idOf("faq"))).toEqual(["the menu (Info, Guest Information)", "the footer (Guest Information)", "the page \u201cContact\u201d"]);
    expect(await linksToPage(world.db, await idOf("policies"))).toEqual([
      "the menu (Info, Policies)",
      "the footer (Policies)",
      "the page \u201cGuest Information\u201d",
      "the page \u201cMemberships\u201d",
    ]);
    // A page nothing links to.
    const made = expectOk(await createPage(world.db, owner, { title: "Gift Cards" }, NOW)).id;
    expect(await linksToPage(world.db, made)).toEqual([]);
  });

  it("start again from how they were built", async () => {
    const faq = await idOf("faq");
    const state = (await loadPageForEditing(world.db, owner, faq, NOW))!;
    expect(state.builtIn).toBe(true);
    const changed = { ...state.content, blocks: state.content.blocks.slice(0, 1) };
    expectOk(await savePageDraft(world.db, owner, faq, changed, { basedOn: state.revision, now: NOW }));
    expectOk(await restorePageVersion(world.db, owner, faq, BUILT_VERSION, NOW));
    const again = (await loadPageForEditing(world.db, owner, faq, NOW))!;
    expect(again.content).toEqual(builtInPages().find((page) => page.key === "faq")!.content);
    expect(again.hasDraft).toBe(false);
    // A page made in the admin has no such beginning.
    const made = expectOk(await createPage(world.db, owner, { title: "Gift Cards" }, NOW)).id;
    expect(await restorePageVersion(world.db, owner, made, BUILT_VERSION, NOW)).toMatchObject({ ok: false });
  });
});

describe("the home page", () => {
  it("keeps its address and stays on the website", async () => {
    const home = await idOf("");
    expect(await unpublishPage(world.db, owner, home, NOW)).toMatchObject({ ok: false, message: expect.stringContaining("cannot be taken off") });
    expect(await deletePage(world.db, owner, home, NOW)).toMatchObject({ ok: false, message: expect.stringContaining("cannot be deleted") });
    // Its name changes; an address sent with it is not taken.
    expectOk(await savePageSettings(world.db, owner, home, { title: "Welcome", slug: "welcome" }));
    const state = (await loadPageForEditing(world.db, owner, home, NOW))!;
    expect(state).toMatchObject({ title: "Welcome", slug: "", path: "/", home: true });
    expect(await loadPublishedPage(world.db, "", NOW)).not.toBeNull();
  });

  it("is copied to an address of its own", async () => {
    const copy = expectOk(await duplicatePage(world.db, owner, await idOf(""), NOW)).id;
    expect((await loadPageForEditing(world.db, owner, copy, NOW))!).toMatchObject({ slug: "home-copy", home: false, builtIn: false, isLive: false });
    expect(await world.db.select().from(siteVersions).where(eq(siteVersions.documentId, copy))).toHaveLength(0);
  });
});
