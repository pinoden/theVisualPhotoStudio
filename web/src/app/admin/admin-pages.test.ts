import { describe, expect, it } from "vitest";
import { ADMIN_GROUPS, ADMIN_PAGES } from "./admin-pages";
import { searchAdmin, type SearchEntry } from "./AdminSearch";
import { SECTION_HELP, sectionHelpFor, subpageHelp } from "./section-help";

const entries: SearchEntry[] = ADMIN_PAGES.flatMap((page) => [
  { label: page.label, href: page.href, words: `${page.group} ${page.words ?? ""}` },
  ...("sections" in page ? page.sections : []).map((section: { label: string; href: string; words?: string }) => ({ label: section.label, page: page.label, href: section.href, words: section.words ?? "" })),
]);

describe("the admin's pages", () => {
  it("each page is in a group of the menu, once, and says what, where, when and how to check", () => {
    expect(new Set(ADMIN_PAGES.map((page) => page.href)).size).toBe(ADMIN_PAGES.length);
    for (const page of ADMIN_PAGES) {
      expect(ADMIN_GROUPS).toContain(page.group);
      for (const part of ["what", "where", "when", "check"] as const) expect(page.help[part].length, `${page.label}: ${part}`).toBeGreaterThan(5);
    }
    for (const group of ADMIN_GROUPS) expect(ADMIN_PAGES.some((page) => page.group === group), group).toBe(true);
  });

  it("the search finds pages and their parts by their names and the words they are known by", () => {
    expect(searchAdmin(entries, "")).toEqual([]);
    expect(searchAdmin(entries, "pri")[0].href).toBe("/admin/prices");
    expect(searchAdmin(entries, "door code").map((entry) => entry.label)).toEqual(["Getting in"]);
    expect(searchAdmin(entries, "Black Friday")[0].href).toBe("/admin/prices#sales");
    expect(searchAdmin(entries, "PHOTOS").map((entry) => entry.label)).toContain("Pictures");
    expect(searchAdmin(entries, "code’s balance").map((entry) => entry.href)).toContain("/admin/codes#code-check");
    expect(searchAdmin(entries, "nothing like this")).toEqual([]);
    expect(searchAdmin(entries, "a").length).toBeLessThanOrEqual(12);
  });

  it("each section's \"i\" is found by its heading, and a page's other cards by \"*\"", () => {
    expect(sectionHelpFor("/admin/prices", "Sales tax")?.help.what).toMatch(/tax rate/);
    expect(sectionHelpFor("/admin/prices", "Change Black Friday")?.help.what).toMatch(/^A sale/);
    expect(sectionHelpFor("/admin/prices", "Studio Blanche")?.help.what).toMatch(/price list/);
    expect(sectionHelpFor("/admin/hours", "Studio Paris: opening hours")?.help.what).toMatch(/opens and closes/);
    expect(sectionHelpFor("/admin/availability", "December 2026")?.help.what).toMatch(/month/);
    expect(sectionHelpFor("/admin/settings", "Loyalty: a free hour for regular visitors")?.help.what).toMatch(/free hour/);
    expect(sectionHelpFor("/admin/settings", "Something new")).toBeUndefined();
    expect(sectionHelpFor("/admin/bookings", "Anything")).toBeUndefined();
    // The pages of one booking, customer or email share their sections' words.
    expect(sectionHelpFor("/admin/appointments/VS-ABC123", "Move to a new time")?.help.where).toMatch(/Booking moved by the studio/);
    expect(sectionHelpFor("/admin/appointments/VS-ABC123", "Wednesday, December 2, 2026Confirmed")).toMatchObject({ title: "This booking", help: { what: expect.stringMatching(/at a glance/) } });
    expect(sectionHelpFor("/admin/prices", "Studio Paris")?.title).toBe("Studio Paris");
    expect(sectionHelpFor("/admin/customers/a%40b.test", "Loyalty stamps")?.help.what).toMatch(/stamps/);
    expect(sectionHelpFor("/admin/emails/booking_confirmed", "Preview")?.help.what).toMatch(/as it will be sent/);
    for (const [path, sections] of Object.entries(SECTION_HELP)) {
      for (const { match, help } of sections) {
        for (const part of ["what", "where", "when", "check"] as const) expect(help[part].length, `${path} ${String(match)}: ${part}`).toBeGreaterThan(0);
      }
    }
  });

  it("a Website page, a booking's, a customer's and an email's own \"i\" are their own, the longest address first", () => {
    expect(subpageHelp("/admin/website/media/collections")?.title).toBe("Collections");
    expect(subpageHelp("/admin/website/media")?.title).toBe("Pictures");
    expect(subpageHelp("/admin/website/pages/abc")?.title).toBe("Pages");
    expect(subpageHelp("/admin/appointments/VS-ABC123")?.title).toBe("A booking");
    expect(subpageHelp("/admin/customers/a%40b.test")?.title).toBe("A customer");
    expect(subpageHelp("/admin/customers")).toBeUndefined();
    expect(subpageHelp("/admin/emails")).toBeUndefined();
    expect(subpageHelp("/admin/prices")).toBeUndefined();
  });
});
