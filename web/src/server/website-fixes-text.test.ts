import { readFileSync } from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { photoPackages, siteDocuments, siteVersions, studios } from "@/db/schema";
import { builtInPage } from "@/lib/site/built-in-pages";
import { DEFAULT_FRAME, parseFrame, type SiteFrame } from "@/lib/site/frame";
import { createTestWorld, type TestWorld } from "./testing";

/** Migration 0094: the owners' Website Fixes of 2026-11-30, items 1 to 4 and 6, in a database that has the site already. */
describe("the Website Fixes' menu and words", () => {
  let world: TestWorld;
  beforeAll(async () => {
    world = await createTestWorld();
  });
  afterAll(() => world.close());
  beforeEach(() => world.reset());

  const statements = readFileSync(path.join(process.cwd(), "drizzle", "0094_website_fixes_text.sql"), "utf8").split("--> statement-breakpoint");
  const migrate = async () => {
    for (const statement of statements) await world.db.execute(sql.raw(statement));
  };
  const hrefs = (links: { href: string }[]) => links.map((link) => link.href);
  /** The menu the site starts with, without the Equipment & Add-ons link that migration 0099 adds after this one. */
  // As it was before migrations 0099 (Equipment & Add-ons under Info) and 0106 (Photography out of Info).
  const menuThen = DEFAULT_FRAME.menu
    .filter((item) => item.href !== "/services")
    .map((item) => ({
      ...item,
      children: item.children.filter((link) => link.href !== "/equipment").flatMap((link) => (link.href === "/faq" ? [link, { label: "Photography", href: "/services" }] : [link])),
    }));

  /** The frame as migration 0093 left it: Styled Setups and Rates under Info. */
  const before: SiteFrame = {
    ...DEFAULT_FRAME,
    menu: [
      { label: "Our Studios", href: "/studios", children: [] },
      { label: "Rates", href: "/rates", children: [] },
      { label: "Memberships", href: "/memberships", children: [] },
      {
        label: "Info",
        href: "",
        children: [
          { label: "Guest Information", href: "/faq" },
          { label: "Photography", href: "/services" },
          { label: "Styled Setups", href: "/styled-setups" },
          { label: "Policies", href: "/policies" },
          { label: "Rates", href: "/rates" },
        ],
      },
      { label: "Contact", href: "/contact", children: [] },
      { label: "Log In", href: "/account", children: [] },
    ],
    footer: {
      ...DEFAULT_FRAME.footer,
      columns: DEFAULT_FRAME.footer.columns.map((column) => ({
        ...column,
        links: column.links.map((link) => (link.href === "/styled-setups" ? { ...link, label: "Styled Setups" } : link)),
      })),
    },
  };

  it("puts Seasonal Setups in the main menu after Memberships and takes Setups and Rates out of Info, once", async () => {
    // A draft the owners filled to the brim: no room for one more, so it stays as it is.
    const full = { ...before, menu: [...before.menu, { label: "A", href: "/a", children: [] }, { label: "B", href: "/b", children: [] }] };
    await world.db.insert(siteDocuments).values({ kind: "frame", published: before, publishedBy: "owner@studio.test", draft: full, draftRevision: 3 });
    await migrate();
    const [row] = await world.db.select().from(siteDocuments).where(eq(siteDocuments.kind, "frame"));
    const published = parseFrame(row.published);
    expect(published.menu).toEqual(menuThen);
    expect(published.footer).toEqual(DEFAULT_FRAME.footer);
    expect(row.publishedBy).toBe("the site");
    expect(row.draft).toEqual({ ...full, footer: DEFAULT_FRAME.footer, menu: full.menu.map((item) => (item.label === "Info" ? { ...item, children: item.children.filter((link) => link.href !== "/rates") } : item)) });
    expect(row.draftRevision).toBe(4);

    await migrate();
    const [again] = await world.db.select().from(siteDocuments).where(eq(siteDocuments.kind, "frame"));
    expect(again.published).toEqual(row.published);
    expect(again.draft).toEqual(row.draft);
    expect(await world.db.select().from(siteVersions)).toHaveLength(1);
  });

  it("places the item before Info when there is no Memberships, and keeps Rates under Info when the main menu has none", async () => {
    const frame = { ...before, menu: before.menu.filter((item) => item.href !== "/memberships" && item.href !== "/rates") };
    await world.db.insert(siteDocuments).values({ kind: "frame", published: frame, publishedBy: "owner@studio.test" });
    await migrate();
    const [row] = await world.db.select().from(siteDocuments).where(eq(siteDocuments.kind, "frame"));
    const menu = (row.published as SiteFrame).menu;
    expect(hrefs(menu)).toEqual(["/studios", "/styled-setups", "", "/contact", "/account"]);
    expect(hrefs(menu[2].children)).toEqual(["/faq", "/services", "/policies", "/rates"]);
  });

  it("gives the Our Studios page the owners' introduction, takes long dashes out of every page, and leaves the owners' own words", async () => {
    const studiosPage = builtInPage("studios")!.content as { blocks: { props: Record<string, unknown> }[] };
    const old = structuredClone(studiosPage);
    Object.assign(old.blocks[0].props, { title: "The Studios", text: "Three natural-light studios on the third floor at 7457 Aloma Ave. Book one, or several together." });
    const services = { blocks: [{ type: "Text", props: { id: "t", text: "1–2 outfits — or more" } }] };
    const theirs = structuredClone(old);
    Object.assign(theirs.blocks[0].props, { text: "Our own words." });
    await world.db.insert(siteDocuments).values([
      { kind: "page", slug: "studios", title: "Our Studios", published: old, publishedBy: "owner@studio.test", draft: theirs },
      { kind: "page", slug: "services", title: "Photography", published: services, publishedBy: "owner@studio.test" },
    ]);
    await migrate();
    const rows = await world.db.select().from(siteDocuments).where(eq(siteDocuments.kind, "page"));
    const page = rows.find((row) => row.slug === "studios")!;
    expect(page.published).toEqual(studiosPage);
    expect((page.draft as typeof old).blocks[0].props).toMatchObject({ title: "Explore Our Studios", text: "Our own words." });
    expect(rows.find((row) => row.slug === "services")!.published).toEqual({ blocks: [{ type: "Text", props: { id: "t", text: "1-2 outfits - or more" } }] });
  });

  it("gives Studio Blanche the owners' description where it is the one the site gave it, and hyphens to the sessions", async () => {
    const original =
      "A bright, modern canvas for creative work. Featuring a white cyclorama wall, natural light, and a minimalist aesthetic designed for portraits, branding sessions, and editorial work.";
    await world.db.update(studios).set({ description: original }).where(eq(studios.slug, "blanche"));
    await world.db.update(studios).set({ description: "Paris – their words." }).where(eq(studios.slug, "paris"));
    const [session] = await world.db.select().from(photoPackages).limit(1);
    if (session) await world.db.update(photoPackages).set({ includes: "1–2 outfits" }).where(eq(photoPackages.id, session.id));
    await migrate();
    const rows = await world.db.select().from(studios);
    expect(rows.find((row) => row.slug === "blanche")!.description).toMatch(/^Studio Blanche is a bright, all-white space featuring a large cyclorama wall/);
    expect(rows.find((row) => row.slug === "paris")!.description).toBe("Paris - their words.");
    if (session) expect((await world.db.select().from(photoPackages).where(eq(photoPackages.id, session.id)))[0].includes).toBe("1-2 outfits");
  });
});
