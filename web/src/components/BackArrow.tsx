"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { useStarted } from "./use-started";

/** The pages of this site seen in this tab, as far as going back is concerned: the last address, and how many before it. */
const KEY = "vs-back";
type Seen = { last: string; depth: number; back?: boolean };

const read = (): Seen | null => {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Seen) : null;
  } catch {
    return null;
  }
};
const write = (seen: Seen) => {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(seen));
  } catch {
    // Storage refused (a private window): the arrow then goes to the home page.
  }
};

/**
 * A small back arrow at the top left of each subpage (the owners' Website Fixes of 2026-11-30, item 12: "Clicking the
 * arrow should return the user to the previous page while preserving any selected filters, calendar dates, or entered
 * information where applicable"). It goes back in the browser's history, which brings the page back as it was, its
 * address's filters and dates with it, when a page of this site came before it in this tab; otherwise (a page opened on
 * its own, from a link elsewhere) to `home`. The tab's pages are counted in its session storage, so that going back
 * never leaves the site.
 *
 * `place` "site": on the website's pages, none on the home page nor in the admin, which has its own (`place` "admin",
 * beside each page's title, none on the Overview).
 *
 * The website's arrow is drawn once the page has started in the browser, not in the server's HTML. A link clicked while
 * the page is still starting is followed at once (React replays the click), so the address can already be the next
 * page's when the arrow starts: drawn from it, the arrow would not match the server's HTML of the page before (CI, in
 * WebKit, twice on 2026-12-04: the home page, then /book). It sits above the page, so drawing it late moves nothing, and
 * it needs the page's code to work anyway. The admin's stays in the HTML: it sits in the title's line.
 */
export function BackArrow({ place }: { place: "site" | "admin" }) {
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const started = useStarted();
  const here = query ? `${pathname}?${query}` : pathname;

  // Each new address of this site in this tab adds one page to go back to; one reached by the arrow takes one away.
  useEffect(() => {
    const seen = read();
    if (!seen) write({ last: here, depth: 0 });
    else if (seen.back) write({ last: here, depth: seen.depth });
    else if (seen.last !== here) write({ last: here, depth: seen.depth + 1 });
  }, [here]);

  const inAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  if (place === "site" && (!started || pathname === "/" || inAdmin)) return null;
  if (place === "admin" && pathname === "/admin") return null;
  const home = place === "admin" ? "/admin" : "/";
  return (
    <button
      type="button"
      className={`back-arrow back-arrow-${place}`}
      aria-label="Back"
      title="Back"
      onClick={() => {
        const seen = read();
        if (seen && seen.depth > 0) {
          write({ last: seen.last, depth: seen.depth - 1, back: true });
          router.back();
        } else {
          router.push(home);
        }
      }}
    >
      <span aria-hidden="true">←</span>
    </button>
  );
}
