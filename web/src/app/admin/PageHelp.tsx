"use client";

import { usePathname } from "next/navigation";
import { Fragment, useEffect, useRef, useState, type RefObject } from "react";
import type { PageHelp as Help } from "./admin-pages";
import { sectionHelpFor, subpageHelp } from "./section-help";

const PARTS: { key: keyof Help; title: string }[] = [
  { key: "what", title: "What it changes" },
  { key: "where", title: "Where it shows" },
  { key: "when", title: "When" },
  { key: "check", title: "How to check" },
];

/** A text with each public address in it, such as (/book), made a link that opens in a new tab. */
function withLinks(text: string) {
  return text.split(/(\/[a-z][a-z0-9/-]*)/).map((part, index) =>
    index % 2 === 1 ? (
      <a key={index} href={part} target="_blank" rel="noopener">
        {part}
      </a>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  );
}

/** The pop-up an "i" opens: what, where, when, and how to check. A part that has nothing to say ("-") is left out. */
function HelpDialog({ dialog, title, help, onClose }: { dialog: RefObject<HTMLDialogElement | null>; title: string; help: Help | null; onClose: () => void }) {
  return (
    <dialog
      ref={dialog}
      className="page-help"
      aria-labelledby="page-help-title"
      onClose={onClose}
      // A press on the shade around the pop-up closes it, as Escape does.
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      {help && (
        <div className="page-help-in">
          <h2 id="page-help-title">{title}</h2>
          <dl>
            {PARTS.filter(({ key }) => help[key] !== "-").map(({ key, title: part }) => (
              <Fragment key={key}>
                <dt>{part}</dt>
                <dd>{withLinks(help[key])}</dd>
              </Fragment>
            ))}
          </dl>
          <div className="override-dialog-buttons">
            <button type="button" className="btn btn-dark btn-small" onClick={() => dialog.current?.close()}>
              Close
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}

/**
 * The "i" at the top right of an admin page, and one at the top right of each of its sections (the owner,
 * 2026-11-29: "if admin presses on it the new pop up opens with a better explanation of functionality of this particular
 * menu section: most importantly it should answer a questions "what, where, when?""; and: "I want "i" button a little
 * smaller and for each section individually"). The page's words are in `admin-pages.ts`, the sections' in
 * `section-help.ts`. A section's "i" is put into its card once the page is on screen, and again whenever the page
 * changes (a form saved, a card added): the cards are the pages' own, and need not know about it.
 */
export function PageHelp({ page: menuPage, help: menuHelp }: { page: string; help: Help }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  const path = usePathname();
  // A page with words of its own (a Website page, a booking's, a customer's), or its menu page's.
  const own = subpageHelp(path);
  const page = own?.title ?? menuPage;
  const help = own?.help ?? menuHelp;
  const [open, setOpen] = useState<{ title: string; help: Help } | null>(null);

  const show = (title: string, what: Help) => setOpen({ title, help: what });
  // Opened once its words are in, so that it takes the focus to its Close button.
  useEffect(() => {
    if (!open || !dialog.current || dialog.current.open) return;
    dialog.current.showModal();
    dialog.current.querySelector<HTMLButtonElement>(".btn")?.focus();
  }, [open]);

  useEffect(() => {
    // This page's own main column: Next.js keeps the page left behind in the document, hidden, with cards of its own.
    const main = anchor.current?.closest(".admin-main");
    if (!main) return;
    const addButtons = () => {
      for (const card of Array.from(main.querySelectorAll<HTMLElement>(".admin-card"))) {
        if (card.tagName === "LI" || card.querySelector(":scope > .section-help-button")) continue;
        const heading = card.querySelector("h2, h3");
        const title = heading?.textContent?.trim() ?? "";
        const section = title ? sectionHelpFor(path, title) : undefined;
        if (!section) continue;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "section-help-button";
        button.setAttribute("aria-haspopup", "dialog");
        button.setAttribute("aria-label", `About “${section.title}”`);
        button.innerHTML = '<span aria-hidden="true">i</span>';
        button.addEventListener("click", () => show(section.title, section.help));
        card.classList.add("has-section-help");
        card.prepend(button);
      }
    };
    addButtons();
    const watch = new MutationObserver(addButtons);
    watch.observe(main, { childList: true, subtree: true });
    return () => {
      watch.disconnect();
      main.querySelectorAll(".section-help-button").forEach((button) => button.remove());
    };
  }, [path]);

  return (
    <>
      <span ref={anchor} hidden />
      <button type="button" className="page-help-button" aria-haspopup="dialog" aria-label={`About ${page}: what, where and when`} onClick={() => show(page, help)}>
        <span aria-hidden="true">i</span>
      </button>
      <HelpDialog dialog={dialog} title={open?.title ?? page} help={open?.help ?? null} onClose={() => setOpen(null)} />
    </>
  );
}
