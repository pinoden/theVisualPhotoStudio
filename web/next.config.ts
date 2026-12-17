import type { NextConfig } from "next";

/**
 * Sent with every response (the security review of 2026-11-19). The site's own pages may frame it (the page editor's
 * preview), no other site may. A full content security policy is not set yet: Square's card form and the framework's
 * own inline scripts need careful allowances, to be tried on the preview first.
 */
const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      // The hosted preview's own addresses (*.vercel.app) are kept out of search engines: until the studio's domain
      // points here, the same pages there would compete with the live website, and afterwards with the domain itself.
      // The studio's own domain is unaffected.
      { source: "/:path*", has: [{ type: "host", value: "(?<host>.*)\\.vercel\\.app" }], headers: [{ key: "X-Robots-Tag", value: "noindex" }] },
    ];
  },
  async redirects() {
    // Add-ons and Props & Resources were pages of their own until every add-on and the equipment were kept in one
    // section (question 169): Admin → Equipment & Add-ons. A redirect here, not in a page: a page that only redirects
    // cannot be checked for an instant first view (cacheComponents).
    return [
      { source: "/admin/addons", destination: "/admin/equipment#category-other", permanent: false },
      { source: "/admin/props", destination: "/admin/equipment#category-other", permanent: false },
    ];
  },
  cacheComponents: true,
  cacheLife: {
    // The public pages' data (src/server/cached.ts): Next's `minutes`, kept 30 days instead of one hour. A save in the
    // admin expires it at once (`updateTag`); the clock is for what changes by the date (a sale, the announcement's
    // dates, a collection's days), a change written outside the admin, and a page drawn in the instant of a save
    // ("Conventions and gotchas" in ProjectLibrary.md). `revalidate`: while people visit, it is worked out again in
    // the background at most every minute. `expire`: past it, the next visitor waits for the page to be drawn. At one
    // hour that was the first visitor after any quiet hour, who waited for a cold server and the database: most
    // visits to a small studio's site. Now such a visitor is served the cached page at once while it is drawn anew.
    site: { stale: 300, revalidate: 60, expire: 60 * 60 * 24 * 30 },
  },
  partialPrefetching: true,
  // Database drivers load native/WASM files at runtime and must not be bundled.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  // The browser tests build into their own folder (NEXT_DIST_DIR=.next-e2e), so
  // they can run while `npm run dev` or `npm run build` is using .next. Two
  // processes sharing one build folder corrupt its cache and every page then
  // reloads in a loop.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  images: {
    // The only pictures the site resizes are those of the media library, at their own addresses
    // (/media/<id>/<version>/<name>, src/server/media.ts), never with anything after a question mark.
    localPatterns: [{ pathname: "/media/**", search: "" }],
    qualities: [75, 85],
    // Seven widths, not Next's fifteen: each width of each picture is one resize on Vercel, and its plan counts them
    // (the free plan's 5,000 a month ran out on the preview on 2026-12-15). 256 and 384 serve the small pictures
    // (admin thumbnails, the logo) at one and two pixels per dot; 640 to 1,920 cover phones to wide screens; 2,560 is
    // the widest a library picture is stored at (src/server/media.ts), so nothing wider is ever made.
    imageSizes: [256, 384],
    deviceSizes: [640, 828, 1200, 1920, 2560],
    // On Vercel only, until go-live: the free plan's resizes ran out (2026-12-15), and Vercel refuses every size not
    // made before, so pictures went blank on the preview. Each picture is sent as stored (at most 2,560 pixels wide)
    // instead. Locally and in CI pictures are still resized, as the browser tests expect. Remove this line at the move
    // to Pro (the owner, 2026-12-16: "turn resizing off untill live"; GO-LIVE.md).
    unoptimized: process.env.VERCEL === "1",
  },
};

export default nextConfig;
