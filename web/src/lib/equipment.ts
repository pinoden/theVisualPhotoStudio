/**
 * The equipment's categories (the owners, 2026-12-03, questions 155 and 156). Equipment is kept with the add-ons
 * (`addons.category`): an add-on without a category is one as before (extra guests, a pet, a prop).
 *
 *  - included: comes with every rental of its studio (or of every studio). Never chosen, priced or counted.
 *  - complimentary: reserved for free, shared by every studio's bookings at the same time.
 *  - premium: reserved for its price, once per appointment whatever its length; shared unless it belongs to a studio.
 */
export const EQUIPMENT_CATEGORIES = {
  included: "Included with every rental",
  complimentary: "Complimentary (reserved for free)",
  premium: "Premium (reserved for a price)",
} as const;

export type EquipmentCategory = keyof typeof EQUIPMENT_CATEGORIES;

export function isEquipmentCategory(value: unknown): value is EquipmentCategory {
  return typeof value === "string" && Object.hasOwn(EQUIPMENT_CATEGORIES, value);
}

/** The headings clients see, on the booking page and the Equipment & Add-ons page. */
export const CATEGORY_HEADINGS: Record<EquipmentCategory, string> = {
  // The owners, 2026-12-08 (NEW 1): "Rename the section to \"Lighting Included with Your Booking.\""
  included: "Lighting Included with Your Booking",
  complimentary: "Complimentary Equipment",
  premium: "Premium Equipment",
};

/** The items in groups by their heading (`groupName`), in the order the groups first appear; "" is the category's own. */
export function byGroup<T extends { groupName: string }>(items: T[]): { name: string; items: T[] }[] {
  const groups: { name: string; items: T[] }[] = [];
  for (const item of items) {
    const group = groups.find((entry) => entry.name === item.groupName);
    if (group) group.items.push(item);
    else groups.push({ name: item.groupName, items: [item] });
  }
  return groups;
}

/** What comes with a rental of these studios: the included equipment of every studio, and of each of them. */
export function includedFor<T extends { category: EquipmentCategory | null; studioId: string | null }>(equipment: T[], studioIds: string[]): T[] {
  return equipment.filter((item) => item.category === "included" && (item.studioId === null || studioIds.includes(item.studioId)));
}

/** "Amaran 150c · 35″": the brand and model and the dimensions, where an item has them. */
export function specsOf(item: { name: string; brandModel: string; dimensions: string }): string {
  return [item.brandModel !== item.name ? item.brandModel : "", item.dimensions].filter((part) => part.trim() !== "").join(" · ");
}
