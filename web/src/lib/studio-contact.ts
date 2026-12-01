import { telHref, type SiteFrame } from "./site/frame";

/**
 * How a client reaches the studio about a booking the website no longer changes (the owners' Website Fixes of
 * 2026-11-30, item 18: "Please contact us by phone, text, or Instagram DM ... Include clickable contact options"):
 * the phone number of the header, menu and footer, and the Instagram account of its social links, or the studio's own
 * when none is set.
 */
export interface StudioContact {
  phone: string;
  call: string;
  text: string;
  /** A direct message to the studio's Instagram account. */
  instagram: string;
}

/** The studio's Instagram account, while the website's social links have none (the old website's: @thevisuals.photostudio). */
export const STUDIO_INSTAGRAM = "https://www.instagram.com/thevisuals.photostudio/";

/** The owners' words, as they wrote them. */
export const CONTACT_FOR_CHANGES = "Need to make changes to your appointment? Please contact us by phone, text, or Instagram DM, and we'll be happy to assist you.";

/** "https://www.instagram.com/thevisuals.photostudio/" -> "https://ig.me/m/thevisuals.photostudio", which opens a message. */
export function instagramMessageHref(profile: string): string {
  const handle = /^https:\/\/(?:www\.)?instagram\.com\/([A-Za-z0-9._]{1,30})\/?(?:[?#].*)?$/i.exec(profile.trim())?.[1];
  return handle ? `https://ig.me/m/${handle}` : profile;
}

export function studioContact(frame: Pick<SiteFrame, "business" | "social">): StudioContact {
  const phone = frame.business.phone;
  const call = telHref(phone);
  const profile = frame.social.find((link) => link.network === "instagram")?.url ?? STUDIO_INSTAGRAM;
  return { phone, call, text: call.replace(/^tel:/, "sms:"), instagram: instagramMessageHref(profile) };
}
