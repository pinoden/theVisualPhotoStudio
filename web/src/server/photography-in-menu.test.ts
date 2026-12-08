import { readFileSync } from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { siteDocuments, siteVersions } from "@/db/schema";
import { DEFAULT_FRAME, parseFrame, type SiteFrame } from "@/lib/site/frame";
import { createTestWorld, type TestWorld } from "./testing";

/** Migration 0106: Photography in the main menu, after Rates (the owners' answers of 2026-12-08, 16). */
describe("Photography in the main menu", () => {
  let world: TestWorld;
  beforeAll(async () => {
    world = await createTestWorld();
  });
  afterAll(() => world.close());
  beforeEach(() => world.reset());

  const statements = readFileSync(path.join(process.cwd(), "drizzle", "0106_photography_in_menu.sql"), "utf8").split("--> statement-breakpoint");
  const migrate = async () => {
    for (const statement of statements) await world.db.execute(sql.raw(statement));
  };
  /** The frame as it stood before: Photography under Info, after Equipment & Add-ons. */
  const before = (frame: SiteFrame, label = "Photography"): SiteFrame => ({
    ...frame,
    menu: frame.menu
      .filter((item) => item.href !== "/services")
      .map((item) =>
        item.label === "Info"
          ? { ...item, children: [...item.children.slice(0, 2), { label, href: "/services" }, ...item.children.slice(2)] }
          : item,
      ),
  });
  const read = async () => (await world.db.select().from(siteDocuments).where(eq(siteDocuments.kind, "frame")))[0];

  it("moves the link from Info to after Rates, with its label, in the published frame and the draft, once", async () => {
    const draft = before(DEFAULT_FRAME, "Our Photographer");
    await world.db.insert(siteDocuments).values({ kind: "frame", published: before(DEFAULT_FRAME), publishedBy: "owner@studio.test", draft, draftRevision: 2 });
    await migrate();
    const row = await read();
    const published = parseFrame(row.published);
    expect(published).toEqual(DEFAULT_FRAME);
    expect(row.publishedBy).toBe("the site");
    const changed = parseFrame(row.draft);
    expect(changed.menu.map((item) => item.label)).toEqual(["Our Studios", "Rates", "Our Photographer", "Memberships", "Seasonal Setups", "Info", "Contact", "Log In"]);
    expect(row.draftRevision).toBe(3);
    expect((await world.db.select().from(siteVersions)).map((version) => version.note)).toEqual(["Photography in the main menu"]);

    await migrate();
    expect((await read()).published).toEqual(row.published);
    expect(await world.db.select().from(siteVersions)).toHaveLength(1);
  });

  it("goes before Info in a menu without Rates, and leaves a full menu, or one that has it already, alone", async () => {
    const old = before(DEFAULT_FRAME);
    const noRates = { ...old, menu: old.menu.filter((item) => item.href !== "/rates") };
    await world.db.insert(siteDocuments).values({ kind: "frame", published: noRates, publishedBy: "owner@studio.test" });
    await migrate();
    expect(parseFrame((await read()).published).menu.map((item) => item.label)).toEqual(["Our Studios", "Memberships", "Seasonal Setups", "Photography", "Info", "Contact", "Log In"]);

    await world.reset();
    const full = { ...old, menu: [...old.menu, { label: "Gift cards", href: "/gift", children: [] }] };
    await world.db.insert(siteDocuments).values({ kind: "frame", published: full, publishedBy: "owner@studio.test" });
    await migrate();
    expect((await read()).published).toEqual(full);

    await world.reset();
    const both = { ...old, menu: [{ label: "Photos", href: "/services", children: [] }, ...old.menu] };
    await world.db.insert(siteDocuments).values({ kind: "frame", published: both, publishedBy: "owner@studio.test" });
    await migrate();
    expect((await read()).published).toEqual(both);
  });
});
