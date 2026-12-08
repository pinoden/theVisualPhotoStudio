import { readFileSync } from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { siteDocuments, siteVersions } from "@/db/schema";
import { DEFAULT_FRAME, parseFrame, type SiteFrame } from "@/lib/site/frame";
import { createTestWorld, type TestWorld } from "./testing";

/** Migration 0093: "Styled Setups" in the menu and the footer (the owner, 2026-11-29: "Should be available for the customer"). */
describe("the Styled Setups link", () => {
  let world: TestWorld;
  beforeAll(async () => {
    world = await createTestWorld();
  });
  afterAll(() => world.close());
  beforeEach(() => world.reset());

  const statements = readFileSync(path.join(process.cwd(), "drizzle", "0093_styled_setups_link.sql"), "utf8").split("--> statement-breakpoint");
  const migrate = async () => {
    for (const statement of statements) await world.db.execute(sql.raw(statement));
  };
  /** The frame as it stood before: without the link (and with Rates under Info, as it was until migration 0094). */
  const without = (frame: SiteFrame): SiteFrame => ({
    ...frame,
    menu: frame.menu
      .filter((item) => item.href !== "/styled-setups" && item.href !== "/services")
      // Nor the Equipment & Add-ons link migration 0099 added later; Photography under Info until migration 0106.
      .map((item) =>
        item.label === "Info"
          ? {
              ...item,
              children: [
                ...item.children.filter((link) => link.href !== "/equipment").flatMap((link) => (link.href === "/faq" ? [link, { label: "Photography", href: "/services" }] : [link])),
                { label: "Rates", href: "/rates" },
              ],
            }
          : item,
      ),
    footer: { ...frame.footer, columns: frame.footer.columns.map((column) => ({ ...column, links: column.links.filter((link) => link.href !== "/styled-setups") })) },
  });
  const hrefs = (links: { href: string }[]) => links.map((link) => link.href);

  it("is put after Photography under Info and in the footer, once, and a menu that has it already is left alone", async () => {
    const before = without(DEFAULT_FRAME);
    // A draft where the owners put the link at the top of the menu themselves.
    const theirs = { ...before, menu: [{ label: "Setups", href: "/styled-setups", children: [] }, ...before.menu] };
    await world.db.insert(siteDocuments).values({ kind: "frame", published: before, publishedBy: "owner@studio.test", draft: theirs, draftRevision: 2 });
    await migrate();
    const [row] = await world.db.select().from(siteDocuments).where(eq(siteDocuments.kind, "frame"));
    const published = parseFrame(row.published);
    expect(published.menu.map((item) => item.href)).toEqual(before.menu.map((item) => item.href));
    expect(hrefs(published.footer.columns[1].links)).toEqual(["/rates", "/memberships", "/services", "/styled-setups", "/faq", "/policies", "/contact", "/book"]);
    expect(published.footer.columns[1].links[3].label).toBe("Styled Setups");
    expect(hrefs(published.menu.find((item) => item.label === "Info")!.children)).toEqual(["/faq", "/services", "/styled-setups", "/policies", "/rates"]);
    expect(row.publishedBy).toBe("the site");
    expect(row.draft).toEqual(theirs);
    expect(row.draftRevision).toBe(2);
    expect((await world.db.select().from(siteVersions)).map((version) => version.note)).toEqual(["Styled Setups in the menu and the footer"]);

    // Again: nothing more.
    await migrate();
    const [again] = await world.db.select().from(siteDocuments).where(eq(siteDocuments.kind, "frame"));
    expect(again.published).toEqual(row.published);
    expect(await world.db.select().from(siteVersions)).toHaveLength(1);
  });

  it("goes at the end of a list without Photography, and not into a full one", async () => {
    const before = without(DEFAULT_FRAME);
    const info = { label: "Info", href: "", children: [{ label: "Guest Information", href: "/faq" }] };
    const full = Array.from({ length: 10 }, (_, i) => ({ label: `Link ${i}`, href: i === 0 ? "/services" : `/page-${i}` }));
    const frame = { ...before, menu: [info], footer: { ...before.footer, columns: [{ title: "Many", links: full }] } };
    await world.db.insert(siteDocuments).values({ kind: "frame", published: frame, publishedBy: "owner@studio.test" });
    await migrate();
    const [row] = await world.db.select().from(siteDocuments).where(eq(siteDocuments.kind, "frame"));
    const published = row.published as SiteFrame;
    expect(hrefs(published.menu[0].children)).toEqual(["/faq", "/styled-setups"]);
    expect(published.footer.columns[0].links).toEqual(full);
  });
});
