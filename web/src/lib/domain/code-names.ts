/**
 * The names of the codes the site makes for a client (the owners, 2026-12-03): the first three letters of the client's
 * last name, two letters for the kind of code, and the day it was issued (MMDD), with hyphens: a rescheduling credit
 * issued to Jessica Smith on December 3 is SMI-RS-1203. The same name again (another year, or another Smith that day)
 * takes a number after it: SMI-RS-1203-2.
 *
 * Such a name can be guessed, so it is only given to a code tied to the client's email address: at checkout a code
 * works only with the address it was issued to.
 */

/** The two letters of each kind of code, in the owners' words. */
export const CODE_KIND_LETTERS = {
  rescheduling: "RS",
  studioCredit: "SC",
  cancellation: "CC",
  loyalty: "LR",
  giftCard: "GC",
  membership: "MB",
} as const;

export type CodeKindLetters = (typeof CODE_KIND_LETTERS)[keyof typeof CODE_KIND_LETTERS];

/** Words after a last name that are not the name ("Smith Jr."). */
const SUFFIXES = new Set(["JR", "SR", "II", "III", "IV", "V"]);

/**
 * The letters for a client: the first three of their last name, in capitals, accents taken off ("Hernández" is HER).
 * A one-word name is used as it is; a name of fewer letters gives fewer ("Li" is LI). With no letters at all, the part
 * of the email address before the @ stands in, and failing that "VIS".
 */
export function nameLetters(name: string, email = ""): string {
  const words = (text: string) =>
    text
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toUpperCase()
      .split(/[\s,]+/)
      .map((word) => word.replace(/[^A-Z]/g, ""))
      .filter((word) => word !== "");
  const named = words(name);
  while (named.length > 1 && SUFFIXES.has(named[named.length - 1])) named.pop();
  const last = named[named.length - 1] ?? words(email.split("@")[0].replace(/[._+-]+/g, " ")).join("");
  return last.slice(0, 3) || "VIS";
}

/** A code's name before any number: SMI-RS-1203. `day` is the studio's date of issue, YYYY-MM-DD. */
export function codeNameBase(letters: string, kind: CodeKindLetters, day: string): string {
  return `${letters}-${kind}-${day.slice(5, 7)}${day.slice(8, 10)}`;
}

/** The first of base, base-2, base-3 … that is not among `taken`. */
export function firstFreeName(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** Shaped like a name `codeNameBase` and `firstFreeName` give. */
export const NAMED_CODE = /^[A-Z]{1,3}-(?:RS|SC|CC|LR|GC|MB)-\d{4}(?:-\d+)?$/;
