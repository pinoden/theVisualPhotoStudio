/** The cookie that keeps the admin's menu hidden on this device (`MenuToggle` writes it, the admin frame reads it). */
export const MENU_COOKIE = "admin-menu";

/**
 * The cookie that keeps the menu's opened groups open on this device (`MenuGroup` writes it, the admin frame reads it).
 * The groups start folded: the cookie names those opened since.
 */
export const OPENED_COOKIE = "admin-menu-opened";

/** The groups a cookie's value names: their headings, each encoded, joined by commas. Anything unreadable names none. */
export function groupsIn(value: string | undefined): Set<string> {
  if (!value) return new Set();
  try {
    return new Set(value.split(",").filter(Boolean).map(decodeURIComponent));
  } catch {
    return new Set();
  }
}

/** The cookie's value for these groups. */
export function groupsValue(groups: Iterable<string>): string {
  return [...groups].map(encodeURIComponent).join(",");
}
