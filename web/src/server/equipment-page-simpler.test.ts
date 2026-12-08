import { readFileSync } from "node:fs";
import path from "node:path";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addons, siteDocuments } from "@/db/schema";
import { createTestWorld, type TestWorld } from "./testing";

/** Migration 0110: one lighting kit, no amenities, the angel wings among the equipment, and a simpler page (the owners, 2026-12-08). */
describe("the Equipment & Add-ons page made simpler", () => {
  let world: TestWorld;
  beforeAll(async () => {
    world = await createTestWorld();
  });
  afterAll(() => world.close());
  beforeEach(() => world.reset());

  const statements = readFileSync(path.join(process.cwd(), "drizzle", "0110_equipment_page_simpler.sql"), "utf8").split("--> statement-breakpoint");
  const migrate = async () => {
    for (const statement of statements) await world.db.execute(sql.raw(statement));
  };
  const heading = (id: string, eyebrow: string, text: string) => ({ type: "Heading", props: { id, eyebrow, text, line: true } });
  /** The page as migration 0105 left it. */
  const before = {
    blocks: [
      { type: "Banner", props: { id: "e-1", eyebrow: "Included and Extra", title: "Equipment & Add-ons", text: "What comes with every studio rental." } },
      {
        type: "Section",
        props: {
          id: "e-4",
          content: [
            heading("e-2", "Included and Reserved", "Lighting & Equipment"),
            {
              type: "EquipmentList",
              props: {
                id: "e-3",
                note: "All our continuous lights and lighting modifiers feature a standard Bowens mount, making it easy to mix and match equipment based on your creative needs. Additional equipment must be reserved when you book and is subject to availability. All equipment prices are per appointment, not per hour.",
              },
            },
          ],
        },
      },
      { type: "Section", props: { id: "e-7", when: "add-ons", content: [heading("e-5", "Extras", "Additional Props & Accessories"), { type: "AddonCards", props: { id: "e-6" } }] } },
    ],
  };

  it("leaves one lighting kit with a rental, hides the amenities, and moves the angel wings and the projector under Creative Props & Equipment", async () => {
    // As migrations 0099 and 0105 left them.
    await world.db.delete(addons).where(sql`${addons.slug} in ('studio-led-light', 'studio-softbox', 'projector', 'angel-wings')`);
    await world.db.insert(addons).values([
      { slug: "studio-led-light", name: "Continuous LED light", brandModel: "Godox or Neewer 60W series", priceCents: 0, category: "included", sortOrder: 901 },
      { slug: "studio-softbox", name: "Softbox", priceCents: 0, category: "included", sortOrder: 902 },
      { slug: "projector", name: "Projector", priceCents: 1000, category: "premium", groupName: "Creative Equipment", stock: 1, sortOrder: 909 },
      { slug: "equipment-paper-backdrops-1", name: "Paper backdrops", priceCents: 0, category: "included", sortOrder: 1001 },
      { slug: "equipment-my-own-1", name: "Steamer and iron", priceCents: 0, category: "included", sortOrder: 1002 },
      { slug: "angel-wings", name: "Angel Wings", priceCents: 4000, sortOrder: 3 },
    ]);
    await migrate();
    const row = async (slug: string) => (await world.db.select().from(addons).where(eq(addons.slug, slug)))[0];
    expect(await row("studio-led-light")).toMatchObject({ name: "Standard Lighting Kit", active: true, description: "One continuous LED light (Godox or Neewer 60W) with a 22-inch softbox and light stand." });
    expect(await row("studio-softbox")).toMatchObject({ active: false });
    expect(await row("equipment-paper-backdrops-1")).toMatchObject({ active: false });
    // What the owners added themselves stays.
    expect(await row("equipment-my-own-1")).toMatchObject({ active: true });
    expect(await row("angel-wings")).toMatchObject({ category: "premium", groupName: "Creative Props & Equipment", priceCents: 4000 });
    expect(await row("projector")).toMatchObject({ groupName: "Creative Props & Equipment" });
    const included = await world.db.select({ name: addons.name }).from(addons).where(and(eq(addons.category, "included"), eq(addons.active, true)));
    expect(included.map((item) => item.name).sort()).toEqual(["Standard Lighting Kit", "Steamer and iron"]);
  });

  it("takes the small headings and the add-ons' section off the page, in what is published and in a draft, once", async () => {
    await world.db.delete(siteDocuments).where(eq(siteDocuments.builtIn, "equipment"));
    // A draft where the owners changed the heading: it stays.
    const theirs = { blocks: [before.blocks[0], { type: "Section", props: { id: "e-4", content: [heading("e-2", "Gear", "Our gear")] } }] };
    await world.db.insert(siteDocuments).values({ kind: "page", slug: "equipment", builtIn: "equipment", title: "Equipment & Add-ons", published: before, publishedBy: "the site", draft: theirs, draftRevision: 2 });
    await migrate();
    const [page] = await world.db.select().from(siteDocuments).where(eq(siteDocuments.builtIn, "equipment"));
    expect(page.published).toEqual({
      blocks: [
        { type: "Banner", props: { ...before.blocks[0].props, eyebrow: "" } },
        {
          type: "Section",
          props: {
            id: "e-4",
            content: [
              {
                type: "EquipmentList",
                props: {
                  id: "e-3",
                  note: "All our continuous lights feature a standard Bowens mount and are compatible with our lighting modifiers. Additional equipment can be reserved when booking or added to an existing appointment, subject to availability. All equipment prices are per appointment, not per hour.",
                },
              },
            ],
          },
        },
      ],
    });
    expect((page.draft as typeof theirs).blocks[1]).toEqual(theirs.blocks[1]);
    await migrate();
    const [again] = await world.db.select().from(siteDocuments).where(eq(siteDocuments.builtIn, "equipment"));
    expect(again.published).toEqual(page.published);
  });
});
