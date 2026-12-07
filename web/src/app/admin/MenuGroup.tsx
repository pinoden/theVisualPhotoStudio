"use client";

import { useId, useState, type ReactNode } from "react";
import { groupsIn, groupsValue, OPENED_COOKIE } from "./menu-cookie";

/**
 * A group of the admin's menu, which its heading folds and unfolds (the owner, 2026-12-06: "I want to be able to hide
 * content of the chapters"). They start folded (the owner, the same day: "collapse all by default"); the groups opened
 * are a cookie of this device, which the admin frame reads, so every admin page arrives with the menu as it was left.
 * A folded group still shows the page that is open, so the menu always says where one is. The search finds pages in
 * folded groups too.
 */
export function MenuGroup({ group, initiallyFolded, children }: { group: string; initiallyFolded: boolean; children: ReactNode }) {
  const [folded, setFolded] = useState(initiallyFolded);
  const id = useId();
  const toggle = () => {
    const next = !folded;
    setFolded(next);
    // The cookie as it is now, not as the page arrived: another group may have been folded since.
    const opened = groupsIn(document.cookie.match(new RegExp(`(?:^|; )${OPENED_COOKIE}=([^;]*)`))?.[1]);
    if (next) opened.delete(group);
    else opened.add(group);
    document.cookie = opened.size > 0 ? `${OPENED_COOKIE}=${groupsValue(opened)}; path=/; max-age=31536000; samesite=lax` : `${OPENED_COOKIE}=; path=/; max-age=0; samesite=lax`;
  };
  return (
    <div className={`admin-nav-group${folded ? " admin-nav-folded" : ""}`}>
      <p className="admin-nav-heading">
        <button type="button" aria-expanded={!folded} aria-controls={id} onClick={toggle}>
          {group}
        </button>
      </p>
      <div id={id} className="admin-nav-links">
        {children}
      </div>
    </div>
  );
}
