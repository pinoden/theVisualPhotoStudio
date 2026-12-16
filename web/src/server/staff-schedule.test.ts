import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { emailOutbox, staffScheduleShifts, staffUnavailable, users } from "@/db/schema";
import { removeStaff, setManagesSchedule } from "./admin";
import type { AuthUser } from "./auth";
import { assignShifts, loadSchedule, markUnavailable, removeShift, removeUnavailable, updateShift } from "./staff-schedule";
import { createTestWorld, type TestWorld } from "./testing";

/** The Staff Schedule (question 163): each person's own availability, and shifts assigned by those who manage it. */
let world: TestWorld;
let owner: AuthUser;
let amy: AuthUser;
let pat: AuthUser;

const TODAY = { today: "2026-12-03", scheduleUrl: "https://studio.test/admin/schedule" };
const AT = { ...TODAY, at: new Date("2026-12-03T15:00:00Z") };
const SPAN = { from: "2026-12-01", today: "2026-12-03" };
const allDay = { wholeDay: true, startMinute: null, endMinute: null, note: "" };

beforeAll(async () => {
  world = await createTestWorld();
});
afterAll(() => world.close());
beforeEach(async () => {
  await world.reset();
  owner = await world.addUser("owner@studio.test", "owner", "Olivia");
  amy = await world.addUser("amy@studio.test", "manager", "Amy");
  pat = await world.addUser("pat@studio.test", "photographer", "Pat");
});

describe("the staff schedule", () => {
  it("lets a staff member mark days and hours they can't work, several at once, and take them back", async () => {
    const marked = await markUnavailable(world.db, amy, { userId: amy.id, days: ["2026-12-10", "2026-12-11", "2026-12-10"], ...allDay, note: " Trip " }, TODAY);
    expect(marked).toEqual({ ok: true, count: 2, warnings: [] });
    const hours = await markUnavailable(world.db, amy, { userId: amy.id, days: ["2026-12-12"], wholeDay: false, startMinute: 9 * 60, endMinute: 13 * 60, note: "" }, TODAY);
    expect(hours.ok).toBe(true);
    // A day already off all day is left as it is.
    expect(await markUnavailable(world.db, amy, { userId: amy.id, days: ["2026-12-10"], ...allDay }, TODAY)).toEqual({ ok: true, count: 0, warnings: [] });

    const view = (await loadSchedule(world.db, amy, SPAN))!;
    expect(view.manages).toBe(false);
    expect(view.members.map((member) => member.name)).toEqual(["Amy"]);
    expect(view.unavailable.map((row) => [row.day, row.startMinute, row.note])).toEqual([
      ["2026-12-10", null, "Trip"],
      ["2026-12-11", null, "Trip"],
      ["2026-12-12", 540, ""],
    ]);

    expect(await removeUnavailable(world.db, amy, view.unavailable[0].id)).toBe(true);
    expect((await loadSchedule(world.db, amy, SPAN))!.unavailable).toHaveLength(2);
  });

  it("refuses days that have passed, hours the wrong way round, and someone else's availability", async () => {
    expect(await markUnavailable(world.db, amy, { userId: amy.id, days: ["2026-12-02"], ...allDay }, TODAY)).toMatchObject({ ok: false });
    expect(await markUnavailable(world.db, amy, { userId: amy.id, days: [], ...allDay }, TODAY)).toMatchObject({ ok: false, message: "Tick at least one day on the calendar." });
    expect(
      await markUnavailable(world.db, amy, { userId: amy.id, days: ["2026-12-10"], wholeDay: false, startMinute: 600, endMinute: 540, note: "" }, TODAY),
    ).toMatchObject({ ok: false });
    expect(await markUnavailable(world.db, amy, { userId: pat.id, days: ["2026-12-10"], ...allDay }, TODAY)).toMatchObject({ ok: false });

    await markUnavailable(world.db, pat, { userId: pat.id, days: ["2026-12-10"], ...allDay }, TODAY);
    const [patsDay] = await world.db.select().from(staffUnavailable);
    expect(await removeUnavailable(world.db, amy, patsDay.id)).toBe(false);
  });

  it("lets the owners see everyone and assign, change and remove shifts; a staff member sees only their own", async () => {
    await markUnavailable(world.db, pat, { userId: pat.id, days: ["2026-12-11"], wholeDay: false, startMinute: 600, endMinute: 720, note: "Dentist" }, TODAY);
    const assigned = await assignShifts(world.db, owner, { userId: pat.id, days: ["2026-12-10", "2026-12-11"], startMinute: 9 * 60, endMinute: 17 * 60, note: "" }, TODAY);
    // Allowed, but the time Pat marked is pointed out.
    expect(assigned).toEqual({ ok: true, count: 2, warnings: ["Pat marked this time as unavailable: 2026-12-11."] });
    expect(await assignShifts(world.db, owner, { userId: amy.id, days: ["2026-12-10"], startMinute: 13 * 60, endMinute: 19 * 60, note: "Close" }, TODAY)).toMatchObject({ ok: true });
    // The same person can't have two shifts at once.
    expect(await assignShifts(world.db, owner, { userId: pat.id, days: ["2026-12-10"], startMinute: 16 * 60, endMinute: 18 * 60, note: "" }, TODAY)).toMatchObject({ ok: false });

    const everyone = (await loadSchedule(world.db, owner, SPAN))!;
    expect(everyone.manages).toBe(true);
    expect(everyone.onSchedule).toBe(false);
    expect(everyone.members.map((member) => member.name)).toEqual(["Amy", "Pat"]);
    expect(everyone.shifts).toHaveLength(3);

    const pats = (await loadSchedule(world.db, pat, SPAN))!;
    expect(pats.shifts.map((shift) => shift.day)).toEqual(["2026-12-10", "2026-12-11"]);
    expect(pats.unavailable).toHaveLength(1);

    const first = everyone.shifts.find((shift) => shift.userId === pat.id)!;
    expect(await updateShift(world.db, owner, { id: first.id, userId: amy.id, day: "2026-12-12", startMinute: 600, endMinute: 900, note: "Swap" }, AT)).toMatchObject({ ok: true });
    expect((await loadSchedule(world.db, amy, SPAN))!.shifts.map((shift) => [shift.day, shift.startMinute, shift.note])).toEqual([
      ["2026-12-10", 780, "Close"],
      ["2026-12-12", 600, "Swap"],
    ]);
    expect(await removeShift(world.db, owner, first.id, TODAY)).toBe(true);
    expect(await world.db.select().from(staffScheduleShifts)).toHaveLength(2);
  });

  it("lets the people the owners choose manage the schedule, one by one (question 179)", async () => {
    expect(await assignShifts(world.db, amy, { userId: pat.id, days: ["2026-12-10"], startMinute: 540, endMinute: 600, note: "" }, TODAY)).toEqual({
      ok: false,
      message: "You can't assign shifts.",
    });
    expect(await setManagesSchedule(world.db, amy.id, true)).toBe(true);
    expect(await assignShifts(world.db, amy, { userId: pat.id, days: ["2026-12-10"], startMinute: 540, endMinute: 600, note: "" }, TODAY)).toMatchObject({ ok: true });
    const view = (await loadSchedule(world.db, amy, SPAN))!;
    expect(view.manages).toBe(true);
    expect(view.onSchedule).toBe(true);
    // Not every attendant or photographer with her: Pat was not chosen.
    expect((await loadSchedule(world.db, pat, SPAN))!.manages).toBe(false);
    // Taken back, and gone with the person's access.
    expect(await setManagesSchedule(world.db, amy.id, false)).toBe(true);
    expect((await loadSchedule(world.db, amy, SPAN))!.manages).toBe(false);
    expect(await setManagesSchedule(world.db, pat.id, true)).toBe(true);
    await removeStaff(world.db, pat.id);
    const [after] = await world.db.select({ manages: users.managesSchedule }).from(users).where(eq(users.id, pat.id));
    expect(after.manages).toBe(false);
  });

  it("takes someone off the schedule when they are removed from the staff", async () => {
    await markUnavailable(world.db, pat, { userId: pat.id, days: ["2026-12-10"], ...allDay }, TODAY);
    await assignShifts(world.db, owner, { userId: pat.id, days: ["2026-12-11"], startMinute: 540, endMinute: 600, note: "" }, TODAY);
    await removeStaff(world.db, pat.id);
    expect(await world.db.select().from(staffUnavailable)).toEqual([]);
    expect(await world.db.select().from(staffScheduleShifts)).toEqual([]);
    expect((await loadSchedule(world.db, owner, SPAN))!.members.map((member) => member.name)).toEqual(["Amy"]);
    expect(await loadSchedule(world.db, { id: "x", email: "c@example.com", name: "", role: "customer" }, SPAN)).toBeNull();
  });

  it("emails a staff member when a shift is assigned, changed, given to someone else or removed (the owners, 2026-12-15)", async () => {
    // Emails of one change are queued at the same moment: read them as a set.
    const sent = async () => (await world.emails("staff_shift")).map((email) => [email.toEmail, email.subject, email.body] as const);
    const subjects = async () => (await sent()).map(([to, subject]) => `${to}: ${subject}`).sort();

    await assignShifts(world.db, owner, { userId: pat.id, days: ["2026-12-10", "2026-12-11"], startMinute: 9 * 60, endMinute: 13 * 60, note: "Open" }, TODAY);
    expect(await subjects()).toEqual([
      "pat@studio.test: Your shift on Friday, December 11, 2026: assigned",
      "pat@studio.test: Your shift on Thursday, December 10, 2026: assigned",
    ]);
    const [, , body] = (await sent())[0];
    expect(body).toContain("9:00 AM to 1:00 PM (Open)");
    expect(body).toContain("https://studio.test/admin/schedule");

    const shifts = await world.db.select().from(staffScheduleShifts);
    const tenth = shifts.find((shift) => shift.day === "2026-12-10")!;
    const eleventh = shifts.find((shift) => shift.day === "2026-12-11")!;
    await world.db.delete(emailOutbox);
    await updateShift(world.db, owner, { id: tenth.id, userId: pat.id, day: "2026-12-10", startMinute: 10 * 60, endMinute: 13 * 60, note: "Open" }, AT);
    const changed = await sent();
    expect(changed.map(([to, subject]) => [to, subject])).toEqual([["pat@studio.test", "Your shift on Thursday, December 10, 2026: changed"]]);
    expect(changed[0][2]).toContain("Now 10:00 AM to 1:00 PM (Open). It was 9:00 AM to 1:00 PM (Open).");
    // Saved again unchanged: nothing to tell.
    await updateShift(world.db, owner, { id: tenth.id, userId: pat.id, day: "2026-12-10", startMinute: 10 * 60, endMinute: 13 * 60, note: "Open" }, AT);
    expect(await sent()).toHaveLength(1);

    // Given to Amy: Pat hears it was removed, Amy that it is hers.
    await world.db.delete(emailOutbox);
    await updateShift(world.db, owner, { id: eleventh.id, userId: amy.id, day: "2026-12-11", startMinute: 9 * 60, endMinute: 13 * 60, note: "Open" }, AT);
    expect(await subjects()).toEqual([
      "amy@studio.test: Your shift on Friday, December 11, 2026: assigned",
      "pat@studio.test: Your shift on Friday, December 11, 2026: removed",
    ]);

    await world.db.delete(emailOutbox);
    await removeShift(world.db, owner, tenth.id, TODAY);
    expect(await subjects()).toEqual(["pat@studio.test: Your shift on Thursday, December 10, 2026: removed"]);
  });
});
