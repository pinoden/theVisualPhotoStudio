import { BackArrow } from "@/components/BackArrow";
import { Suspense } from "react";
import Link from "next/link";
import type { ReactNode } from "react";
import { can, type AbilitySettings } from "@/lib/abilities";
import { cookies } from "next/headers";
import { groupsIn, MENU_COOKIE, OPENED_COOKIE } from "./menu-cookie";
import { ADMIN_GROUPS, ADMIN_PAGES, pageOf } from "./admin-pages";
import { AdminSearch, type SearchEntry } from "./AdminSearch";
import { MenuGroup } from "./MenuGroup";
import { MenuOpener, MenuToggle } from "./MenuToggle";
import { PageHelp } from "./PageHelp";

/** The menu's pages, in its order: `admin-pages.ts`, which also holds what the search finds and each page's "i". */
const LINKS = ADMIN_PAGES;

export type AdminQuery = Record<string, string | string[] | undefined>;

/**
 * The menu of a manager or an attendant: the pages this person can open, as
 * the owners have set the switches. Every other admin page answers "not
 * found" for them. The order is the owners' menu's.
 */
function linksFor(viewer: { role: string }, settings: AbilitySettings): (typeof LINKS)[number][] {
  const pages: Partial<Record<(typeof LINKS)[number]["href"], boolean>> = {
    "/admin/calendar": true,
    "/staff": true,
    "/admin/bookings": can(viewer, "refund", settings),
    "/admin/customers": can(viewer, "seeCustomers", settings),
    "/admin/loyalty": can(viewer, "seeCustomers", settings),
    "/admin/waitlist": can(viewer, "seeCustomers", settings),
    // Blocking time can be a manager's; the opening hours are the owners'.
    "/admin/availability": can(viewer, "blockTime", settings),
    // Everyone who works in the admin has the Staff Schedule: their own availability and shifts at least.
    "/admin/schedule": true,
    // The equipment calendar, to get things ready for the day (question 155).
    "/admin/equipment-calendar": true,
    "/admin/photography": can(viewer, "setPhotographerTimes", settings),
    "/admin/content": can(viewer, "setCreatorTimes", settings),
    "/admin/website": can(viewer, "editDesign", settings) || can(viewer, "editPages", settings),
  };
  return LINKS.filter((link) => pages[link.href] === true);
}

/**
 * The admin sidebar and page frame. Rendered by each admin page after its own
 * check (`requireOwner`, or `requireStaff` or `requireStaff` on the pages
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
  // What the page's "i" explains: the menu's page it belongs to.
  const help = links.length > 0 ? pageOf(active) : undefined;
  // The menu hidden on this device (`MenuToggle`). The page editor's wide layout folds it away by itself.
  const jar = await cookies();
  const menuHidden = !wide && jar.get(MENU_COOKIE)?.value === "hidden";
  // The menu's groups opened on this device (`MenuGroup`); the others are folded.
  const opened = groupsIn(jar.get(OPENED_COOKIE)?.value);
  return (
    <div id="admin-layout" className={`admin-layout${wide ? " admin-layout-wide" : ""}${menuHidden ? " admin-menu-hidden" : ""}`}>
      <aside className="admin-sidebar" id="admin-sidebar">
        <div className="admin-sidebar-logo">Studio Admin</div>
        {links.length > 0 && <MenuOpener current={links.find((link) => link.href === active)?.label ?? title} />}
        <div className="admin-menu-panel" id="admin-menu-panel">
        {links.length > 0 && <AdminSearch entries={searchEntries(links)} />}
        {/* One row that slides sideways on a phone on its side (globals.css). */}
        <nav className="admin-nav" data-scrolls-sideways="" aria-label="Admin">
          {ADMIN_GROUPS.map((group) => {
            const inGroup = links.filter((link) => link.group === group);
            if (inGroup.length === 0) return null;
            return (
              <MenuGroup group={group} initiallyFolded={!opened.has(group)} key={group}>
                {inGroup.map((link) => (
                  <Link key={link.href} href={link.href} className={link.href === active ? "active" : undefined}>
                    {link.label}
                  </Link>
                ))}
              </MenuGroup>
            );
          })}
        </nav>
        </div>
      </aside>
      <div className="admin-main">
        <div className="admin-header">
          <div className="admin-title">
            <Suspense fallback={null}>
              <BackArrow place="admin" />
            </Suspense>
            {!wide && links.length > 0 && <MenuToggle initiallyHidden={menuHidden} />}
            <h1>{title}</h1>
          </div>
          <div className="admin-header-end">
            {wide && links.length > 0 && (
              <Link href={links[0].href} className="admin-wide-menu">
                Admin menu
              </Link>
            )}
            {help && <PageHelp page={help.label} help={help.help} />}
          </div>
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

/** What the menu's search looks through: the pages this person can open, and the parts of each. */
function searchEntries(links: readonly (typeof LINKS)[number][]): SearchEntry[] {
  return links.flatMap((link) => [
    { label: link.label, href: link.href, words: `${link.group} ${"words" in link ? link.words : ""}` },
    ...("sections" in link ? link.sections : []).map((section: { label: string; href: string; words?: string }) => ({
      label: section.label,
      page: link.label,
      href: section.href,
      words: section.words ?? "",
    })),
  ]);
}

export function AdminLoading() {
  return (
    <div style={{ padding: "4rem", textAlign: "center" }}>
      <div className="spinner" />
    </div>
  );
}
