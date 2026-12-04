/**
 * What each level of the admin can do. The owner's levels (2026-12-01, question 141 in ProjectLibrary.md):
 *
 *  - Owners (the addresses in OWNER_EMAILS): everything. Content creation is theirs alone for now.
 *  - Photographers (the role `photographer`): everything a Studio Attendant has, and their own schedule: the
 *    photographer's working hours, days off and blocked time (Admin → Photography, without its sessions on sale,
 *    prices or photos).
 *  - Studio Attendants (the role stored as `manager`, called "Studio Manager" until 2026-12-01): the bookings, and
 *    changing them. They can always do what running the calendar needs; the rest is a set of switches.
 *
 * The role `staff`, the limited attendant of the days assigned to them (2026-11-15 to 2026-12-01), is retired:
 * migration `0097` made every such person a Studio Attendant, and a `staff` role still in a database is treated as one.
 *
 * The switches are settings that the owners set on the Staff page, so a change applies at the next request, with
 * nothing redeployed. Attendants and photographers have a set each (the owner, 2026-12-02, question 153: "separate
 * them into two"): `managerSeesPrices` for attendants, `photographerSeesPrices` for photographers, and so on. Prices, settings, staff and codes stay with
 * the owners: no switch opens them. The website is the owners' too, unless they give it in part: one switch lets
 * attendants change the design and the header, menu and footer as a draft, one lets them edit pages as a draft, and
 * one lets them publish. Either of the first two opens the library of pictures.
 */

/** The switches for attendants. Each is a setting of the same name (named for managers, as before). */
export const MANAGER_SWITCHES = {
  managerSeesPrices: "See booking prices, payments and receipts",
  managerRecordsPayments: "Record in-studio payments and send payment links (this also shows the balance due)",
  managerRefunds: "Cancel bookings and refund card payments",
  managerSeesCustomers: "View the client list and each client's bookings, stamps and rewards",
  managerCorrectsLoyalty: "Adjust loyalty stamps and rewards",
  managerBlocksTime: "Block off studio time",
  managerSchedulesStaff: "Manage the Staff Schedule: see everyone's availability, and assign, change and remove shifts",
  managerEditsDesign: "Edit the website's design, header, menu and footer (saved as drafts until published)",
  managerEditsPages: "Add and edit website pages (saved as drafts until published)",
  managerPublishesWebsite: "Publish website changes, take pages offline, and restore earlier versions",
} as const;

export type ManagerSwitch = keyof typeof MANAGER_SWITCHES;
export const MANAGER_SWITCH_KEYS = Object.keys(MANAGER_SWITCHES) as ManagerSwitch[];

/** A photographer's switch: the attendant's of the same meaning, `manager…` read as `photographer…`. */
type PhotographerSwitch = ManagerSwitch extends `manager${infer Rest}` ? `photographer${Rest}` : never;
export type StaffSwitch = ManagerSwitch | PhotographerSwitch;

/** The setting that holds a switch for a level: `managerSeesPrices` for an attendant, `photographerSeesPrices` for a photographer. */
export function switchFor(level: AdminLevel, key: ManagerSwitch): StaffSwitch {
  return level === "photographer" ? (key.replace(/^manager/, "photographer") as PhotographerSwitch) : key;
}

/** Every switch of both levels. */
export const STAFF_SWITCH_KEYS: StaffSwitch[] = MANAGER_SWITCH_KEYS.flatMap((key) => [key, switchFor("photographer", key)]);

/** Something a person in the admin may or may not do. */
export type Ability =
  | "setLabels"
  | "seeAllDays"
  | "seeContact"
  | "seePrices"
  | "moveBookings"
  | "createBookings"
  | "recordPayments"
  /** The photographer's hours, days off and blocked time (Admin → Photography). */
  | "setPhotographerTimes"
  /** The content creator's (Admin → Content Creation): the owners' alone for now. */
  | "setCreatorTimes"
  | "seeCustomers"
  | "correctLoyalty"
  | "refund"
  | "blockTime"
  /** Everyone's availability on the Staff Schedule, and assigning shifts. Each person's own is always theirs. */
  | "scheduleStaff"
  | "editDesign"
  | "editPages"
  | "publishWebsite";

/** For an attendant or a photographer: true when they always may, false when never, otherwise the switch that allows it
 * (the attendant's name; a photographer's is read through `switchFor`). */
const RULE: Record<Ability, ManagerSwitch | boolean> = {
  setLabels: true,
  seeAllDays: true,
  seeContact: true,
  seePrices: "managerSeesPrices",
  moveBookings: true,
  createBookings: true,
  recordPayments: "managerRecordsPayments",
  setPhotographerTimes: false,
  setCreatorTimes: false,
  seeCustomers: "managerSeesCustomers",
  correctLoyalty: "managerCorrectsLoyalty",
  refund: "managerRefunds",
  blockTime: "managerBlocksTime",
  scheduleStaff: "managerSchedulesStaff",
  editDesign: "managerEditsDesign",
  editPages: "managerEditsPages",
  publishWebsite: "managerPublishesWebsite",
};

export type AbilitySettings = Record<StaffSwitch, boolean>;

/** True for everyone who works in the admin: an owner, a photographer or a studio attendant. */
export function worksInAdmin(role: string): boolean {
  return role === "owner" || role === "photographer" || role === "manager" || role === "staff";
}

/** True when someone with this role may use the ability, as the owners have set the switches. */
export function can(viewer: { role: string }, ability: Ability, settings: AbilitySettings): boolean {
  if (viewer.role === "owner") return true;
  if (!worksInAdmin(viewer.role)) return false;
  // The photographer's own schedule is theirs.
  if (ability === "setPhotographerTimes") return viewer.role === "photographer";
  const rule = RULE[ability];
  if (typeof rule === "boolean") return rule;
  return settings[switchFor(viewer.role === "photographer" ? "photographer" : "manager", rule)] === true;
}

/** The roles an owner gives on the Staff page, and what each is called there. */
export const ADMIN_LEVELS = { manager: "Studio Attendant", photographer: "Photographer" } as const;
export type AdminLevel = keyof typeof ADMIN_LEVELS;

export function isAdminLevel(value: unknown): value is AdminLevel {
  return value === "manager" || value === "photographer";
}

/** What a person's role is called: "Owner", "Photographer", "Studio Attendant", "Customer". */
export function roleTitle(role: string): string {
  if (role === "owner") return "Owner";
  if (role === "staff") return ADMIN_LEVELS.manager;
  return isAdminLevel(role) ? ADMIN_LEVELS[role] : "Customer";
}
