import { describe, expect, it } from "vitest";
import { DEFAULT_FRAME } from "./site/frame";
import { instagramMessageHref, STUDIO_INSTAGRAM, studioContact } from "./studio-contact";

describe("the ways a client reaches the studio about a booking (Website Fixes of 2026-11-30, item 18)", () => {
  it("are the header's phone number, as a call and a text, and the studio's Instagram as a message", () => {
    expect(studioContact(DEFAULT_FRAME)).toEqual({
      phone: "(407) 663-6109",
      call: "tel:+14076636109",
      text: "sms:+14076636109",
      instagram: "https://ig.me/m/thevisuals.photostudio",
    });
  });

  it("follow the Instagram link the owners set, and keep a link that names no account as it is", () => {
    const frame = { ...DEFAULT_FRAME, social: [{ network: "instagram" as const, url: "https://instagram.com/another.studio?hl=en" }] };
    expect(studioContact(frame).instagram).toBe("https://ig.me/m/another.studio");
    expect(instagramMessageHref("https://www.instagram.com/")).toBe("https://www.instagram.com/");
    expect(instagramMessageHref(STUDIO_INSTAGRAM)).toBe("https://ig.me/m/thevisuals.photostudio");
  });
});
