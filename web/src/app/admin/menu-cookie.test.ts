import { describe, expect, it } from "vitest";
import { groupsIn, groupsValue } from "./menu-cookie";
import { ADMIN_GROUPS } from "./admin-pages";

describe("the cookie of the menu's opened groups", () => {
  it("names every group, ampersands and commas in their headings included, and reads back what it wrote", () => {
    expect(groupsIn(groupsValue(ADMIN_GROUPS))).toEqual(new Set(ADMIN_GROUPS));
    expect(groupsValue(["Bookings & clients", "Website, forms & emails"])).not.toMatch(/[ &;]|,.*,/);
  });

  it("names no group when there is no cookie, or one that cannot be read", () => {
    expect(groupsIn(undefined)).toEqual(new Set());
    expect(groupsIn("")).toEqual(new Set());
    expect(groupsIn("%E0%A4%A")).toEqual(new Set());
  });
});
