import sharp from "sharp";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { inPersonSignatures, signingSessions } from "@/db/schema";
import { getAppointment } from "./appointments";
import type { AuthUser } from "./auth";
import { publishAgreement, saveAgreement, saveQuestion, type QuestionInput } from "./booking-forms";
import { inPersonSummaries, recordSigning, signedInPerson, signingScreen, startSigning, type SigningInput } from "./in-person";
import { inPersonPdf } from "./receipt-pdf";
import { createTestWorld, expectOk, minutesAfter, NOW, type TestWorld } from "./testing";
import { loadBusiness } from "./website";

let world: TestWorld;
let owner: AuthUser;
let ann: AuthUser; // Studio Attendant
let jane: AuthUser; // a customer
let signature: string;
beforeAll(async () => {
  world = await createTestWorld();
  // A signature as the screen sends it: a PNG drawn on a canvas.
  const png = await sharp({ create: { width: 120, height: 40, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } })
    .composite([{ input: Buffer.from('<svg width="120" height="40"><path d="M5 30 C 30 5, 60 35, 115 10" stroke="black" stroke-width="3" fill="none"/></svg>') }])
    .png()
    .toBuffer();
  signature = `data:image/png;base64,${png.toString("base64")}`;
});
afterAll(() => world.close());
beforeEach(async () => {
  await world.reset();
  owner = await world.addUser("owner@studio.test", "owner", "Olivia");
  ann = await world.addUser("ann@studio.test", "manager", "Ann");
  jane = await world.addUser("jane@example.com", "customer", "Jane");
});

const statement = (label: string, inPerson: boolean): QuestionInput & { inPerson: boolean } => ({
  label,
  help: "",
  kind: "initials",
  options: [],
  required: true,
  studioIds: [],
  forRentals: true,
  forPhotography: true,
  forContent: true,
  startsOn: "",
  endsOn: "",
  inPerson,
});

const input = (overrides: Partial<SigningInput> = {}): SigningInput => ({
  firstName: "Jane",
  lastName: "Smith",
  email: "jane@example.com",
  phone: "407-555-0100",
  initials: {},
  accepted: [],
  signature,
  ...overrides,
});

/** The owners' Website Fixes of 2026-12-01, item 5. */
describe("signing the agreement in person", () => {
  it("shows the client what the owners marked for signing in person, filled in from the booking, and keeps what they signed", async () => {
    // Booked online first: an agreement that is on would be asked at checkout too.
    const booked = expectOk(await world.book());
    const noShow = expectOk(await saveQuestion(world.db, null, statement("I understand the no-show policy.", true)));
    expectOk(await saveQuestion(world.db, null, statement("I understand the cancellation policy.", false)));
    const waiver = expectOk(await saveAgreement(world.db, null, { title: "Studio Waiver", draft: "I use the studio at my own risk.\n\nI keep the studio clean.", studioIds: [], forRentals: true, forPhotography: true, forContent: true, inPerson: true }));
    expectOk(await publishAgreement(world.db, waiver.id, "owner@studio.test", NOW));

    const opened = await startSigning(world.db, ann, booked.ref, NOW);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const screen = (await signingScreen(world.db, opened.token, NOW))!;
    expect(screen).toMatchObject({ ref: booked.ref, firstName: "Jane", lastName: "Smith", email: "jane@example.com", phone: "407-555-0100", what: "Studio Blanche, 2 hours" });
    expect(screen.statements).toEqual([{ questionId: noShow.id, label: "I understand the no-show policy." }]);
    expect(screen.documents).toEqual([{ title: "Studio Waiver", number: 1, body: "I use the studio at my own risk.\n\nI keep the studio clean." }]);

    // Everything is asked for before anything is kept.
    expect(await recordSigning(world.db, opened.token, input({ accepted: [true] }), NOW, "iPad")).toEqual({ ok: false, message: "Please write your initials beside each statement." });
    expect(await recordSigning(world.db, opened.token, input({ initials: { [noShow.id]: "JS" } }), NOW, "iPad")).toEqual({ ok: false, message: "Please tick that you have read and agree to each agreement." });
    expect(await recordSigning(world.db, opened.token, input({ initials: { [noShow.id]: "JS" }, accepted: [true], signature: "" }), NOW, "iPad")).toEqual({ ok: false, message: "Please sign in the box with your finger." });
    expect(await recordSigning(world.db, opened.token, input({ initials: { [noShow.id]: "JS" }, accepted: [true], lastName: " " }), NOW, "iPad")).toEqual({ ok: false, message: "Please write your first and last name." });
    expect(await world.db.select().from(inPersonSignatures)).toEqual([]);

    const at = minutesAfter(NOW, 5);
    expect(await recordSigning(world.db, opened.token, input({ initials: { [noShow.id]: "JS" }, accepted: [true], phone: "407-555-0199" }), at, "iPad Safari")).toEqual({ ok: true });
    const [kept] = await signedInPerson(world.db, booked.ref);
    expect(kept).toMatchObject({
      firstName: "Jane",
      lastName: "Smith",
      phone: "407-555-0199",
      initialed: [{ label: "I understand the no-show policy.", initials: "JS" }],
      documents: [{ title: "Studio Waiver", number: 1 }],
      signedAt: at.toISOString(),
      openedBy: "ann@studio.test",
      signature,
    });

    // The link signs once.
    expect(await signingScreen(world.db, opened.token, at)).toBeNull();
    expect(await recordSigning(world.db, opened.token, input({ initials: { [noShow.id]: "JS" }, accepted: [true] }), at, "iPad")).toMatchObject({ ok: false });
    expect(await inPersonSummaries(world.db, (await world.db.select().from(signingSessions))[0].bookingId)).toEqual([{ id: kept.id, name: "Jane Smith", signedAt: at.toISOString() }]);
    // The appointment says so.
    expect((await getAppointment(world.db, owner, booked.ref, at))!.inPerson).toEqual([{ id: kept.id, name: "Jane Smith", signedAt: at.toISOString() }]);

    // Its PDF, with the signature in it.
    const pdf = await inPersonPdf(kept, booked.ref, await loadBusiness(world.db));
    expect(Buffer.from(pdf.slice(0, 5)).toString()).toBe("%PDF-");
  });

  it("opens only for the studio's team, for a confirmed booking, for 30 minutes", async () => {
    const booked = expectOk(await world.book());
    expect(await startSigning(world.db, jane, booked.ref, NOW)).toEqual({ ok: false, message: "Only the studio's team can open a signing screen." });
    expect(await startSigning(world.db, ann, "VS-NOPE22", NOW)).toEqual({ ok: false, message: "Booking not found." });
    const opened = await startSigning(world.db, owner, booked.ref, NOW);
    if (!opened.ok) throw new Error("not opened");
    expect(await signingScreen(world.db, opened.token, minutesAfter(NOW, 29))).not.toBeNull();
    expect(await signingScreen(world.db, opened.token, minutesAfter(NOW, 31))).toBeNull();
    expect(await signingScreen(world.db, "not-a-token", NOW)).toBeNull();
    // Only the hash of the link is kept.
    const [session] = await world.db.select().from(signingSessions).where(eq(signingSessions.createdBy, "owner@studio.test"));
    expect(session.tokenHash).not.toContain(opened.token);
  });
});
