import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { can, type AbilitySettings } from "@/lib/abilities";
import { cookies } from "next/headers";
import { MENU_COOKIE } from "./menu-cookie";
import { MenuToggle } from "./MenuToggle";
// The studio's logo, from the old website's header (the owner, 2026-11-29: "Top left corner should be our logo, not text").
import logo from "./the-visuals-logo.png";

const LINKS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/calendar", label: "Calendar" },
  { href: "/admin/availability", label: "Availability & Blocked Time" },
  { href: "/admin/bookings", label: "Bookings" },
  { href: "/admin/waitlist", label: "Waitlist" },
  { href: "/admin/customers", label: "Customers" },
  { href: "/staff", label: "Day sheet" },
  { href: "/admin/staff", label: "Staff" },
  { href: "/admin/prices", label: "Prices" },
  { href: "/admin/studios", label: "Studios & add-ons" },
  { href: "/admin/props", label: "Props & Resources" },
  { href: "/admin/setups", label: "Seasonal setups" },
  { href: "/admin/hours", label: "Hours" },
  { href: "/admin/photography", label: "Photography" },
  { href: "/admin/content", label: "Content Creation" },
  { href: "/admin/codes", label: "Codes" },
  { href: "/admin/memberships", label: "Memberships" },
  { href: "/admin/website", label: "Website" },
  { href: "/admin/forms", label: "Booking Forms & Agreements" },
  { href: "/admin/emails", label: "Emails" },
  { href: "/admin/settings", label: "Settings" },
] as const;

export type AdminQuery = Record<string, string | string[] | undefined>;

/**
 * The menu of a manager or an attendant: the pages this person can open, as
 * the owners have set the switches. Every other admin page answers "not
 * found" for them. The order is the owners' menu's.
 */
function linksFor(viewer: { role: string }, settings: AbilitySettings): { href: (typeof LINKS)[number]["href"]; label: string }[] {
  const pages: Partial<Record<(typeof LINKS)[number]["href"], boolean>> = {
    "/admin/calendar": true,
    "/staff": true,
    "/admin/bookings": can(viewer, "refund", settings),
    "/admin/customers": can(viewer, "seeCustomers", settings),
    "/admin/waitlist": can(viewer, "seeCustomers", settings),
    // Blocking time can be a manager's; the opening hours are the owners'.
    "/admin/availability": can(viewer, "blockTime", settings),
    "/admin/photography": can(viewer, "setPhotographerTimes", settings),
    "/admin/content": can(viewer, "setPhotographerTimes", settings),
    "/admin/website": can(viewer, "editDesign", settings) || can(viewer, "editPages", settings),
  };
  return LINKS.filter((link) => pages[link.href] === true);
}

/**
 * The admin sidebar and page frame. Rendered by each admin page after its own
 * check (`requireOwner`, or `requireStaff` or `requireManager` on the pages
 * the levels share), never from a layout, so nothing about the admin area
 * reaches someone who may not see it. On a shared page pass `viewer` and the
 * settings: a manager or an attendant then gets their own, shorter menu.
 */
export async function AdminFrame({
  active,
  title,
  query,
  viewer,
  settings,
  wide = false,
  children,
}: {
  active: (typeof LINKS)[number]["href"];
  title: string;
  /** The page's search parameters; `notice` and `error` are shown as messages. */
  query: AdminQuery;
  /** Who is looking, on a page that a manager or an attendant can open too. Left out on the owners' own pages. */
  viewer?: { role: string };
  /** The settings, which decide the menu of a manager or an attendant. Needed whenever `viewer` is given. */
  settings?: AbilitySettings;
  /** For the page editor: on a wide screen the menu folds away, to give the editor the whole width. */
  wide?: boolean;
  children: ReactNode;
}) {
  const links = viewer && viewer.role !== "owner" && settings ? linksFor(viewer, settings) : viewer && viewer.role !== "owner" ? [] : LINKS;
  const notice = typeof query.notice === "string" ? query.notice : "";
  const error = typeof query.error === "string" ? query.error : "";
  // The menu hidden on this device (`MenuToggle`). The page editor's wide layout folds it away by itself.
  const menuHidden = !wide && (await cookies()).get(MENU_COOKIE)?.value === "hidden";
  return (
    <div id="admin-layout" className={`admin-layout${wide ? " admin-layout-wide" : ""}${menuHidden ? " admin-menu-hidden" : ""}`}>
      <aside className="admin-sidebar" id="admin-sidebar">
        <Link href="/" className="admin-sidebar-logo">
          <Image src={logo} alt="The Visuals Photo Studio: the website" sizes="190px" priority />
        </Link>
        <nav className="admin-nav">
          {links.map((link) => (
            <Link key={link.href} href={link.href} className={link.href === active ? "active" : undefined}>
              {link.label}
            </Link>
          ))}
        </nav>
      </aside>
      <div className="admin-main">
        <div className="admin-header">
          <div className="admin-title">
            {!wide && links.length > 0 && <MenuToggle initiallyHidden={menuHidden} />}
            <h1>{title}</h1>
          </div>
          {wide && links.length > 0 && (
            <Link href={links[0].href} className="admin-wide-menu">
              Admin menu
            </Link>
          )}
        </div>
        {notice && (
          <div className="flash flash-success" role="status">
            {notice}
          </div>
        )}
        {error && (
          <div className="flash flash-error" role="alert">
            {error}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

export function AdminLoading() {
  return (
    <div style={{ padding: "4rem", textAlign: "center" }}>
      <div className="spinner" />
    </div>
  );
}
