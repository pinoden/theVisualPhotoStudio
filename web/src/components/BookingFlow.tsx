"use client";

import { SERVICE_WORDS, sessionsOf, type Service } from "@/lib/domain/services";
import { CATEGORY_HEADINGS, includedFor, specsOf } from "@/lib/equipment";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  availabilityGrid,
  combinedStarts,
  afterBusinessDays,
  businessDaysInWords,
  noticeHours,
  studiosFreeAt,
  type SlotOptions,
} from "@/lib/domain/availability";
import { bundleOffer, dayTypeFor, extraGuestsFor, multiStudioSaving, selectionQuote, studioCombinationError } from "@/lib/catalog-view";
import { AddonChoice } from "./booking/AddonChoice";
import { CardPanel, GOOGLE_PAY_CONTAINER } from "./booking/CardPanel";
import { CodeField } from "./booking/CodeField";
import { ContactFields } from "./booking/ContactFields";
import { LengthChoice } from "./booking/LengthChoice";
import { PoliciesForm, type FormAgreement, type FormQuestion } from "./booking/PoliciesForm";
import { PriceEstimate, PriceSummary } from "./booking/PriceSummary";
import { StudioChoice } from "./booking/StudioChoice";
import { TimesPanel } from "./booking/TimesPanel";
import { MonthCalendar } from "./MonthCalendar";
import {
  bookableDurations,
  offeredLength,
  bundleList,
  findPrice,
  unpriced,
  formatCents,
  type Quote,
} from "@/lib/domain/pricing";
import {
  addDays,
  durationLabel,
  isIsoDate,
  longDateLabel,
  minutesToLabel,
  studioToday,
  type DayType,
} from "@/lib/domain/time";
import { EMAIL_RULE, hasPhoneDigits } from "@/lib/parse";
import { hintsSignedIn } from "@/lib/signed-in-hint";
import { keptText, readKept, stepHash, stepOfHash, stepToShowAgain, type AppliedCode, type BookingMode, type BookingStep, type KeptBooking } from "@/lib/booking-progress";
import { count, hoursInWords } from "@/lib/words";
import type { DayAvailability } from "@/server/availability";
import { agreementKey, initialsKey, initialsOf, policiesKey } from "@/lib/booking-form-keys";
import { bookingSale, listsOnSale, saleCodesWords, salesInForce, saleWords } from "@/lib/domain/sale";
import { setupNote, setupsOn } from "@/lib/domain/setups";
import type { ScreenCatalog } from "@/server/catalog";
import type { OwnDetails } from "@/server/own-details";
import { buyerVerification, useCardForm, type WalletKind } from "./square-card";
import { FAKE_PAYMENT_LABEL, FAKE_PAYMENT_NOTE, FAKE_PAYMENT_TOKEN } from "@/lib/fake-payment"; // FAKE PAYMENT

type Mode = BookingMode;
type Step = BookingStep;

/**
 * The two booking paths are the same steps in a different order. The day and its start times are one step (the owner's
 * brief of 2026-11-24, item 3: "Display the available start times on the same page as the monthly calendar"): the times
 * of the day chosen appear beside the calendar on a computer and below it on a phone, and another day is chosen there.
 */
const ORDER: Record<Mode, Step[]> = {
  studio: ["studios", "when", "details", "policies", "pay"],
  time: ["when", "studios", "details", "policies", "pay"],
};
const STEP_LABEL: Record<Step, string> = {
  studios: "Studios",
  when: "Date & time",
  details: "Details",
  policies: "Policies",
  pay: "Payment",
};

/** A random id for one attempt to book (see `requestId` in src/server/bookings.ts). */
function newRequestId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // An address that is not https (a phone trying the site on the local network) has no randomUUID: the same, by hand.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Today's date is only known in the browser, on the studio's clock wherever the device is; the server renders without it. */
const browserToday = () => studioToday();
const subscribeNever = () => () => {};
const serverToday = () => "";

/**
 * After a booking is made the browser loads the confirmation page as a fresh
 * document. An in-app navigation would keep this screen alive in the
 * background with its finished selection, and coming back to book again
 * would show the old, already-paid choices.
 */
function loadPage(url: string): void {
  window.location.assign(url);
}

/** The studio policies a client reads and accepts at checkout: the website's Policies page as published, and its version. */
export interface CheckoutPolicies {
  versionId: string;
  title: string;
  /** The page's headings and text as HTML (`pageTextHtml`), cleaned as the page's own. */
  html: string;
}

/** What the tab kept for each booking screen, read once when the screen is first drawn in the browser. */
const keptAtStart = new WeakMap<object, KeptBooking | null>();
/** Whether a booking screen was drawn already since the document was loaded: a later one was reached inside the site. */
let screenDrawnBefore = false;

/** Whether the browser brought the document back, by a refresh or its Back and Forward buttons, rather than opened it by a link or a typed address. */
function documentCameBack(): boolean {
  const entry = performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
  return entry?.type === "reload" || entry?.type === "back_forward";
}

function storedBooking(storageKey: string): KeptBooking | null {
  try {
    return readKept(window.sessionStorage.getItem(storageKey), Date.now());
  } catch {
    return null; // storage switched off in the browser: nothing was kept
  }
}

/** Keep the booking in the making in the tab, or take it away (null, or nothing worth keeping). */
function storeBooking(storageKey: string, kept: KeptBooking | null): void {
  try {
    const text = kept ? keptText(kept) : null;
    if (text === null) window.sessionStorage.removeItem(storageKey);
    else window.sessionStorage.setItem(storageKey, text);
  } catch {
    // Storage switched off in the browser: nothing is kept, and the booking goes on as before.
  }
}

/**
 * What the tab kept of a booking in the making (src/lib/booking-progress.ts), for a screen that is shown where it was
 * left: on an entry of the history marked as one of its steps, or in a document the browser brought back by a refresh
 * or its Back and Forward buttons. A screen opened afresh, by a link or a typed address, starts empty: null.
 * Undefined on the server and while the page starts, when it has not been read yet: the server draws an empty screen,
 * and the page has to start as that one.
 */
function useKeptBooking(storageKey: string): KeptBooking | null | undefined {
  const [screen] = useState(() => ({}));
  return useSyncExternalStore(
    subscribeNever,
    () => {
      if (!keptAtStart.has(screen)) {
        const first = !screenDrawnBefore;
        screenDrawnBefore = true;
        const marked = /^#step-/.test(window.location.hash);
        const kept = marked || (first && documentCameBack()) ? storedBooking(storageKey) : null;
        // A screen that starts afresh is a new booking: what an earlier one left in the tab is taken away, here, where
        // it was decided. The screen itself writes nothing until something on it changes (see its effect): while the
        // page starts, the empty screen the server drew is on show, and this is read only after its effects have run.
        if (!kept) storeBooking(storageKey, null);
        keptAtStart.set(screen, kept);
      }
      return keptAtStart.get(screen) ?? null;
    },
    () => undefined,
  );
}

interface BookingFlowProps {
  catalog: ScreenCatalog;
  /**
   * The studio policies of the policies step (the owner's brief of 2026-11-22, item 6), drawn by the booking page from
   * the website's Policies page. Null when the site has none published: the step then shows only the agreements.
   */
  policies?: CheckoutPolicies | null;
  navigate?: (url: string) => void;
  /**
   * The photography flow: a session with the in-house photographer in one
   * studio. The same steps as renting a studio, with a package in place of a
   * duration, and with times at which the photographer is free too.
   */
  photography?: boolean;
  /** Whose sessions, in the session flow: the photographer's or the content creator's (question 69). */
  service?: Service;
}

/**
 * The booking screen. What a client chose and typed is kept in the tab while the booking is in the making, so that a
 * refresh, or the browser's Back button from another page, brings it back (src/lib/booking-progress.ts). With something
 * kept, the screen is made anew from it once the page has started: the server drew it empty.
 */
export function BookingFlow(props: BookingFlowProps) {
  const storageKey = `booking-in-the-making:${props.photography ? (props.service ?? "photography") : "rental"}`;
  const kept = useKeptBooking(storageKey);
  return <BookingWizard key={kept ? "kept" : "new"} kept={kept ?? null} ready={kept !== undefined} storageKey={storageKey} {...props} />;
}

function BookingWizard({
  catalog,
  navigate = loadPage,
  photography = false,
  service = "photography",
  policies = null,
  kept,
  ready,
  storageKey,
}: BookingFlowProps & {
  /** What the tab kept of this booking, to start from; null for a screen that starts empty. */
  kept: KeptBooking | null;
  /**
   * Whether what the tab kept has been read. Not while the page starts: the screen on show is then the empty one the
   * server drew, and it leaves the address and the browser's history alone, or it would take away the step's mark
   * before the screen made from what was kept reads it (the development server's runs of 2026-11-27).
   */
  ready: boolean;
  storageKey: string;
}) {
  const words = SERVICE_WORDS[service];
  const router = useRouter();
  const searchParams = useSearchParams();

  // `?by=date` opens the date-first path, as the home page's "Know the time?" does (the owner's brief of 2026-11-24, item 2).
  const [mode, setMode] = useState<Mode>(() => (photography ? "studio" : kept ? kept.mode : searchParams.get("by") === "date" ? "time" : "studio"));
  // With something kept, the step the address marks, as far as what was kept answers the steps before it.
  const [stepIndex, setStepIndex] = useState(() => {
    if (!kept) return 0;
    const steps = ORDER[photography ? "studio" : kept.mode];
    return stepToShowAgain(kept, Math.max(0, stepOfHash(window.location.hash, steps)), steps);
  });
  /** Whether the lengths behind "More" are shown. */
  const [moreLengths, setMoreLengths] = useState(kept?.moreLengths ?? false);
  // A link can choose the studios, the day and the length: `?studio=paris,dayglow&date=…&duration=120`, as the
  // waitlist's email does (src/server/waitlist.ts).
  const [studioIds, setStudioIds] = useState<string[]>(() => {
    const slugs = (searchParams.get("studio") ?? "").split(",");
    const chosen = catalog.studios.filter((s) => (kept ? kept.studioIds.includes(s.id) : slugs.includes(s.slug))).map((s) => s.id);
    return photography ? chosen.slice(0, 1) : chosen;
  });
  /** What the date field holds. While a date is typed it passes through values such as 0002-12-28. */
  const [dateInput, setDateInput] = useState(() => {
    if (kept) return kept.date;
    const linked = searchParams.get("date") ?? "";
    return isIsoDate(linked) ? linked : "";
  });
  /** The date chosen: what the field holds, once that is a real date. */
  const date = isIsoDate(dateInput) ? dateInput : "";
  const [durationChoice, setDuration] = useState(() => (kept ? kept.duration : Number(searchParams.get("duration")) || 0));
  const [start, setStart] = useState<number | null>(kept?.start ?? null);
  /** How many of each add-on: 1 for one ticked, more for one taken in a quantity (an extra guest). */
  /**
   * The add-ons of a booking being moved (`?addons=id:2,id:1`, from a reschedule's link: questions 175 and 168): chosen
   * again for the new time, and named when one is not free then.
   */
  const [movedAddons] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      (searchParams.get("addons") ?? "")
        .split(",")
        .map((pair) => pair.split(":"))
        .map(([id, quantity]) => [id, Math.floor(Number(quantity))] as const)
        .filter(([id, quantity]) => quantity > 0 && catalog.addons.some((addon) => addon.id === id)),
    ),
  );
  const [addonCounts, setAddonCounts] = useState<Record<string, number>>(() =>
    // An add-on the owners took away since is not brought back.
    Object.fromEntries(Object.entries(kept?.addonCounts ?? movedAddons).filter(([id]) => catalog.addons.some((addon) => addon.id === id))),
  );
  const [name, setName] = useState(kept?.name ?? "");
  const [email, setEmail] = useState(kept?.email ?? "");
  const [phone, setPhone] = useState(kept?.phone ?? "");
  /** A signed-in client's own details were asked for (`fetchOwnDetails`): once for each screen. */
  const ownAsked = useRef(false);
  const [notes, setNotes] = useState(kept?.notes ?? "");
  // The agreement to the policies is not kept: it is given again after a refresh.
  const [terms, setTerms] = useState(false);
  /** The questions and agreements of the policies step, for the booking they were read for (`key`). */
  const [forms, setForms] = useState<{ key: string; questions: FormQuestion[]; agreements: FormAgreement[] } | null>(null);
  /** The client's answers to the intake questions, by question. */
  const [answers, setAnswers] = useState<Record<string, string | boolean>>(kept?.answers ?? {});
  /**
   * The statements the client initialed (the owner, 2026-11-27), by statement: the initials they clicked in, and the
   * words they stood beside. One counts only while both are still so: another name gives other initials, and other
   * words are another statement. Like the agreement, not kept through a refresh.
   */
  const [initialed, setInitialed] = useState<Record<string, { initials: string; words: string }>>({});
  /** Whether the client has scrolled to the end of the policies: the agreement can be ticked only then. */
  const [readToEnd, setReadToEnd] = useState(false);
  /** How many of each prop are free at the chosen time (the owner's admin brief of 2026-11-22, item 10), for `key`. */
  const [propsFreeNow, setPropsFreeNow] = useState<{ key: string; free: Record<string, number>; away: string[] } | null>(null);
  // A reschedule's link fills its code in (question 175).
  const [codeInput, setCodeInput] = useState(kept?.codeInput ?? searchParams.get("code") ?? "");
  const [applied, setApplied] = useState<AppliedCode | null>(kept?.applied ?? null);
  const [codeError, setCodeError] = useState("");
  const [checkingCode, setCheckingCode] = useState(false);

  const today = useSyncExternalStore(subscribeNever, browserToday, serverToday);
  const [availability, setAvailability] = useState<DayAvailability | null>(null);
  /** The month the calendar shows, once the client has moved it; until then, the chosen date's or the first open one's. */
  const [shownMonth, setShownMonth] = useState("");
  /** Which days of a month the chosen length fits on, for the studios chosen (`key`): from `/api/availability/month`. */
  const [monthDays, setMonthDays] = useState<{ key: string; days: Record<string, boolean> } | null>(null);
  /** The latest month asked for: an answer to an earlier question is not shown over it. */
  const monthRequest = useRef(0);
  const [loadingSlots, setLoadingSlots] = useState(false);
  /** The day whose times were asked for last (`fetchAvailability`). */
  const askedDateRef = useRef("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  /**
   * The id of the attempt to book on its way. Sent again with a retry that
   * follows no answer at all (the connection dropped), so that a booking that
   * was made and paid is found and not made again; any answer, and any step
   * back, ends the attempt.
   */
  const requestIdRef = useRef<string | null>(null);
  const topRef = useRef<HTMLDivElement>(null);
  // A new step takes the keyboard's focus to its heading. The button that was pressed goes away with its step, so
  // without this the next Tab starts again from the top of the page, and a screen reader says nothing of the change.
  // Not on the first one: the page has only just opened.
  const shownStep = useRef(stepIndex);
  useEffect(() => {
    if (shownStep.current === stepIndex) return;
    shownStep.current = stepIndex;
    topRef.current?.querySelector<HTMLElement>(".wizard-panel h3")?.focus({ preventScroll: true });
  }, [stepIndex]);

  const steps = ORDER[mode];
  const step = steps[stepIndex];

  // ── The browser's history, and what the tab keeps (src/lib/booking-progress.ts) ──
  /**
   * How many entries of the browser's history, right below this one, are earlier steps of this booking: what "← Back"
   * goes back through. 0 when the screen cannot tell (it was opened on this step): "← Back" then changes this entry.
   */
  const depth = useRef(kept?.depth ?? 0);
  /** The moves through the history that the screen made itself, each of which the browser reports once: they need no answer. */
  const ownMoves = useRef(0);
  /** The address of the page the screen is on: an entry of another page is the router's to show. */
  const ownPath = useRef("");
  /** The booking was made: nothing is kept of it any more. */
  const made = useRef(false);
  /** What a step reads when it is reached was read for the step the screen started on. */
  const startRead = useRef(false);
  // What the browser's events call, as it is on the latest drawing of the screen (set below, after those functions).
  const onShown = useRef(() => {});
  const onHistory = useRef(() => {});
  // Kept in the tab as it changes, until the booking is made. Nothing is written while the screen is as it started:
  // the empty screen the server drew is on show while the page starts, before what the tab kept is read
  // (`useKeptBooking`), and writing then would take that away (the development server's and WebKit's runs of
  // 2026-11-27, where a refresh brought nothing back).
  const startedAs = useRef<string | null>(null);
  useEffect(() => {
    if (made.current) return;
    const now = {
      mode,
      studioIds,
      date: isIsoDate(dateInput) ? dateInput : "",
      duration: durationChoice,
      start,
      moreLengths,
      addonCounts: Object.fromEntries(Object.entries(addonCounts).filter(([, count]) => count > 0)),
      name,
      email,
      phone,
      notes,
      answers,
      codeInput,
      applied,
    };
    const state = JSON.stringify([stepIndex, now]);
    startedAs.current ??= state;
    if (startedAs.current === state) return;
    // Changed once, it is written from then on, also when it comes back to how it started.
    startedAs.current = "";
    storeBooking(storageKey, { ...now, at: Date.now(), depth: depth.current });
  }, [storageKey, mode, stepIndex, studioIds, dateInput, durationChoice, start, moreLengths, addonCounts, name, email, phone, notes, answers, codeInput, applied]);
  const { settings, rules, bundlePrices } = catalog;
  // The sales on now (src/lib/domain/sale.ts), by the studio's day: for the day chosen, and before one is chosen for
  // any day, as a price list shows them. A session has a price of its own and is never on sale. The server works the
  // same out again for what it charges.
  const salesNow = useMemo(() => (photography ? [] : salesInForce(catalog.sales, today, date || null, catalog.holidays)), [photography, catalog.sales, today, date, catalog.holidays]);
  const sale = useMemo(() => bookingSale(salesNow, catalog.studios.map((studio) => studio.id)), [salesNow, catalog.studios]);
  /** The studios' prices as the sale lowers them, to show beside the usual ones. */
  const saleRules = useMemo(() => listsOnSale(rules, bundlePrices, sale).rules, [rules, bundlePrices, sale]);
  /** The sale of the studios chosen, as the server works it out (`saleFor`): what the booking is priced under. */
  const ownSale = useMemo(() => bookingSale(salesNow, studioIds), [salesNow, studioIds]);

  const dayType: DayType = date ? dayTypeFor(catalog, date) : "weekday";
  /**
   * How far ahead this kind of booking has to be made. A session with the photographer needs more notice; content
   * creation's is business days (question 69), from the start of its first day.
   */
  const contentNotice = photography && service === "content";
  const leadHours = contentNotice ? 0 : noticeHours(settings, photography);
  const noticeWords = contentNotice ? businessDaysInWords(settings.contentNoticeBusinessDays) : hoursInWords(leadHours);
  /** The first date that can have a free time at all: whole days of notice from today. */
  const firstDate = today ? (contentNotice ? afterBusinessDays(today, settings.contentNoticeBusinessDays) : addDays(today, Math.floor(leadHours / 24))) : "";
  // The month calendar (the owner's brief of 2026-11-22, item 3): from the first month with a day that can be booked to
  // the month bookings open up to.
  const firstMonth = firstDate.slice(0, 7);
  const lastMonth = today ? addDays(today, settings.maxAdvanceDays).slice(0, 7) : "";
  const month = shownMonth || (date ? date.slice(0, 7) : firstMonth);
  const monthKeyOf = (forMonth: string, minutes: number) => `${forMonth}|${mode === "time" ? "any" : studioIds.join(",")}|${minutes}|${photography ? service : 0}`;

  // ── What can be chosen ─────────────────────────────────────────────────────
  /** The session packages of the chosen studio, shortest first. Only in the photography flow. */
  const packages = useMemo(
    () =>
      photography
        ? sessionsOf(catalog.photoPackages, service)
            .filter((p) => p.studioId === studioIds[0])
            .sort((a, b) => a.durationMinutes - b.durationMinutes)
        : [],
    [photography, service, catalog.photoPackages, studioIds],
  );

  const durations = useMemo(() => {
    if (photography) return packages.map((p) => p.durationMinutes);
    if (mode === "studio") {
      // The length is chosen before the day: every length the studios are priced for on some kind of day. Once a day is
      // chosen, those of its kind of day, which the month calendar only offers days for.
      if (date) return bookableDurations(studioIds, dayType, rules, bundlePrices);
      return [...new Set([...bookableDurations(studioIds, "weekday", rules, bundlePrices), ...bookableDurations(studioIds, "weekend", rules, bundlePrices)])].sort((a, b) => a - b);
    }
    // The time first: every length a studio or a bundle is priced for on that kind of day; before a day is chosen
    // (the length comes first, above the month calendar, as when booking by studio), on either kind of day.
    const all = new Set([...rules.filter((r) => !date || r.dayType === dayType), ...bundlePrices].filter(offeredLength).map((r) => r.durationMinutes));
    return [...all].sort((a, b) => a - b);
  }, [photography, packages, mode, studioIds, date, dayType, rules, bundlePrices]);

  /** The chosen studios' own price list together, when the owners gave them one: the same on every day. */
  const together = useMemo(() => (photography ? [] : bundleList(studioIds, bundlePrices)), [photography, studioIds, bundlePrices]);
  /** A chosen duration stops counting once the current selection no longer offers it. */
  const duration = durations.includes(durationChoice) ? durationChoice : 0;
  const shownDays = monthDays && monthDays.key === monthKeyOf(month, duration) ? monthDays.days : null;
  const session = photography ? (packages.find((p) => p.durationMinutes === duration) ?? null) : null;

  const slotOptions: SlotOptions | null = useMemo(
    () =>
      availability && duration > 0
        ? {
            durationMinutes: duration,
            incrementMinutes: settings.slotIncrementMinutes,
            earliestStartMinute: availability.earliestStartMinute,
          }
        : null,
    [availability, duration, settings.slotIncrementMinutes],
  );

  /** Studios that have a price for the chosen duration on this kind of day: their own, or one with other studios. */
  const pricedStudioIds = useMemo(
    () =>
      catalog.studios
        .filter((s) => findPrice(s.id, dayType, duration, rules) !== null || bundlePrices.some((price) => price.durationMinutes === duration && price.studioIds.includes(s.id)))
        .map((s) => s.id),
    [catalog.studios, dayType, duration, rules, bundlePrices],
  );

  const grid = useMemo(() => {
    if (!availability || !slotOptions || availability.problem) return null;
    return availabilityGrid(
      availability.days.filter((d) => pricedStudioIds.includes(d.studioId)),
      slotOptions,
    );
  }, [availability, slotOptions, pricedStudioIds]);

  const startsForChosenStudios = useMemo(() => {
    if (!availability || !slotOptions || availability.problem) return [];
    const days = studioIds.map((id) => availability.days.find((d) => d.studioId === id));
    if (days.length === 0 || days.some((d) => !d)) return [];
    if (photography) {
      // A session needs the photographer as well: only times at which both are free.
      if (!availability.photographer) return [];
      days.push(availability.photographer);
    }
    return combinedStarts(days as NonNullable<(typeof days)[number]>[], slotOptions);
  }, [availability, slotOptions, studioIds, photography]);

  const offeredTimes = mode === "studio" ? startsForChosenStudios : (grid?.times ?? []);
  // Join the waitlist (the owner's brief of 2026-11-22, item 4): in the studio-first flow, for a day that can be booked,
  // inside the hours every chosen studio is open.
  const waitlistHours = (() => {
    if (mode !== "studio" || !availability || availability.problem || duration <= 0 || studioIds.length === 0) return null;
    const days = studioIds.map((id) => availability.days.find((day) => day.studioId === id));
    if (days.some((day) => !day || day.openMinute === null || day.closeMinute === null)) return null;
    const open = Math.max(...days.map((day) => day!.openMinute!));
    const close = Math.min(...days.map((day) => day!.closeMinute!));
    return close - open >= duration ? { open, close } : null;
  })();

  const freeAtStart = useMemo(
    () => (grid && start !== null ? studiosFreeAt(grid, start) : []),
    [grid, start],
  );

  const availableAddons = catalog.addons.filter((a) => a.studioId === null || studioIds.includes(a.studioId));
  // Extra guests these studios can take: each studio's own, and the owners' limit for studios booked together.
  const guestsAllowed = extraGuestsFor(catalog, studioIds);
  /** The time the props' free counts were read for. */
  const propsKey = `${date}|${start}|${duration}`;
  /** How many of a prop are free at the chosen time; undefined for an add-on with no limit, or before they are read. */
  const freeOf = (addonId: string) => (propsFreeNow && propsFreeNow.key === propsKey ? propsFreeNow.free[addonId] : undefined);
  /** Whether a prop is away on the chosen day (marked unavailable for a while in Props & Resources). */
  const awayOf = (addonId: string) => propsFreeNow !== null && propsFreeNow.key === propsKey && propsFreeNow.away.includes(addonId);
  /** Why a prop cannot be taken, or fewer of it, at the chosen time. */
  const takenText = (addonId: string) => (awayOf(addonId) ? "Not available on this day." : "Already reserved at this time.");
  /** The most of an add-on this booking can take. */
  const mostOf = (addon: (typeof catalog.addons)[number]) =>
    Math.min(addon.kind === "people" ? Math.min(addon.maxQuantity, guestsAllowed) : addon.maxQuantity, freeOf(addon.id) ?? Number.POSITIVE_INFINITY);
  // Equipment (questions 155 and 156): what comes with these studios, what can be reserved, and the add-ons as before.
  const includedHere = includedFor(catalog.equipment ?? [], studioIds);
  const equipmentHere = availableAddons.filter((addon) => addon.category !== null);
  /** What the booking being moved had that cannot all come along at the chosen time (question 168). */
  const notMoved = catalog.addons.filter((addon) => (movedAddons[addon.id] ?? 0) > 0 && (!availableAddons.includes(addon) || mostOf(addon) < movedAddons[addon.id]));
  const plainAddons = availableAddons.filter((addon) => addon.category === null);
  const addonRow = (addon: (typeof catalog.addons)[number]) => (
    <AddonChoice
      key={addon.id}
      addon={addon}
      chosen={addonCounts[addon.id] ?? 0}
      most={mostOf(addon)}
      free={freeOf(addon.id)}
      takenText={takenText(addon.id)}
      guestsAllowed={guestsAllowed}
      studioCount={studioIds.length}
      settings={settings}
      onCount={(many) => setAddonCounts((current) => ({ ...current, [addon.id]: many }))}
    />
  );
  const studioOffer = multiStudioSaving(catalog) || bundleOffer(catalog);
  const combinationError = studioCombinationError(catalog.studios, studioIds);

  // A code is tied to an email address, so it stops applying if the address changes.
  const normalizedEmail = email.trim().toLowerCase();
  const current = applied && applied.email === normalizedEmail ? applied : null;
  const promo = current && !current.membership ? current : null;
  // A membership's hours pay only for the studios of its plan, never a photography session: chosen otherwise after the
  // code was applied, they are left out of the price, and the screen says why (the tester's finding of 2026-11-18).
  const memberApplied = current?.membership ? current : null;
  const memberFits = memberApplied !== null && !photography && studioIds.every((id) => memberApplied.membership!.studioIds.includes(id));
  const member = memberFits ? memberApplied : null;

  const price: Quote | null = useMemo(() => {
    if (studioIds.length === 0 || duration <= 0 || combinationError) return null;
    if (photography && !session) return null;
    try {
      // Priced as the server will charge it: both build the price in `selectionQuote`.
      return selectionQuote(catalog, {
        studioIds,
        date: date || null,
        durationMinutes: duration,
        // A number chosen before the studios changed is kept within what the booking can now take.
        addons: availableAddons
          .map((addon) => ({ addonId: addon.id, quantity: Math.min(addonCounts[addon.id] ?? 0, mostOf(addon)) }))
          .filter((selection) => selection.quantity > 0),
        promo,
        membership: member?.membership ?? null,
        session: session ? { priceCents: session.priceCents, service: session.service } : null,
        bookedOn: today,
      }).price;
    } catch {
      return null;
    }
    // availableAddons, guestsAllowed and mostOf are derived from studioIds, the catalog and what is free at the time
    // (`propsFreeNow`, for `propsKey`): the price is worked out again once that is read, so that equipment moved with a
    // booking and not free then leaves the price (the tester's pass A of 2026-12-11, F4; before, only a code did it).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, studioIds, date, duration, addonCounts, promo, member, photography, session, combinationError, today, propsFreeNow, propsKey]);

  const needsCard = price !== null && price.totalCents > 0;
  // The payment configuration and Square's card form, on the payment step of a booking that costs money.
  const cardForm = useCardForm(step === "pay" && needsCard, "card-container", {
    googlePayContainerId: GOOGLE_PAY_CONTAINER,
    amountCents: price?.totalCents ?? 0,
  });

  // ── Loading data ───────────────────────────────────────────────────────────
  const fetchAvailability = useCallback(async (forDate: string) => {
    // Days are chosen one after another on the calendar: only the answer for the last one asked about is shown.
    askedDateRef.current = forDate;
    setLoadingSlots(true);
    try {
      const response = await fetch(`/api/availability?date=${encodeURIComponent(forDate)}${photography ? `&photography=1&service=${service}` : ""}`, {
        cache: "no-store",
      });
      if (!response.ok) throw new Error();
      const answer = (await response.json()) as DayAvailability;
      if (askedDateRef.current === forDate) setAvailability(answer);
    } catch {
      if (askedDateRef.current === forDate) setError("Could not load availability. Please try again.");
    } finally {
      if (askedDateRef.current === forDate) setLoadingSlots(false);
    }
  }, [photography, service]);

  /** Check the code typed (or brought by a reschedule's link) and use it; answers whether it now counts. */
  async function applyCode(): Promise<boolean> {
    const code = codeInput.trim();
    if (!code || !price || checkingCode) return false;
    if (!/^\S+@\S+\.\S+$/.test(normalizedEmail)) {
      setCodeError("Enter your email address first: codes are tied to the address they were sent to.");
      return false;
    }
    setCodeError("");
    setCheckingCode(true);
    try {
      const response = await fetch("/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studioIds,
          date,
          durationMinutes: duration,
          addons: price.addonLines.map((line) => ({ addonId: line.addonId, quantity: line.quantity })),
          promoCode: code,
          email: normalizedEmail,
          photography,
          service,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        promo?: Omit<AppliedCode, "email"> | null;
        membership?: { code: string; minutesLeft: number; weekendDifference: boolean; studioIds: string[]; studioNames: string[] } | null;
      };
      if (response.ok && data.ok && data.membership) {
        const { code: memberCode, ...membership } = data.membership;
        setApplied({ code: memberCode, kind: "amount", value: 0, membership, email: normalizedEmail });
        setCodeInput("");
        return true;
      } else if (response.ok && data.ok && data.promo) {
        setApplied({ ...data.promo, email: normalizedEmail });
        setCodeInput("");
        return true;
      }
      setCodeError(data.message || "That code could not be applied.");
      return false;
    } catch {
      setCodeError("Could not check the code. Please try again.");
      return false;
    } finally {
      setCheckingCode(false);
    }
  }

  /** Read which days of a month a booking of the chosen studios fits on, for `minutes`. */
  async function fetchMonth(forMonth: string, minutes: number) {
    // Booking by date asks for the days any studio fits on (question 185); booking by studio, those of its studios.
    const anyStudio = mode === "time" && !photography;
    if (!forMonth || minutes <= 0 || (!anyStudio && studioIds.length === 0)) return;
    const request = ++monthRequest.current;
    const key = monthKeyOf(forMonth, minutes);
    try {
      const response = await fetch(
        anyStudio
          ? `/api/availability/month?month=${forMonth}&any=1&duration=${minutes}`
          : `/api/availability/month?month=${forMonth}&studios=${studioIds.join(",")}&duration=${minutes}${photography ? `&photography=1&service=${service}` : ""}`,
        { cache: "no-store" },
      );
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; days?: Record<string, boolean> };
      if (request === monthRequest.current) setMonthDays({ key, days: response.ok && data.ok && data.days ? data.days : {} });
    } catch {
      if (request === monthRequest.current) setMonthDays({ key, days: {} });
    }
  }

  /** The booking the policies step's questions and agreements were read for. */
  const formsKey = `${studioIds.join(",")}|${date}|${photography ? 1 : 0}`;
  const studioName = (id: string) => catalog.studios.find((s) => s.id === id)?.name ?? "";
  const chosenNames = studioIds.map(studioName).join(" + ");
  /** The client's initials, from the full name they gave at the details. */
  const initials = initialsOf(name);
  /** The statements of the booking's form that are initialed, apart from its questions. */
  const statements = (forms?.questions ?? []).filter((question) => question.kind === "initials");
  const isInitialed = (statement: FormQuestion) => initials !== "" && initialed[statement.id]?.initials === initials && initialed[statement.id]?.words === statement.label;

  /** Read how many of each prop are free at the chosen time (`/api/props-free`). The booking checks again. */
  async function fetchPropsFree() {
    if (!date || start === null || duration <= 0) return;
    const key = propsKey;
    try {
      const response = await fetch(`/api/props-free?date=${date}&start=${start}&duration=${duration}`, { cache: "no-store" });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; free?: Record<string, number>; away?: string[] };
      if (response.ok && data.ok) setPropsFreeNow({ key, free: data.free ?? {}, away: data.away ?? [] });
    } catch {
      // Without the counts the add-ons are offered as usual, and the booking says if a prop is taken.
    }
  }

  /**
   * A signed-in client's own name, email address and phone number, into the fields that are still empty, so that they
   * are not typed again (`/api/own-details`; the owners' decision of 2026-11-27). Asked once, when the details are
   * first reached, and only when the menu's cookie says someone is signed in: the page is the same for everyone. Not
   * as the page opens: WebKit reports a request still on its way when a page is left as an error of that page. And not
   * with the page itself: drawn for each request, the screen came late, and a link pressed meanwhile led nowhere
   * (React's error #412; CI's WebKit jobs of 2026-11-27).
   */
  async function fetchOwnDetails() {
    if (ownAsked.current || !hintsSignedIn(document.cookie)) return;
    ownAsked.current = true;
    try {
      const response = await fetch("/api/own-details", { cache: "no-store" });
      const data = (await response.json().catch(() => ({}))) as { details?: OwnDetails | null };
      const own = response.ok ? data.details : null;
      if (!own) return;
      // Only what is still empty: what the client typed, or what a refresh brought back, stays.
      setName((typed) => typed || own.name);
      setEmail((typed) => typed || own.email);
      setPhone((typed) => typed || own.phone);
    } catch {
      // Without an answer the fields stay empty, as they were before.
    }
  }

  /** Read the questions and agreements a booking of these studios on this day meets (`/api/checkout-forms`). */
  async function fetchForms() {
    const key = formsKey;
    try {
      const response = await fetch(`/api/checkout-forms?studios=${studioIds.join(",")}&date=${date}${photography ? `&service=${service}` : ""}`, { cache: "no-store" });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; questions?: FormQuestion[]; agreements?: FormAgreement[] };
      if (!response.ok || !data.ok) throw new Error();
      setForms({ key, questions: data.questions ?? [], agreements: data.agreements ?? [] });
    } catch {
      setError("Could not load the studio's booking form. Please try again.");
    }
  }

  function showMonth(next: string) {
    setShownMonth(next);
    void fetchMonth(next, duration);
  }

  // ── Navigation ─────────────────────────────────────────────────────────────
  /** What a step shows that is read when the step is reached. */
  function readFor(target: Step, options: { refetch?: boolean } = {}) {
    // Availability is read fresh whenever the customer reaches a step that shows it.
    if ((target === "when" || target === "studios") && date && (options.refetch || availability?.date !== date)) {
      void fetchAvailability(date);
    }
    // The month calendar is read fresh on each arrival too: bookings change while the client looks.
    if (target === "when" && duration > 0) void fetchMonth(month, duration);
    // The props free at the chosen time are read on each arrival at the details, where the add-ons are.
    if (target === "details") {
      void fetchPropsFree();
      void fetchOwnDetails();
    }
    // The booking form and agreements are read again for each booking they are shown for.
    if (target === "policies" && (options.refetch || forms?.key !== formsKey)) void fetchForms();
  }

  /** Show a step. The browser's history is the caller's to move: `next`, `back` and `fromHistory`. */
  function go(index: number, options: { refetch?: boolean } = {}) {
    requestIdRef.current = null;
    cardForm.newAttempt();
    setError("");
    setStepIndex(index);
    readFor(steps[index], options);
    topRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }

  /**
   * To an earlier step, by "← Back" or after the server refused the booking: shown at once, and the browser's history
   * goes back through this booking's own entries, where they are below this one. Where they are not (the screen was
   * opened on this step), this entry takes the earlier step's mark.
   */
  function back(index: number, options: { refetch?: boolean } = {}) {
    const by = stepIndex - index;
    go(index, options);
    if (by <= 0) return;
    if (depth.current >= by) {
      depth.current -= by;
      ownMoves.current += 1;
      window.history.go(-by);
    } else {
      depth.current = 0;
      window.history.replaceState(null, "", stepHash(steps[index]));
    }
  }

  /** The screen is on show (see the effect before `next`): its entry of the history marks the step it shows, and a screen that started from what was kept reads what its step needs. */
  function shown() {
    ownPath.current = window.location.pathname;
    const marked = stepOfHash(window.location.hash, steps);
    const below = marked - stepIndex;
    if (ownMoves.current > 0) {
      // A move of the screen's own through the history is on its way: React's development mode runs every effect
      // twice, and the second run would go back once more. The entry it arrives at is looked at there (`fromHistory`).
    } else if (below > 0 && depth.current >= below) {
      // An earlier step than this entry marks: the policies, after a refresh on the payment step. The history goes back
      // to that step's own entry, so that the browser's Back button then shows the step before it.
      depth.current = Math.min(depth.current - below, stepIndex);
      ownMoves.current += 1;
      window.history.go(-below);
    } else if (marked !== stepIndex && (marked !== -1 || stepIndex > 0)) {
      // Not the step this entry marked, and the screen does not know of its own entries below: nothing kept answered the
      // steps before it, or the router brought this screen back on an entry of its own. The entry takes the step's mark.
      depth.current = 0;
      window.history.replaceState(null, "", stepIndex > 0 ? stepHash(steps[stepIndex]) : `${window.location.pathname}${window.location.search}`);
    } else {
      depth.current = Math.min(depth.current, stepIndex);
    }
    if (kept && !startRead.current) {
      startRead.current = true;
      // Once this drawing is done: what it reads sets state.
      void Promise.resolve().then(() => readFor(steps[stepIndex], { refetch: true }));
    }
  }

  function switchMode(next: Mode) {
    if (next === mode) return;
    setMode(next);
    setStart(null);
    if (next === "time") setStudioIds([]);
    setError("");
    setStepIndex(0);
    // The other path begins at its own first step: the history goes back to this booking's first entry, where the
    // screen knows of it, and that entry takes the first step's mark (`fromHistory`, or here when it is this one).
    if (stepIndex > 0 && depth.current >= stepIndex) {
      depth.current = 0;
      ownMoves.current += 1;
      window.history.go(-stepIndex);
    } else {
      depth.current = 0;
      if (stepIndex > 0 || stepOfHash(window.location.hash, steps) !== -1) window.history.replaceState(null, "", stepHash(ORDER[next][0]));
    }
  }

  function toggleStudio(id: string) {
    setError("");
    if (photography) {
      // A session is in one studio: choosing another replaces the choice.
      setStudioIds([id]);
      setStart(null);
      return;
    }
    setStudioIds((current) => {
      const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
      // Keep the catalog's order so prices and names always list the same way.
      return catalog.studios.map((s) => s.id).filter((x) => next.includes(x));
    });
    if (mode === "studio") setStart(null);
  }

  function chooseDate(value: string) {
    setDateInput(value);
    // A date typed in another month moves the calendar there.
    if (isIsoDate(value) && value.slice(0, 7) !== month) {
      setShownMonth(value.slice(0, 7));
      void fetchMonth(value.slice(0, 7), duration);
    }
    setStart(null);
    setAvailability(null);
    if (mode === "time") setStudioIds([]);
    // Its times, at once, beside the calendar.
    if (step === "when") readTimes(value);
  }

  /** The start times of a day, read for the date step. A past day, or a date still being typed, has none: said without asking. */
  function readTimes(forDate: string) {
    if (!isIsoDate(forDate)) return;
    if (today && forDate < today) {
      askedDateRef.current = forDate;
      setLoadingSlots(false);
      return;
    }
    void fetchAvailability(forDate);
  }

  function chooseDuration(minutes: number) {
    setDuration(minutes);
    setStart(null);
    void fetchMonth(month, minutes);
    if (mode === "time") setStudioIds([]);
  }

  function chooseStart(minute: number) {
    setStart(minute);
    if (mode === "time") setStudioIds([]);
  }

  function validate(current: Step): string {
    switch (current) {
      case "studios":
        if (studioIds.length === 0) return "Please select at least one studio.";
        if (combinationError) return combinationError;
        // The time first: the length was chosen before the studios, and not every studio or bundle is sold for it.
        if (!photography && mode === "time" && duration > 0 && unpriced(studioIds, dayType, duration, rules, bundlePrices)) {
          return `${chosenNames} ${studioIds.length > 1 ? "are not offered together" : "is not offered by itself"} for ${durationLabel(duration)}. Choose other studios, or go back and choose another length.`;
        }
        return "";
      case "when":
        if (!date) return "Please select a date.";
        if (!duration) return "Please select a duration.";
        return start === null ? "Please select a time." : "";
      case "details":
        if (name.trim().length < 2) return "Please enter your name.";
        // The booking's own rule (src/lib/parse.ts): an address taken here is never refused at "Confirm & pay".
        if (!EMAIL_RULE.test(email.trim())) return "Please enter a valid email address.";
        if (!hasPhoneDigits(phone)) return "Please enter a phone number with at least 7 digits.";
        return "";
      case "policies": {
        if (!forms || forms.key !== formsKey) return "The studio's booking form is still loading.";
        const missing = forms.questions.find(
          (question) => question.kind !== "initials" && question.required && (question.kind === "checkbox" ? answers[question.id] !== true : !String(answers[question.id] ?? "").trim()),
        );
        if (missing) return `Please answer: ${missing.label}`;
        if (!readToEnd) return "Please read the policies to the end.";
        if (!statements.every(isInitialed)) return "Please add your initials to each statement.";
        if (!terms) return "Please agree to the studio policies to continue.";
        return "";
      }
      default:
        return "";
    }
  }

  /**
   * The browser moved to another entry of its history, by its Back or Forward button: the screen shows that entry's
   * step. Forward only as far as what is chosen now answers the steps on the way: the client may have changed
   * something after going back.
   */
  function fromHistory() {
    if (window.location.pathname !== ownPath.current) return;
    const marked = stepOfHash(window.location.hash, steps);
    if (ownMoves.current > 0) {
      ownMoves.current -= 1;
      // The entry it came to shows the step the screen shows: after the path was switched, its first step is another.
      if (marked !== stepIndex && (marked !== -1 || stepIndex > 0)) window.history.replaceState(null, "", stepHash(steps[stepIndex]));
      return;
    }
    // An entry with no mark is the booking's first.
    const target = Math.max(0, marked);
    if (target === stepIndex) return;
    if (submitting) {
      // A booking is on its way: the screen waits for its answer where it is, and the history comes back to it.
      ownMoves.current += 1;
      window.history.go(stepIndex - target);
      return;
    }
    if (target < stepIndex) {
      depth.current = Math.max(0, depth.current - (stepIndex - target));
      go(target, { refetch: true });
      return;
    }
    let reach = stepIndex;
    while (reach < target && !validate(steps[reach])) reach += 1;
    depth.current += target - stepIndex;
    if (reach !== stepIndex) go(reach, { refetch: true });
    if (reach !== target) {
      // This entry now shows an earlier step than the ones below it: "← Back" changes it, and does not go back through them.
      depth.current = 0;
      window.history.replaceState(null, "", stepHash(steps[reach]));
    }
  }

  useEffect(() => {
    onShown.current = shown;
    onHistory.current = fromHistory;
  });
  // The screen is on show: when it is first drawn, and again when the router brings back a page it kept (a page that was
  // left stays in the document, hidden, and its effects end until it shows again).
  useEffect(() => {
    if (!ready) return;
    onShown.current();
    const moved = () => onHistory.current();
    window.addEventListener("popstate", moved);
    return () => window.removeEventListener("popstate", moved);
  }, [ready]);

  async function next() {
    const problem = validate(step);
    if (problem) return setError(problem);
    // A code left in the field is used before going on: a reschedule's link fills one in, and a client who did not press
    // Apply would otherwise pay the full price and keep the old booking too (the tester's pass A of 2026-12-11, F1). One
    // that cannot be used keeps them here, with the reason beside it.
    if (step === "details" && codeInput.trim() && !(await applyCode())) return;
    // Each step is an entry of the browser's history, so that its Back button goes a step back (the owners' decision of
    // 2026-11-27). The first one gets its mark as it is left: `/book` itself stays a booking that has not begun.
    if (stepIndex === 0 && stepOfHash(window.location.hash, steps) !== 0) window.history.replaceState(null, "", stepHash(steps[0]));
    go(stepIndex + 1);
    depth.current += 1;
    window.history.pushState(null, "", stepHash(steps[stepIndex + 1]));
  }

  /** How the client pays: the card form, Apple Pay or Google Pay (question 174), or the test button. */
  async function submit(how: "card" | WalletKind | "fake" = "card") {
    // FAKE PAYMENT: "fake" is the test button, which pays with no card.
    if (!price || start === null || submitting) return;
    setError("");
    setSubmitting(true);
    let leaving = false;
    try {
      let paymentToken: string | undefined;
      if (price.totalCents > 0 && how === "fake") {
        paymentToken = FAKE_PAYMENT_TOKEN; // FAKE PAYMENT
      } else if (price.totalCents > 0 && (how === "googlePay" || how === "applePay")) {
        // The wallet's sheet: the client picks a card of their Google account or Apple's Wallet. Its token is charged
        // as a card's.
        const wallet = await cardForm.walletToken(how);
        if (!wallet.ok) {
          setError(wallet.message);
          return;
        }
        paymentToken = wallet.token;
      } else if (price.totalCents > 0) {
        // The card's bank may check the client here, on this page, before Square gives the token (3-D Secure). A press
        // after no answer sends the same token again: it is the same attempt (`useCardForm`).
        const card = await cardForm.token(buyerVerification({ amountCents: price.totalCents, intent: "CHARGE", name, email }));
        if (!card.ok) {
          setError(card.message);
          return;
        }
        paymentToken = card.token;
      }

      const response = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studioIds,
          date,
          startMinute: start,
          durationMinutes: duration,
          customer: { name: name.trim(), email: email.trim(), phone: phone.trim() },
          notes: notes.trim(),
          addons: price.addonLines.map((line) => ({ addonId: line.addonId, quantity: line.quantity })),
          // A code that does not fit this selection is not used, which the summary says.
          promoCode: member ? member.code : promo && !price.promoMisfit ? promo.code : undefined,
          photography,
          service,
          acceptTerms: true,
          // The versions read on the policies step, and the answers given there (the owner's brief of 2026-11-22, item 6).
          // And the statements initialed, each with the words it stood beside.
          accepted: [
            ...(policies ? [policiesKey(policies.versionId)] : []),
            ...(forms?.agreements ?? []).map((agreement) => agreementKey(agreement.versionId)),
            ...statements.filter(isInitialed).map((statement) => initialsKey(statement.id, statement.label)),
          ],
          answers: Object.fromEntries(Object.entries(answers).filter(([id]) => forms?.questions.some((question) => question.id === id && question.kind !== "initials"))),
          paymentToken,
          expectedTotalCents: price.totalCents,
          requestId: (requestIdRef.current ??= newRequestId()),
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        ref?: string;
        manageToken?: string;
        code?: string;
        message?: string;
      };
      if (response.ok && data.ok && data.ref && data.manageToken) {
        // Leave the button disabled: the page is about to be replaced.
        leaving = true;
        // Made: nothing of it is kept in the tab, and a later visit starts a new booking.
        made.current = true;
        storeBooking(storageKey, null);
        navigate(`/booking/${data.ref}?t=${encodeURIComponent(data.manageToken)}`);
        return;
      }
      // An answer: this attempt is over, and the next press is a new one. Unless it is still on its way.
      if (data.code !== "in_progress") {
        requestIdRef.current = null;
        cardForm.newAttempt();
      }
      if (data.code === "slot_taken") {
        setStart(null);
        back(steps.indexOf("when"), { refetch: true });
      }
      // Prices and add-ons on screen came with the page. When they have
      // changed since (a new price, an add-on withdrawn, a duration no longer
      // sold), reload them so the customer reviews what is offered now.
      const offerChanged = data.code === "price_changed" || data.code === "invalid_price";
      if (offerChanged) router.refresh();
      if (data.code === "invalid_code") {
        setApplied(null);
        back(steps.indexOf("details"));
      }
      // A prop chosen was taken by another booking at that time: back to the add-ons, with what is free now.
      if (data.code === "prop_taken") back(steps.indexOf("details"));
      // The policies or an agreement were published again meanwhile: the page shows them as they are now, read again.
      if (data.code === "policies_changed") {
        router.refresh();
        setTerms(false);
        setInitialed({});
        setReadToEnd(false);
        back(steps.indexOf("policies"), { refetch: true });
      }
      setError(
        data.code === "invalid_price"
          ? `${data.message || "Part of your selection is no longer offered."} This page now shows what is offered: please review your booking and confirm again.`
          : data.message || "Something went wrong. Please try again.",
      );
    } catch {
      // No answer at all: the attempt may have gone through. It keeps its id, so pressing again finds it if it did.
      setError(
        "We could not reach the studio's server, so we cannot tell whether your booking went through. Check your connection and press the button again: if it went through, you will see it, and your card is not charged twice.",
      );
    } finally {
      if (!leaving) setSubmitting(false);
    }
  }

  // ── Pieces of UI ───────────────────────────────────────────────────────────

  const summary = price && start !== null && (
    <PriceSummary
      price={price}
      date={date}
      start={start}
      duration={duration}
      studioName={studioName}
      session={session}
      words={words}
      photography={photography}
      ownSale={ownSale}
      promo={promo}
      member={member}
      memberApplied={memberApplied}
      settings={settings}
      special={date in catalog.specialDates}
    />
  );

  const actions = (nextLabel?: string) => (
    <div className="wizard-actions">
      {stepIndex > 0 ? (
        <button type="button" className="btn btn-outline" onClick={() => back(stepIndex - 1)} disabled={submitting}>
          ← Back
        </button>
      ) : (
        <span />
      )}
      {nextLabel && (
        <button type="button" className="btn btn-dark" onClick={() => void next()} disabled={checkingCode}>
          {nextLabel} →
        </button>
      )}
    </div>
  );

  const nextLabelFor = (current: Step) => {
    const following = steps[steps.indexOf(current) + 1];
    return following ? `Next: ${STEP_LABEL[following]}` : undefined;
  };

  // The date step's two choices, which the studio-first flow shows length first (the owner's brief of 2026-11-22: Select
  // Studio, then Duration, then Date & Time) and the time-first flow date first.
  const dateField = (
    <div className="form-group">
      <label className="form-label" htmlFor="booking-date">
        Date
      </label>
      <input
        id="booking-date"
        type="date"
        className="form-control"
        value={dateInput}
        min={firstDate || undefined}
        max={today ? addDays(today, settings.maxAdvanceDays) : undefined}
        onChange={(event) => chooseDate(event.target.value)}
      />
    </div>
  );
  const lengthChoice = (
    <LengthChoice
      photography={photography}
      service={service}
      packages={packages}
      durations={durations}
      firstShown={catalog.settings.shownLengthsMinutes}
      open={moreLengths}
      duration={duration}
      onChoose={chooseDuration}
      onMore={setMoreLengths}
    />
  );

  // A seasonal decor setup in a studio chosen, on the day chosen (question 101): the client knows before choosing a time.
  const setupNotes = date
    ? setupsOn(catalog.setups ?? [], studioIds, date).map((setup) => setupNote(setup, catalog.studios.find((studio) => studio.id === setup.studioId)?.name ?? "the studio"))
    : [];
  const timesPanel = (
    <TimesPanel
      mode={mode}
      photography={photography}
      service={service}
      words={words}
      studios={catalog.studios}
      studioIds={studioIds}
      date={date}
      today={today}
      duration={duration}
      start={start}
      setupNotes={setupNotes}
      loading={loadingSlots}
      availability={availability}
      times={offeredTimes}
      grid={grid}
      firstDate={firstDate}
      noticeWords={noticeWords}
      maxAdvanceDays={settings.maxAdvanceDays}
      waitlistHours={waitlistHours}
      onChoose={chooseStart}
      onFreeNow={() => void fetchAvailability(date)}
    />
  );

  return (
    <div className="wizard-container" ref={topRef} style={{ scrollMarginTop: 90 }}>
      {salesNow.map((on) => (
        <p className="sale-banner" key={on.id}>
          <strong>{on.name}:</strong> {saleWords(on, catalog.studios)}.{saleCodesWords(on)}
        </p>
      ))}
      {!photography && (
        <div className="mode-toggle" role="radiogroup" aria-label="How would you like to book?">
          <button
            type="button"
            role="radio"
            aria-checked={mode === "studio"}
            className={`mode-option${mode === "studio" ? " selected" : ""}`}
            onClick={() => switchMode("studio")}
          >
            <strong>I know which studio I want</strong>
            Choose studios, then see when they are free.
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={mode === "time"}
            className={`mode-option${mode === "time" ? " selected" : ""}`}
            onClick={() => switchMode("time")}
          >
            <strong>I want to choose the date first</strong>
            Choose a time, then see which studios are free.
          </button>
        </div>
      )}

      <div className="wizard-progress">
        {steps.map((s, i) => (
          <span key={s} style={{ display: "contents" }}>
            {i > 0 && <span className="wizard-connector" />}
            <span className={`wizard-step-label${i === stepIndex ? " active" : i < stepIndex ? " completed" : ""}`}>
              <span className="wizard-step-name">{STEP_LABEL[s]}</span>
            </span>
          </span>
        ))}
      </div>

      {error && (
        <div className="flash flash-error" role="alert">
          {error}
        </div>
      )}

      {/* ── Studios ── */}
      {step === "studios" && (
        <div className="wizard-panel active">
          <h3 tabIndex={-1} style={{ fontSize: "1.6rem", marginBottom: ".5rem" }}>
            {photography ? "Choose your studio" : mode === "time" ? "Studios free at your time" : "Select studio(s)"}
          </h3>
          <p className="text-muted mb-3">
            {photography
              ? "Your session takes place in one studio. The price of a session includes the studio."
              : mode === "time" && start !== null
                ? `${longDateLabel(date)}, ${minutesToLabel(start)} - ${minutesToLabel(start + duration)}. Choose one or more.`
                : "Choose one studio or a bundle for the same time."}
          </p>
          {mode === "time" && loadingSlots && <p>Checking availability…</p>}
          <StudioChoice
            studios={catalog.studios}
            packages={catalog.photoPackages}
            photography={photography}
            service={service}
            mode={mode}
            chosen={studioIds}
            freeAtStart={freeAtStart}
            pricedStudioIds={pricedStudioIds}
            dayType={dayType}
            duration={duration}
            rules={rules}
            saleRules={saleRules}
            onToggle={toggleStudio}
          />
          {!photography && together.length > 0 && price && mode === "time" ? (
            <p style={{ fontSize: ".85rem" }} role="status">
              {chosenNames} together: {formatCents(price.studiosSubtotalCents)} for {durationLabel(duration)}.
            </p>
          ) : (
            !photography && studioOffer && <p style={{ fontSize: ".85rem" }}>{studioOffer}.</p>
          )}
          {actions(nextLabelFor("studios"))}
        </div>
      )}

      {/* ── Date and duration ── */}
      {step === "when" && (
        <div className="wizard-panel active">
          <h3 tabIndex={-1} style={{ fontSize: "1.6rem", marginBottom: ".5rem" }}>{photography ? "Select date, session & time" : "Select date, duration & time"}</h3>
          <p className="text-muted mb-3">
            {mode === "studio" && chosenNames ? `${chosenNames}. ` : ""}
            {leadHours > 0 || contentNotice
              ? `${photography ? "Sessions" : "Bookings"} open ${noticeWords} to ${count(settings.maxAdvanceDays, "day")} ahead.`
              : `Bookings open up to ${count(settings.maxAdvanceDays, "day")} ahead.`}{" "}
            Times are Eastern Time.
          </p>
          {/* A reschedule's link (question 175): the booking being moved keeps its time until the new one is confirmed, so
              times that overlap it are not offered. Said, so that a missing time is not a mystery (the tester's pass A of
              2026-12-11, F3). */}
          {searchParams.get("code") && (
            <p className="text-muted mb-3">
              Your current booking keeps its time until the new one is confirmed, so times that overlap it are not shown. To move to one of those, please
              contact the studio.
            </p>
          )}
          {/* The same for both ways of booking (the owners' requests of 2026-12-08, question 185: "Only the order in which
              clients select their studio and date should be different"): the length, the month calendar, the times. */}
          <div className="when-studio">
            <div className="when-length">{lengthChoice}</div>
            <div className="form-group when-day">
              <span className="form-label">Day</span>
              {duration > 0 && month ? (
                <MonthCalendar month={month} firstMonth={firstMonth} lastMonth={lastMonth} days={shownDays} selected={date} onMonth={showMonth} onChoose={chooseDate} />
              ) : (
                <p className="month-cal-wait">Choose {photography ? "a session" : "a duration"} to see the days it fits on.</p>
              )}
            </div>
            {timesPanel}
            <div className="month-cal-typed">
              <p>Or type the date:</p>
              {dateField}
            </div>
          </div>
          {mode === "studio" && price && (
            // A bundle's own prices are the same on every day: the kind of day is said where the price depends on it.
            <PriceEstimate price={price} duration={duration} studioName={studioName} session={session} words={words} dayType={date && together.length === 0 ? dayType : null} />
          )}
          {actions(nextLabelFor("when"))}
        </div>
      )}

      {/* ── Details ── */}
      {step === "details" && (
        <div className="wizard-panel active">
          <h3 tabIndex={-1} style={{ fontSize: "1.6rem", marginBottom: "1rem" }}>Your details</h3>
          <ContactFields name={name} email={email} phone={phone} notes={notes} onName={setName} onEmail={setEmail} onPhone={setPhone} onNotes={setNotes} />

          {includedHere.length > 0 && (
            <div className="price-summary equipment-included">
              <span className="form-label">{CATEGORY_HEADINGS.included}</span>
              <ul className="equipment-included-list">
                {includedHere.map((item) => (
                  <li key={item.id}>
                    <strong>{item.name}</strong>
                    {specsOf(item) && <span className="addon-description"> · {specsOf(item)}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {notMoved.length > 0 && (
            <p className="flash flash-error" role="status">
              Reserved with the booking you are moving, and not free at this time: {notMoved.map((addon) => addon.name).join(", ")}. Choose another time to keep
              it, or go on without it.
            </p>
          )}

          {equipmentHere.length > 0 && (
            // Optional, and folded away until opened (the owners' request of 2026-12-03, question 155: "an expandable
            // section"); open when something in it is chosen.
            <details className="price-summary equipment-reserve" open={equipmentHere.some((addon) => (addonCounts[addon.id] ?? 0) > 0) || undefined}>
              <summary className="form-label">Reserve Additional Equipment</summary>
              <p className="addon-description equipment-reserve-note">Optional. Equipment is reserved for your appointment and subject to availability; prices are per appointment.</p>
              {(["complimentary", "premium"] as const).map((category) => {
                const items = equipmentHere.filter((addon) => addon.category === category);
                return items.length === 0 ? null : (
                  <div key={category} className="equipment-reserve-group">
                    <span className="equipment-reserve-heading">{CATEGORY_HEADINGS[category]}</span>
                    {items.map(addonRow)}
                  </div>
                );
              })}
            </details>
          )}

          {plainAddons.length > 0 && (
            <div className="price-summary">
              <span className="form-label">Add-ons</span>
              {plainAddons.map(addonRow)}
            </div>
          )}

          <CodeField
            current={current}
            applied={applied}
            member={member}
            price={price}
            duration={duration}
            photography={photography}
            service={service}
            input={codeInput}
            checking={checkingCode}
            error={codeError}
            onInput={setCodeInput}
            onApply={() => void applyCode()}
            onRemove={() => setApplied(null)}
          />

          {summary}
          {actions(nextLabelFor("details"))}
        </div>
      )}

      {/* ── Policies and the booking form (the owner's brief of 2026-11-22, item 6) ── */}
      {step === "policies" && (
        <div className="wizard-panel active">
          <h3 tabIndex={-1} style={{ fontSize: "1.6rem", marginBottom: ".5rem" }}>
            Policies &amp; booking form
          </h3>
          {!forms || forms.key !== formsKey ? (
            <div style={{ textAlign: "center", padding: "2rem" }}>
              <div className="spinner" />
            </div>
          ) : (
            <PoliciesForm
              forms={forms}
              policies={policies}
              answers={answers}
              statements={statements}
              initials={initials}
              isInitialed={isInitialed}
              terms={terms}
              readToEnd={readToEnd}
              onAnswer={(questionId, value) => {
                setAnswers((current) => ({ ...current, [questionId]: value }));
                setError("");
              }}
              onInitial={(statement, on) => {
                setInitialed((current) => ({ ...current, [statement.id]: { initials: on ? initials : "", words: statement.label } }));
                setError("");
              }}
              onTerms={(agreed) => {
                setTerms(agreed);
                setError(""); // the usual reason an error is showing on this step
              }}
              onReadToEnd={() => setReadToEnd(true)}
            />
          )}
          {actions(nextLabelFor("policies"))}
        </div>
      )}

      {/* ── Payment ── */}
      {step === "pay" && (
        <div className="wizard-panel active">
          <h3 tabIndex={-1} style={{ fontSize: "1.6rem", marginBottom: ".5rem" }}>Payment</h3>
          {summary}
          <CardPanel
            needsCard={needsCard}
            priced={price !== null}
            cardForm={cardForm}
            onWallet={(how) => submit(how)}
            busy={submitting || !price}
          />
          <div className="wizard-actions">
            <button type="button" className="btn btn-outline" onClick={() => back(stepIndex - 1)} disabled={submitting}>
              ← Back
            </button>
            {/* FAKE PAYMENT: the wrapper holds the test button beside the real one. */}
            <div className="wizard-actions-pay">
              <button
                type="button"
                className="btn btn-dark"
                onClick={() => submit()}
                disabled={
                  submitting ||
                  !price ||
                  (needsCard &&
                    (!cardForm.config || cardForm.config.mode === "disabled" || (cardForm.config.mode === "square" && !cardForm.ready)))
                }
              >
                {submitting
                  ? "Processing…"
                  : needsCard && price
                    ? `Confirm & pay ${formatCents(price.totalCents)}`
                    : "Confirm booking"}
              </button>
              {needsCard && cardForm.config?.fakePayment && (
                <button type="button" className="btn btn-outline" onClick={() => submit("fake")} disabled={submitting || !price}>
                  {FAKE_PAYMENT_LABEL}
                </button>
              )}
            </div>
          </div>
          {needsCard && cardForm.config?.fakePayment && <p className="fake-payment-note">{FAKE_PAYMENT_NOTE}</p>}
        </div>
      )}
    </div>
  );
}
