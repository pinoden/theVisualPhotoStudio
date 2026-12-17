import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { PageBlocks } from "@/components/site/PageBlocks";
import { getDb } from "@/db/client";
import { getRedirect } from "@/server/cached";
import { publishedSlugs } from "@/server/pages";
import { shareMetadata, siteFrame, sitePage } from "@/server/site";

/**
 * A page of the admin (Admin, Website, Pages), at its own address: the ones
 * the website was built with (studios, rates, guest information...) and the
 * ones the owners made. The home page has a route of its own (src/app/page.tsx).
 * The site's own screens (booking, account, admin) have routes of their own,
 * which Next.js tries first: this route only gets addresses none of them has.
 *
 * What is published is cached and shown to everyone; in a preview the page's
 * draft is shown instead (src/server/site.ts). An address that is no page is
 * looked up among the old addresses and sent on with a permanent redirect,
 * or answered "not found".
 *
 * With Cache Components a dynamic route needs at least one sample address to
 * be checked when the site is built. This one can never be a page (an
 * address has no underscores), so it checks the "not found" path. The pages
 * published when the site is built are drawn then too, so that the first
 * visitor of each after a deploy is not the one who waits for it (the review
 * of 2026-12-17). Other addresses are rendered when first asked for, before
 * any of the page is sent, which is what lets a redirect and "not found"
 * answer with their own status codes.
 */
export async function generateStaticParams() {
  const sample = { slug: ["__sample__"] };
  // Only while the site is built. The development server asks for these in a process of its own, which cannot open
  // the embedded database the server itself holds open (the browser tests' run of 2026-12-17): it draws every page
  // when asked for anyway.
  if (process.env.NEXT_PHASE !== "phase-production-build") return [sample];
  const published = (await publishedSlugs(await getDb())).filter((slug) => slug !== "");
  return [sample, ...published.map((slug) => ({ slug: slug.split("/") }))];
}

/**
 * A navigation to this route waits for the page to be found, by design: an
 * address that is no page has to answer with a redirect or "not found"
 * before anything is shown. So it is not checked for instant navigation.
 */
export const instant = false;

const pathOf = async (params: PageProps<"/[...slug]">["params"]) => (await params).slug.join("/");

export async function generateMetadata({ params }: PageProps<"/[...slug]">): Promise<Metadata> {
  const path = await pathOf(params);
  const [page, { frame }] = await Promise.all([sitePage(path), siteFrame()]);
  if (!page) return {};
  const { meta } = page.content;
  return {
    // A title written for search engines is used as it is; otherwise the page's name, then the studio's.
    title: meta.title ? { absolute: meta.title } : page.title,
    ...(meta.description ? { description: meta.description } : {}),
    ...(meta.hidden ? { robots: { index: false } } : {}),
    ...(await shareMetadata({ title: meta.title || page.title, description: meta.description || frame.search.description, path: `/${path}` })),
  };
}

export default async function ContentPage({ params }: PageProps<"/[...slug]">) {
  const path = await pathOf(params);
  const page = await sitePage(path);
  if (!page) {
    const to = await getRedirect(`/${path}`);
    if (to) permanentRedirect(to);
    notFound();
  }
  return (
    <div className="site-page blk-root">
      <PageBlocks blocks={page.content.blocks} site={page.site} />
    </div>
  );
}
