import { readFileSync } from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { media, siteRedirects } from "@/db/schema";
import { renderToStaticMarkup } from "react-dom/server";
import type { AuthUser } from "./auth";
import { loadCatalog } from "./catalog";
import { deleteMedia, listMedia } from "./media";
import { ensureBuiltInPages, loadPublishedPage } from "./pages";
import { addSetupPhotos, deleteSetup, listSetups, moveSetupPhoto, removeSetupPhoto, saveSetup, type SetupInput } from "./setups";
import { importOldSetups, OLD_SETUPS } from "./old-setups";
import { createTestWorld, NOW, type TestWorld } from "./testing";
import { PageBlocks } from "@/components/site/PageBlocks";
import { localDateOf } from "./tz";

/** The studio's seasonal decor setups (the owner, 2026-11-28: "decor setup"; question 101 in ProjectLibrary.md). */
describe("seasonal setups", () => {
  let world: TestWorld;
  let owner: AuthUser;
  let manager: AuthUser;
  beforeAll(async () => {
    world = await createTestWorld();
  });
  afterAll(() => world.close());
  beforeEach(async () => {
    await world.reset();
    owner = await world.addUser("owner@studio.test", "owner");
    manager = await world.addUser("manager@studio.test", "manager");
  });

  const today = localDateOf(NOW);
  const addPicture = async (alt: string, name = "setup.jpg") =>
    (
      await world.db
        .insert(media)
        .values({ fileKey: `test/${name}`, filename: name, contentType: "image/jpeg", size: 1000, width: 800, height: 1000, alt, uploadedBy: "owner@studio.test" })
        .returning({ id: media.id })
    )[0].id;
  const christmas = (overrides: Partial<SetupInput> = {}): SetupInput => ({
    name: "Christmas 2026",
    studioId: world.ids.paris,
    startsOn: today,
    endsOn: "2099-01-02",
    description: "A warm, romantic Christmas space.",
    highlights: ["A classic Christmas fireplace moment.", "  ", "A rich red holiday corner."],
    fixed: true,
    ...overrides,
  });

  it("are the owners' to add and change, with an address made once from the name and the studio", async () => {
    const added = await saveSetup(world.db, owner, null, christmas());
    expect(added).toMatchObject({ ok: true, slug: "christmas-2026-paris" });
    const dayglow = await saveSetup(world.db, owner, null, christmas({ studioId: world.ids.dayglow }));
    expect(dayglow).toMatchObject({ ok: true, slug: "christmas-2026-dayglow" });
    expect(await saveSetup(world.db, owner, null, christmas())).toMatchObject({ ok: true, slug: "christmas-2026-paris-2" });
    if (!added.ok) throw new Error("not added");
    // Renamed, it keeps its address: links to it keep working.
    expect(await saveSetup(world.db, owner, added.id, christmas({ name: "Holidays 2026" }))).toEqual({ ok: true, id: added.id, slug: "christmas-2026-paris" });
    const renamed = (await listSetups(world.db)).find((setup) => setup.id === added.id);
    expect(renamed).toMatchObject({ name: "Holidays 2026", highlights: ["A classic Christmas fireplace moment.", "A rich red holiday corner."], fixed: true });

    expect(await saveSetup(world.db, manager, null, christmas())).toEqual({ ok: false, message: "Only an owner can change the seasonal setups." });
    expect(await saveSetup(world.db, owner, null, christmas({ endsOn: "2020-01-01", startsOn: "2020-02-01" }))).toEqual({ ok: false, message: "The last day comes before the first." });
    expect(await saveSetup(world.db, owner, null, christmas({ name: " " }))).toMatchObject({ ok: false });
    expect(await saveSetup(world.db, owner, null, christmas({ studioId: "not-a-studio" }))).toEqual({ ok: false, message: "Choose the studio the setup is in." });
    expect(await saveSetup(world.db, owner, null, christmas({ startsOn: "next week" }))).toEqual({ ok: false, message: "Choose the first and the last day of the setup." });
    expect(await deleteSetup(world.db, manager, added.id)).toMatchObject({ ok: false });
    expect(await deleteSetup(world.db, owner, added.id)).toEqual({ ok: true });
    expect((await listSetups(world.db)).map((setup) => setup.slug)).toEqual(["christmas-2026-dayglow", "christmas-2026-paris-2"]);
  });

  it("have pictures in the owners' order, which the media library will not delete while they are shown", async () => {
    const saved = await saveSetup(world.db, owner, null, christmas());
    if (!saved.ok) throw new Error("not saved");
    const [a, b, c] = [await addPicture("The fireplace"), await addPicture("The red corner"), await addPicture("The tree")];
    const blank = await addPicture(" ", "untitled.jpg");
    expect(await addSetupPhotos(world.db, owner, saved.id, [a, b])).toEqual({ ok: true });
    expect(await addSetupPhotos(world.db, owner, saved.id, [b, c])).toEqual({ ok: true });
    expect(await addSetupPhotos(world.db, owner, saved.id, [blank])).toMatchObject({ ok: false, message: /^Say what the picture untitled\.jpg shows first/ });
    expect(await moveSetupPhoto(world.db, owner, saved.id, c, -1)).toEqual({ ok: true });
    expect((await listSetups(world.db))[0].photos).toEqual([a, c, b]);
    expect(await removeSetupPhoto(world.db, owner, saved.id, a)).toEqual({ ok: true });
    expect((await listSetups(world.db))[0].photos).toEqual([c, b]);

    expect((await listMedia(world.db, owner))!.find((item) => item.id === c)!.uses).toEqual([{ where: "setup", name: "Christmas 2026" }]);
    expect(await deleteMedia(world.db, owner, c)).toMatchObject({ ok: false });
    expect(await deleteMedia(world.db, owner, a)).toMatchObject({ ok: true });
    // Deleting the setup frees its pictures.
    expect(await deleteSetup(world.db, owner, saved.id)).toEqual({ ok: true });
    expect(await deleteMedia(world.db, owner, c)).toMatchObject({ ok: true });
  });

  it("reach the booking screen while they are in a studio or to come, and the Styled Setups page always", async () => {
    await saveSetup(world.db, owner, null, christmas());
    await saveSetup(world.db, owner, null, christmas({ name: "Summer 2020", studioId: world.ids.blanche, startsOn: "2020-06-20", endsOn: "2020-09-29" }));
    const catalog = await loadCatalog(world.db);
    expect(catalog.setups?.map((setup) => setup.name)).toEqual(["Christmas 2026"]);

    // The page, as built: the current one in full with a button that books its studio, the past one smaller.
    await ensureBuiltInPages(world.db, NOW);
    const page = (await loadPublishedPage(world.db, "styled-setups", NOW))!;
    expect(page.site.setups?.map((setup) => setup.name)).toEqual(["Summer 2020", "Christmas 2026"]);
    const html = renderToStaticMarkup(<PageBlocks blocks={page.content.blocks} site={page.site} />);
    expect(html).toContain("<h2>Current setups</h2>");
    expect(html).toContain('id="christmas-2026-paris"');
    expect(html).toContain("A classic Christmas fireplace moment.");
    expect(html).toContain("Please note: this setup is fixed in the room and cannot be moved during your appointment.");
    expect(html).toContain('href="/book?studio=paris"');
    expect(html).toContain("<h2>Past setups</h2>");
    expect(html).not.toContain("Upcoming setups");
  });

  it("take the old website's addresses from migration 0090, where they are still as 0074 gave them", async () => {
    const run = async () => {
      for (const statement of readFileSync(path.join(process.cwd(), "drizzle", "0090_setups_old_addresses.sql"), "utf8").split("--> statement-breakpoint")) {
        await world.db.execute(sql.raw(statement));
      }
    };
    await world.db.insert(siteRedirects).values([
      { fromPath: "/styled-setups", toPath: "/studios" },
      { fromPath: "/christmas-2026-paris", toPath: "/" },
      { fromPath: "/christmas-2026-dayglow", toPath: "/contact" }, // the owners chose this one
    ]);
    await run();
    await run();
    const to = async (from: string) => (await world.db.select().from(siteRedirects).where(eq(siteRedirects.fromPath, from)))[0]?.toPath;
    expect(await to("/styled-setups")).toBeUndefined();
    expect(await to("/christmas-2026-paris")).toBe("/styled-setups#christmas-2026-paris");
    expect(await to("/christmas-2026-dayglow")).toBe("/contact");
  });
});

describe("the old website's seasonal setups", () => {
  let world: TestWorld;
  beforeAll(async () => {
    world = await createTestWorld();
  });
  afterAll(() => world.close());
  beforeEach(() => world.reset());

  it("come in once, with the pictures the library holds for them, and never over the owners' own", async () => {
    const owner = await world.addUser("owner@studio.test", "owner");
    const picture = async (name: string) =>
      (await world.db.insert(media).values({ fileKey: `test/${name}`, filename: name, contentType: "image/jpeg", size: 1, width: 800, height: 1000, alt: name, uploadedBy: "owner@studio.test" }).returning({ id: media.id }))[0].id;
    const paris = [await picture("christmas-2026-studio-paris-02.jpg"), await picture("christmas-2026-studio-paris-01.png")];
    const summer = await picture("seasonal-setup-01.jpg");
    const report = await importOldSetups(world.db, owner);
    expect(report).toHaveLength(OLD_SETUPS.length);
    expect(report[0]).toBe("Christmas 2026, paris: added as christmas-2026-paris, 2 pictures.");
    const setups = await listSetups(world.db);
    expect(setups.find((setup) => setup.slug === "christmas-2026-paris")).toMatchObject({ startsOn: "2026-10-05", endsOn: "2027-01-02", photos: [paris[1], paris[0]], fixed: true });
    expect(setups.find((setup) => setup.slug === "summer-2026-paris")!.photos).toEqual([summer]);
    expect(setups.find((setup) => setup.slug === "christmas-2025-dayglow")!.photos).toEqual([]);
    expect(await importOldSetups(world.db, owner)).toEqual(["Setups are there already: nothing imported."]);
  });
});
