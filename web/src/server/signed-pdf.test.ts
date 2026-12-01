import { PDFDocument } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { DEFAULT_FRAME } from "@/lib/site/frame";
import { signedPdf } from "./receipt-pdf";
import type { SignedRecord } from "./signed-record";

/** "Download PDF" of "View Signed Agreements" (the owners' Website Fixes of 2026-11-30, item 9). */
describe("the signed agreements as one PDF", () => {
  const record: SignedRecord = {
    ref: "VS-ABC234",
    customerName: "Cora Checkout",
    customerEmail: "cora@example.com",
    what: "Studio Dayglow, 2 hours",
    when: "Saturday, December 12, 2026, 10:00 AM - 12:00 PM",
    acceptedAt: "2026-11-30T20:15:00Z",
    initialed: [{ words: "I may bring my own photographer.", initials: "CC" }],
    answers: [{ label: "How many people are coming?", answer: "1-5" }],
    documents: [
      { id: "a", title: "Studio Policies", versionNumber: 1, acceptedAt: "2026-11-30T20:15:00Z", html: "<h2>Booking</h2><p>Be on time.</p>", paragraphs: null, note: null },
      { id: "b", title: "Equipment terms", versionNumber: 3, acceptedAt: "2026-11-30T20:15:00Z", html: null, paragraphs: ["Handle the lights with care."], note: null },
    ],
  };

  it("is a PDF of a page for who and when, then a page for each agreement, titled with the booking", async () => {
    const file = await signedPdf(record, DEFAULT_FRAME.business);
    expect(Buffer.from(file.subarray(0, 5)).toString("latin1")).toBe("%PDF-");
    const doc = await PDFDocument.load(file);
    expect(doc.getPageCount()).toBe(3);
    expect(doc.getTitle()).toBe("Signed agreements, VS-ABC234");
  });

  it("is made for a booking the studio made, with nothing accepted online", async () => {
    const file = await signedPdf({ ...record, acceptedAt: null, initialed: [], answers: [], documents: [] }, DEFAULT_FRAME.business);
    expect((await PDFDocument.load(file)).getPageCount()).toBe(1);
  });
});
