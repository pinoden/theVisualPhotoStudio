"use client";

import { useEffect, useRef, useState } from "react";
import { MENU_COOKIE } from "./menu-cookie";

/**
 * "Hide menu" / "Show menu" at the top of an admin page (the owner, 2026-11-28, from an iPad: "Left menu bar should
 * be able to hide/open"). The choice is a cookie of this device, which the admin frame reads, so every admin page
 * arrives with the menu as it was left; pressing the button changes the page at once.
 */
export function MenuToggle({ initiallyHidden }: { initiallyHidden: boolean }) {
  const [hidden, setHidden] = useState(initiallyHidden);
  const button = useRef<HTMLButtonElement>(null);
  // Where the menu is one row that slides sideways (a phone on its side), the page's own link is brought into view: as
  // the page opens, once its fonts are in (they make the row wider), and when the screen turns. Only the row moves: the
  // page keeps its place, an anchor in the address included. Its own menu, not one by its id: Next.js keeps the page
  // left behind in the document, hidden, with a menu of its own.
  useEffect(() => {
    const centre = () => {
      const nav = button.current?.closest(".admin-layout")?.querySelector<HTMLElement>(".admin-nav");
      const active = nav?.querySelector<HTMLElement>("a.active");
      if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return;
      nav.scrollLeft = active.getBoundingClientRect().left - nav.getBoundingClientRect().left + nav.scrollLeft - (nav.clientWidth - active.offsetWidth) / 2;
    };
    centre();
    void document.fonts?.ready.then(centre);
    addEventListener("resize", centre);
    return () => removeEventListener("resize", centre);
  }, []);
  const toggle = () => {
    const next = !hidden;
    setHidden(next);
    button.current?.closest(".admin-layout")?.classList.toggle("admin-menu-hidden", next);
    document.cookie = next ? `${MENU_COOKIE}=hidden; path=/; max-age=31536000; samesite=lax` : `${MENU_COOKIE}=; path=/; max-age=0; samesite=lax`;
  };
  return (
    <button ref={button} type="button" className="btn btn-outline btn-small admin-menu-toggle" aria-controls="admin-sidebar" aria-expanded={!hidden} onClick={toggle}>
      {hidden ? "Show menu" : "Hide menu"}
    </button>
  );
}

/**
 * On a phone held upright the admin's menu is folded into one bar, "Studio Admin · Prices", above the page: pressed, it
 * opens the search and the menu's groups; a new page opens with it folded again, so each page starts on the first
 * screen (question 111, the review of the menu before its merge). Elsewhere the bar is not shown (globals.css).
 */
export function MenuOpener({ current }: { current: string }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    button.current?.closest(".admin-sidebar")?.classList.toggle("admin-menu-open", next);
  };
  return (
    <button ref={button} type="button" className="admin-menu-opener" aria-expanded={open} aria-controls="admin-menu-panel" onClick={toggle}>
      <span>
        Studio Admin <span className="admin-menu-opener-page">· {current}</span>
      </span>
      <span className="admin-menu-opener-sign" aria-hidden="true">
        {open ? "Close ▴" : "Menu ▾"}
      </span>
    </button>
  );
}
