"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

/** A page of the admin, or a part of one, as the menu's search finds it. */
export interface SearchEntry {
  label: string;
  href: string;
  /** The page a part belongs to; none for a page. */
  page?: string;
  words: string;
}

const RESULTS_MAX = 12;
const fold = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[’']/g, "");

/**
 * What the search shows for what was typed: the entries holding every word of it, in their names, their page's name or
 * the words they are known by; those whose name begins with it first, then the pages before their parts.
 */
export function searchAdmin(entries: SearchEntry[], query: string): SearchEntry[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const rank = (entry: SearchEntry) => (fold(entry.label).startsWith(words[0]) ? 0 : 2) + (entry.page ? 1 : 0);
  return entries
    .filter((entry) => {
      const text = fold(`${entry.label} ${entry.page ?? ""} ${entry.words}`);
      return words.every((word) => text.includes(word));
    })
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => rank(a.entry) - rank(b.entry) || a.index - b.index)
    .slice(0, RESULTS_MAX)
    .map(({ entry }) => entry);
}

/**
 * The search at the top of the admin's menu (the owner, 2026-11-29: "Can we add a search bar to the menu? We have too
 * many details on the admin side now"). It finds the pages and their parts, Sales under Prices or the door code under
 * Settings, by their names and the words they are known by; while it holds words, the menu shows what it found in its
 * place. Enter opens the first.
 */
export function AdminSearch({ entries }: { entries: SearchEntry[] }) {
  const [query, setQuery] = useState("");
  const router = useRouter();
  const id = useId();
  const found = searchAdmin(entries, query);
  const searching = query.trim() !== "";
  const box = useRef<HTMLDivElement>(null);

  // Its own menu, not one by its id: Next.js keeps the page left behind in the document, hidden, with a menu of its own.
  useEffect(() => {
    box.current?.closest(".admin-sidebar")?.classList.toggle("admin-searching", searching);
  }, [searching]);

  return (
    <div className="admin-search" ref={box}>
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          if (!found[0]) return;
          router.push(found[0].href);
          setQuery("");
        }}
      >
        <label htmlFor={`${id}-q`} className="visually-hidden">
          Search the admin
        </label>
        <input
          id={`${id}-q`}
          type="search"
          className="admin-search-input"
          placeholder="Search the admin"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setQuery("");
          }}
          aria-controls={`${id}-results`}
        />
      </form>
      <div id={`${id}-results`} aria-live="polite">
        {searching &&
          (found.length === 0 ? (
            <p className="admin-search-none">Nothing found. Try another word, such as “price”, “photos” or “email”.</p>
          ) : (
            <ul className="admin-search-results">
              {found.map((entry) => (
                <li key={`${entry.href} ${entry.label}`}>
                  <Link href={entry.href} onClick={() => setQuery("")}>
                    {entry.label}
                    {entry.page && <span className="admin-search-page">{entry.page}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          ))}
      </div>
    </div>
  );
}
