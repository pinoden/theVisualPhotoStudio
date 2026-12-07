import { describe, expect, it } from "vitest";
import { foldedGroups, foldedValue } from "./menu-cookie";
import { ADMIN_GROUPS } from "./admin-pages";

describe("the cookie of the menu's folded groups", () => {
  it("names every group, ampersands and commas in their headings included, and reads back what it wrote", () => {
    expect(foldedGroups(foldedValue(ADMIN_GROUPS))).toEqual(new Set(ADMIN_GROUPS));
    expect(foldedValue(["Bookings & clients", "Website, forms & emails"])).not.toMatch(/[ &;]|,.*,/);
  });

  it("folds nothing when there is no cookie, or one that cannot be read", () => {
    expect(foldedGroups(undefined)).toEqual(new Set());
    expect(foldedGroups("")).toEqual(new Set());
    expect(foldedGroups("%E0%A4%A")).toEqual(new Set());
  });
});
