import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { studioHolds } from "@/db/schema";
import { loadDayAvailability, loadDaysAvailability } from "./availability";
import { createBlocks } from "./blocked-time";
import { loadCatalog } from "./catalog";
import { datesOfMonth, loadMonthFits } from "./month-availability";
import { blockPhotographer } from "./photography";
import { createTestWorld, expectOk, NOW, OWNER_EMAIL, type TestWorld } from "./testing";
import { localToUtc } from "./tz";

const h = (hours: number) => hours * 60;

/** Block studios for part of one day (src/server/blocked-time.ts). */
const block = (world: TestWorld, studioIds: string[], date: string, startMinute: number, endMinute: number) =>
  createBlocks(world.db, { studioIds, from: date, to: date, wholeDay: false, startMinute, endMinute, weekdays: [], reason: "", note: "" }, NOW);

describe("the days of a month a booking fits on (the owner's brief of 2026-11-22, item 3)", () => {
  let world: TestWorld;
  beforeAll(async () => {
    world = await createTestWorld();
  });
  afterAll(() => world.close());
  beforeEach(() => world.reset());

  // NOW is Saturday 2026-11-14. Wednesday the 18th is a weekday well inside the booking window.
  const DAY = "2026-11-18";
  const fits = async (studioIds: string[], minutes: number, month = "2026-11") => {
    const result = await loadMonthFits(world.db, await loadCatalog(world.db), { month, studioIds, durationMinutes: minutes, photography: false }, NOW);
    if (!result.ok) throw new Error(result.message);
    return result.days;
  };

  it("offers a day only for a length that fits on it, not for any free time that day", async () => {
    // Blanche is free on the 18th only from 2:00 to 3:30 PM: one hour and its clean-up gap fit, two hours do not.
    expect((await block(world, [world.ids.blanche], DAY, h(9), h(14))).ok).toBe(true);
    expect((await block(world, [world.ids.blanche], DAY, h(15.5), h(19))).ok).toBe(true);
    expect((await fits([world.ids.blanche], 60))[DAY]).toBe(true);
    expect((await fits([world.ids.blanche], 120))[DAY]).toBe(false);
    // The day after is free for either.
    expect((await fits([world.ids.blanche], 120))["2026-11-19"]).toBe(true);
  });

  it("booking by date: a day counts when any studio is free for the whole length (question 185)", async () => {
    const any = async (minutes: number) => {
      const result = await loadMonthFits(world.db, await loadCatalog(world.db), { month: "2026-11", studioIds: [], durationMinutes: minutes, photography: false, anyStudio: true }, NOW);
      if (!result.ok) throw new Error(result.message);
      return result.days;
    };
    // Blanche and Dayglow are taken all day on the 18th; Paris only from 2:00 to 3:30 PM is free.
    expect((await block(world, [world.ids.blanche, world.ids.dayglow], DAY, h(9), h(19))).ok).toBe(true);
    expect((await block(world, [world.ids.paris], DAY, h(9), h(14))).ok).toBe(true);
    expect((await block(world, [world.ids.paris], DAY, h(15.5), h(19))).ok).toBe(true);
    expect((await any(60))[DAY]).toBe(true);
    expect((await any(120))[DAY]).toBe(false);
    expect((await any(120))["2026-11-19"]).toBe(true);
    // Past days and no length stay closed, as for a chosen studio.
    expect((await any(60))["2026-11-13"]).toBe(false);
    const none = await loadMonthFits(world.db, await loadCatalog(world.db), { month: "2026-11", studioIds: [], durationMinutes: 0, photography: false, anyStudio: true }, NOW);
    expect(none.ok).toBe(false);
  });

  it("needs every studio of a bundle free at once", async () => {
    expect((await block(world, [world.ids.dayglow], DAY, h(9), h(19))).ok).toBe(true);
    expect((await fits([world.ids.paris], 60))[DAY]).toBe(true);
    expect((await fits([world.ids.paris, world.ids.dayglow], 60))[DAY]).toBe(false);
    expect((await fits([world.ids.paris, world.ids.dayglow], 60))["2026-11-19"]).toBe(true);
  });

  it("offers no day already past, and none beyond how far ahead bookings open", async () => {
    const november = await fits([world.ids.blanche], 60);
    expect(Object.keys(november)).toEqual(datesOfMonth("2026-11"));
    expect(november["2026-11-02"]).toBe(false);
    expect(november["2026-11-13"]).toBe(false);
    const far = await fits([world.ids.blanche], 60, "2028-01");
    expect(Object.values(far).every((day) => day === false)).toBe(true);
  });

  it("refuses what cannot be booked: Blanche and Dayglow without Paris, a length of nothing, no studio, no month", async () => {
    const catalog = await loadCatalog(world.db);
    const ask = (input: Partial<Parameters<typeof loadMonthFits>[2]>) =>
      loadMonthFits(world.db, catalog, { month: "2026-11", studioIds: [world.ids.blanche], durationMinutes: 60, photography: false, ...input }, NOW);
    expect(await ask({ studioIds: [world.ids.blanche, world.ids.dayglow] })).toEqual({ ok: false, message: "To book Blanche and Dayglow together, add Paris or choose a different combination." });
    expect((await ask({ durationMinutes: 0 })).ok).toBe(false);
    expect((await ask({ studioIds: [] })).ok).toBe(false);
    expect((await ask({ studioIds: ["00000000-0000-4000-8000-000000000000"] })).ok).toBe(false);
    expect((await ask({ month: "2026-13" })).ok).toBe(false);
    expect((await ask({ photography: true, durationMinutes: 7 })).ok).toBe(false);
    expect(datesOfMonth("2028-02")).toHaveLength(29);
  });

  // The code review of 2026-12-04: a month's days are read together, not each by itself.

  /** `db`, counting the queries started on it: each `select` and each raw query is one. */
  const counting = (db: Db) => {
    let queries = 0;
    const counted = new Proxy(db, {
      get(target, key) {
        if (key === "select" || key === "execute") queries++;
        const value: unknown = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    return { db: counted, queries: () => queries };
  };

  it("gives each day of a month what reading that day alone gives, a hold that runs over midnight on both of its days", async () => {
    // Blanche is taken from 5 PM on the 18th to 11 AM on the 19th in one hold (a block's, made longer here: the admin
    // blocks one day at a time), and for an hour on the 30th.
    const at = (date: string, minute: number) => localToUtc(date, minute).toISOString();
    expect((await block(world, [world.ids.blanche], DAY, h(17), h(18))).ok).toBe(true);
    await world.db.update(studioHolds).set({ occupied: sql`tstzrange(${at(DAY, h(17))}::timestamptz, ${at("2026-11-19", h(11))}::timestamptz, '[)')` });
    expect((await block(world, [world.ids.blanche, world.ids.paris], "2026-11-30", h(12), h(13))).ok).toBe(true);
    // In December the photographer has a session on the 2nd and an hour off on the 3rd.
    const owner = await world.addUser(OWNER_EMAIL, "owner", "Olivia");
    expectOk(await world.book({ photography: true, date: "2026-12-02", durationMinutes: 60 }));
    expectOk(await blockPhotographer(world.db, owner, { date: "2026-12-03", startMinute: h(14), endMinute: h(15), note: "" }));
    const catalog = await loadCatalog(world.db);

    for (const [month, options] of [
      ["2026-11", {}],
      ["2026-12", {}],
      ["2026-12", { withPhotographer: true }],
      ["2027-03", { withPhotographer: true, asAdmin: true }],
    ] as const) {
      const dates = datesOfMonth(month);
      const together = await loadDaysAvailability(world.db, catalog, dates, NOW, options);
      expect([...together.keys()]).toEqual(dates);
      for (const date of dates) expect(together.get(date), `${date} ${JSON.stringify(options)}`).toEqual(await loadDayAvailability(world.db, catalog, date, NOW, options));
    }

    const november = await loadDaysAvailability(world.db, catalog, datesOfMonth("2026-11"), NOW);
    const blancheOn = (date: string) => november.get(date)!.days.find((day) => day.studioId === world.ids.blanche)!.busy;
    expect(blancheOn(DAY)).toEqual([{ start: h(17), end: h(24) }]);
    expect(blancheOn("2026-11-19")).toEqual([{ start: 0, end: h(11) }]);
    expect(blancheOn("2026-11-20")).toEqual([]);
    expect(blancheOn("2026-11-30")).toEqual([{ start: h(12), end: h(13) }]);
    const december = await loadDaysAvailability(world.db, catalog, datesOfMonth("2026-12"), NOW, { withPhotographer: true });
    expect(december.get("2026-12-02")!.photographer!.busy).toEqual([{ start: h(10), end: h(11) + 15 }]);
    expect(december.get("2026-12-03")!.photographer!.busy).toEqual([{ start: h(14), end: h(15) }]);
    expect(december.get("2026-12-04")!.photographer!.busy).toEqual([]);
  });

  it("asks the database once for a month of a rental and four times for a month of sessions, as for a single day, and not at all for a month that is over", async () => {
    const catalog = await loadCatalog(world.db);
    const ask = async (input: Partial<Parameters<typeof loadMonthFits>[2]>) => {
      const counted = counting(world.db);
      expectOk(await loadMonthFits(counted.db, catalog, { month: "2026-12", studioIds: [world.ids.blanche], durationMinutes: 60, photography: false, ...input }, NOW));
      return counted.queries();
    };
    expect(await ask({})).toBe(1);
    expect(await ask({ studioIds: [world.ids.blanche, world.ids.paris] })).toBe(1);
    expect(await ask({ photography: true })).toBe(4);
    expect(await ask({ month: "2026-10" })).toBe(0);

    const day = counting(world.db);
    await loadDayAvailability(day.db, catalog, DAY, NOW, { withPhotographer: true });
    expect(day.queries()).toBe(4);
  });
});
