"use client";

import { useId, useState, type ReactNode } from "react";
import { FOLDED_COOKIE, foldedGroups, foldedValue } from "./menu-cookie";

/**
 * A group of the admin's menu, which its heading folds and unfolds (the owner, 2026-12-06: "I want to be able to hide
 * content of the chapters"). The groups folded are a cookie of this device, which the admin frame reads, so every
 * admin page arrives with the menu as it was left. A folded group still shows the page that is open, so the menu
 * always says where one is. The search finds pages in folded groups too.
 */
export function MenuGroup({ group, initiallyFolded, children }: { group: string; initiallyFolded: boolean; children: ReactNode }) {
  const [folded, setFolded] = useState(initiallyFolded);
  const id = useId();
  const toggle = () => {
    const next = !folded;
    setFolded(next);
    // The cookie as it is now, not as the page arrived: another group may have been folded since.
    const current = foldedGroups(document.cookie.match(new RegExp(`(?:^|; )${FOLDED_COOKIE}=([^;]*)`))?.[1]);
    if (next) current.add(group);
    else current.delete(group);
    document.cookie = current.size > 0 ? `${FOLDED_COOKIE}=${foldedValue(current)}; path=/; max-age=31536000; samesite=lax` : `${FOLDED_COOKIE}=; path=/; max-age=0; samesite=lax`;
  };
  return (
    <div className={`admin-nav-group${folded ? " admin-nav-folded" : ""}`}>
      <p className="admin-nav-heading">
        <button type="button" aria-expanded={!folded} aria-controls={id} onClick={toggle}>
          {group}
          <span className="admin-nav-sign" aria-hidden="true">
            {folded ? "▸" : "▾"}
          </span>
        </button>
      </p>
      <div id={id} className="admin-nav-links">
        {children}
      </div>
    </div>
  );
}
