/** The cookie that keeps the admin's menu hidden on this device (`MenuToggle` writes it, the admin frame reads it). */
export const MENU_COOKIE = "admin-menu";

/** The cookie that keeps the menu's folded groups folded on this device (`MenuGroup` writes it, the admin frame reads it). */
export const FOLDED_COOKIE = "admin-menu-folded";

/** The groups a cookie's value names: their headings, each encoded, joined by commas. Anything unreadable folds nothing. */
export function foldedGroups(value: string | undefined): Set<string> {
  if (!value) return new Set();
  try {
    return new Set(value.split(",").filter(Boolean).map(decodeURIComponent));
  } catch {
    return new Set();
  }
}

/** The cookie's value for these folded groups. */
export function foldedValue(groups: Iterable<string>): string {
  return [...groups].map(encodeURIComponent).join(",");
}
