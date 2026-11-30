"use client";

import { useEffect, useState } from "react";
import { MENU_COOKIE } from "./menu-cookie";

/**
 * "Hide menu" / "Show menu" at the top of an admin page (the owner, 2026-11-28, from an iPad: "Left menu bar should
 * be able to hide/open"). The choice is a cookie of this device, which the admin frame reads, so every admin page
 * arrives with the menu as it was left; pressing the button changes the page at once.
 */
export function MenuToggle({ initiallyHidden }: { initiallyHidden: boolean }) {
  const [hidden, setHidden] = useState(initiallyHidden);
  // Where the menu is one row that slides sideways (a phone on its side), the page's own link is brought into view.
  // Only the row moves: the page keeps its place, an anchor in the address included.
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>(".admin-nav");
    const active = nav?.querySelector<HTMLElement>("a.active");
    if (nav && active && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
  }, []);
  const toggle = () => {
    const next = !hidden;
    setHidden(next);
    document.getElementById("admin-layout")?.classList.toggle("admin-menu-hidden", next);
    document.cookie = next ? `${MENU_COOKIE}=hidden; path=/; max-age=31536000; samesite=lax` : `${MENU_COOKIE}=; path=/; max-age=0; samesite=lax`;
  };
  return (
    <button type="button" className="btn btn-outline btn-small admin-menu-toggle" aria-controls="admin-sidebar" aria-expanded={!hidden} onClick={toggle}>
      {hidden ? "Show menu" : "Hide menu"}
    </button>
  );
}
