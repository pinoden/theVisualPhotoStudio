import type { Metadata } from "next";
import { SERVICE_WORDS } from "@/lib/domain/services";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type CSSProperties } from "react";
import { getDb } from "@/db/client";
import { studios as studiosTable } from "@/db/schema";
import {
  AGENDA_DAYS,
  agendaLabel,
  BUFFER_SHOWN_MINUTES,
  CALENDAR_VIEWS,
  closedSpans,
  isCalendarView,
  isWeekPart,
  monthLabel,
  monthWeeks,
  rangeOf,
  shiftDate,
  shortDayLabel,
  weekLabel,
  weekPartDays,
  type CalendarView,
  type WeekPart,
} from "@/lib/domain/calendar";
import { appointmentLook, calendarColumns, hoursText, lanesOf, overlapColumns, type AppointmentLook } from "@/lib/domain/appointment-look";
import { LABEL_TEXT, type LabelKey } from "@/lib/domain/labels";
import { formatCents } from "@/lib/domain/pricing";
import { addDays, isIsoDate, isoWeekday, longDateLabel, minutesToLabel, type IsoDate } from "@/lib/domain/time";
import { can } from "@/lib/abilities";
import { studioCombinationError } from "@/lib/catalog-view";
import { count } from "@/lib/words";
import { getAppointment, moveOptions } from "@/server/appointments";
import { loadCalendar, type CalendarAppointment, type CalendarBlock } from "@/server/calendar";
import { loadCatalog, type CatalogStudio } from "@/server/catalog";
import { requireStaff } from "@/server/session";
import { localDateOf, localMinuteOn } from "@/server/tz";
import { AdminFrame, AdminLoading } from "../frame";
import { AppointmentDialog } from "./AppointmentDialog";
import { ZoomSelect } from "./ZoomSelect";

export const metadata: Metadata = { title: "Calendar", robots: { index: false } };

export default function CalendarPage(props: PageProps<"/admin/calendar">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <Calendar searchParams={props.searchParams} />
    </Suspense>
  );
}

const VIEW_NAME: Record<CalendarView, string> = { month: "Month", week: "Week", day: "Day", agenda: "Agenda" };
/** The admin's weeks start on Monday (the owner, 2026-11-28); the clients' calendar keeps Sunday. */
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** The parts of a week the Week view can show (the owner, 2026-11-28). */
const WEEK_PART_NAME: Record<WeekPart, string> = { all: "Whole week", "mon-thu": "Mon-Thu", "fri-sun": "Fri-Sun" };
/** How many appointments a day of the month view lists before "+2 more". */
const MONTH_CELL_LIMIT = 4;

/** Custom properties for a block on the time grid: where it starts, how long it is, and its studio's colour. */
const place = (top: number, length: number, color?: string) =>
  ({ "--top": top, "--len": length, ...(color ? { "--studio": color } : {}) }) as CSSProperties;

/** One appointment as the calendar draws it: once, a bundle too, in the studios it holds among those shown. */
interface Entry extends CalendarAppointment {
  held: CatalogStudio[];
  look: AppointmentLook;
  /** The calendar as it is, with this appointment open over it. */
  openHref: string;
}

/**
 * How large the time grid is drawn (the owner's admin brief of 2026-11-22, item 9, as in Acuity; and of 2026-11-23:
 * "0.25; 0.5; 0.75; normal; 1.25; 1.5; 2"): each size a share of the normal one, a minute 1.15 pixels high, the size the
 * calendar always had. It changes no length and no step. Below 0.75 an appointment says its time and client on one line.
 */
const NORMAL_PPM = 1.15;
const ZOOMS = { "0.25": 0.25, "0.5": 0.5, "0.75": 0.75, "1": 1, "1.25": 1.25, "1.5": 1.5, "2": 2 } as const;
type Zoom = keyof typeof ZOOMS;
// In this order: an object lists keys such as "1" and "2" before the others.
const ZOOM_ORDER: Zoom[] = ["0.25", "0.5", "0.75", "1", "1.25", "1.5", "2"];
const ZOOM_SIZES = ZOOM_ORDER.map((value) => ({ value, label: value === "1" ? "Normal" : `${value}×` }));
const ppmOf = (zoom: Zoom) => ZOOMS[zoom] * NORMAL_PPM;
/** Drawn small: tighter, the rest of an appointment's words a scroll away inside it. */
const small = (ppm: number) => ppm < 0.75 * NORMAL_PPM;
const isZoom = (value: unknown): value is Zoom => typeof value === "string" && Object.hasOwn(ZOOMS, value);

/**
 * The admin calendar, for both levels of the admin. Every control is a link
 * or a form that reloads the page with a new address, so there is nothing
 * here that does not work without scripts, and a view can be bookmarked.
 */
async function Calendar({ searchParams }: Pick<PageProps<"/admin/calendar">, "searchParams">) {
  await connection();
  const viewer = await requireStaff("/admin/calendar");
  const query = await searchParams;
  const db = await getDb();
  const today = localDateOf(new Date());

  const view: CalendarView = isCalendarView(query.view) ? query.view : "week";
  const date = typeof query.date === "string" && isIsoDate(query.date) ? query.date : today;
  const catalog = await loadCatalog(db);
  const chosen = catalog.studios.find((studio) => studio.slug === query.studio);
  // Paris in the middle, so that every bundle is side by side and drawn as one appointment.
  const studios = chosen ? [chosen] : calendarColumns(catalog.studios);
  const zoom: Zoom = isZoom(query.zoom) ? query.zoom : "1";
  const part: WeekPart = isWeekPart(query.part) ? query.part : "all";

  const span = rangeOf(view, date);
  const data = await loadCalendar(db, viewer, catalog, span);
  const visible = new Set(data.days);

  const href = (to: { view?: CalendarView; date?: IsoDate; studio?: string | null; zoom?: Zoom; part?: WeekPart; open?: string }) => {
    const studio = to.studio === undefined ? (chosen?.slug ?? null) : to.studio;
    const scale = to.zoom ?? zoom;
    const days = to.part ?? part;
    return `/admin/calendar?view=${to.view ?? view}&date=${to.date ?? date}${studio ? `&studio=${studio}` : ""}${scale === "1" ? "" : `&zoom=${scale}`}${days === "all" ? "" : `&part=${days}`}${to.open ? `&open=${encodeURIComponent(to.open)}` : ""}`;
  };
  // One entry for each appointment that holds a studio being shown. It keeps its bundle's name and colour when one studio is shown.
  const entries: Entry[] = data.appointments.flatMap((appointment) => {
    const held = studios.filter((studio) => appointment.studioIds.includes(studio.id));
    const all = catalog.studios.filter((studio) => appointment.studioIds.includes(studio.id));
    return held.length === 0 ? [] : [{ ...appointment, held, look: appointmentLook(all, appointment.photography), openHref: href({ open: appointment.ref }) }];
  });
  const blocks = data.blocks.filter((block) => studios.some((studio) => studio.id === block.studioId));

  const mayBook = can(viewer, "createBookings", catalog.settings);
  // A tap on a free time: the new booking with that day, studio and start chosen, an hour long to start with.
  const bookAt: BookAt = mayBook
    ? (day, studioId, minute) => `/admin/calendar/new?date=${day}${studioId ? `&studio=${studioId}` : ""}&start=${minute}`
    : null;
  const nowMinute = localMinuteOn(new Date(), today);

  // The appointment open over the calendar, if one is (the owner's admin brief of 2026-11-22, item 5): one this viewer
  // may see. Its colour comes from every studio, a studio taken off the site since included.
  const openRef = typeof query.open === "string" ? query.open : null;
  const opened = openRef ? await getAppointment(db, viewer, openRef, new Date()) : null;
  const openedLook = opened
    ? appointmentLook(
        (await db.select({ id: studiosTable.id, slug: studiosTable.slug, name: studiosTable.name, color: studiosTable.color }).from(studiosTable)).filter((studio) =>
          opened.studios.includes(studio.name),
        ),
        opened.photography?.service ?? false,
      )
    : null;
  // Rescheduling inside the pop-up (item 5): `&move=<date>` shows the times free on that date, as the appointment's page does.
  const moving = opened !== null && opened.may.move && typeof query.move === "string";
  const moveDate = moving && !opened.moveBlocked && typeof query.move === "string" && isIsoDate(query.move) ? query.move : null;
  const anyTime = viewer.role === "owner" && query.anyTime === "1";
  const moveTimes = opened && moveDate ? await moveOptions(db, viewer, opened.ref, moveDate, new Date(), { anyTime }) : null;
  const openedHref = opened ? href({ open: opened.ref }) : "";
  const move = opened && moving
    ? {
        date: moveDate,
        times: moveTimes,
        dateForm: {
          action: "/admin/calendar",
          keep: { view, date, ...(chosen ? { studio: chosen.slug } : {}), ...(zoom === "1" ? {} : { zoom }), ...(part === "all" ? {} : { part }), open: opened.ref },
        },
        back: openedHref,
        closeHref: openedHref,
        owner: viewer.role === "owner",
        anyTime,
      }
    : null;
  const bookAnother =
    opened && mayBook && opened.customerEmail !== null
      ? `/admin/calendar/new?date=${date}&clientName=${encodeURIComponent(opened.customerName)}&clientEmail=${encodeURIComponent(opened.customerEmail)}&clientPhone=${encodeURIComponent(opened.customerPhone ?? "")}`
      : null;

  // How many appointments the day, the week or the month holds (the owners' note of 2026-11-22), in the studios shown.
  const shownDays = new Set(weekPartDays(date, part));
  const inSpan = entries.filter((entry) =>
    view === "month" ? entry.date.slice(0, 7) === date.slice(0, 7) : view === "day" ? entry.date === date : view === "week" ? shownDays.has(entry.date) : true,
  );
  const spanCount = `${count(inSpan.length, "appointment")} ${view === "day" ? "this day" : view === "week" ? (part === "all" ? "this week" : "these days") : view === "agenda" ? `in these ${AGENDA_DAYS} days` : "this month"}`;
  // The bundles of the studios shown, for the key under the grid.
  const bundles = studios.length < 2 ? [] : bundlesOf(studios);
  const title = view === "month" ? monthLabel(date) : view === "week" ? weekLabel(date, part) : view === "agenda" ? agendaLabel(date) : longDateLabel(date);

  return (
    <AdminFrame active="/admin/calendar" title="Calendar" query={query} viewer={viewer} settings={catalog.settings}>
      <div className="cal-toolbar">
        <div className="cal-nav">
          <Link href={href({ date: shiftDate(view, date, -1) })} className="btn btn-outline btn-small" aria-label={`Previous ${view}`}>
            ←
          </Link>
          <Link href={href({ date: today })} className="btn btn-outline btn-small">
            Today
          </Link>
          <Link href={href({ date: shiftDate(view, date, 1) })} className="btn btn-outline btn-small" aria-label={`Next ${view}`}>
            →
          </Link>
          <h2 className="cal-title">{title}</h2>
          <p className="cal-count">{spanCount}</p>
        </div>
        <form method="get" className="cal-jump">
          <input type="hidden" name="view" value={view} />
          {chosen && <input type="hidden" name="studio" value={chosen.slug} />}
          {zoom !== "1" && <input type="hidden" name="zoom" value={zoom} />}
          {part !== "all" && <input type="hidden" name="part" value={part} />}
          <label className="visually-hidden" htmlFor="cal-date">
            Go to date
          </label>
          <input id="cal-date" type="date" name="date" className="form-control" defaultValue={date} />
          <button type="submit" className="btn btn-dark btn-small">
            Go
          </button>
        </form>
      </div>

      <div className="cal-toolbar">
        <nav className="cal-tabs" aria-label="Calendar view">
          {CALENDAR_VIEWS.map((name) => (
            <Link key={name} href={href({ view: name })} aria-current={name === view ? "page" : undefined}>
              {VIEW_NAME[name]}
            </Link>
          ))}
        </nav>
        {view === "week" && (
          <nav className="cal-tabs" aria-label="Days of the week">
            {(Object.keys(WEEK_PART_NAME) as WeekPart[]).map((name) => (
              <Link key={name} href={href({ part: name })} aria-current={name === part ? "page" : undefined}>
                {WEEK_PART_NAME[name]}
              </Link>
            ))}
          </nav>
        )}
        {view !== "month" && view !== "agenda" && (
          <ZoomSelect
            sizes={ZOOM_SIZES}
            current={zoom}
            keep={{ view, date, ...(chosen ? { studio: chosen.slug } : {}), ...(part === "all" ? {} : { part }), ...(typeof query.open === "string" ? { open: query.open } : {}) }}
          />
        )}
        <nav className="cal-filter" aria-label="Studio">
          <Link href={href({ studio: null })} aria-current={chosen ? undefined : "true"} className="cal-studio">
            All studios
          </Link>
          {catalog.studios.map((studio) => (
            <Link
              key={studio.id}
              href={href({ studio: studio.slug })}
              aria-current={chosen?.id === studio.id ? "true" : undefined}
              className="cal-studio"
              style={{ "--studio": studio.color } as CSSProperties}
            >
              <span className="cal-swatch" aria-hidden="true" />
              {studio.name}
            </Link>
          ))}
        </nav>
        {mayBook && (
          <Link href={`/admin/calendar/new?date=${date}${chosen ? `&studio=${chosen.id}` : ""}`} className="btn btn-dark btn-small">
            New booking
          </Link>
        )}
      </div>

      {mayBook && (view === "day" || view === "week") && (
        <p className="cal-tap-hint">Tap a free time in the calendar to book it: the studio, day and time are filled in.</p>
      )}

      {data.days.length === 0 && (
        <div className="notice">None of these days is assigned to you. The owners assign the days you can see.</div>
      )}

      {view === "month" && <Month date={date} today={today} entries={entries} visible={visible} dayHref={(day) => href({ view: "day", date: day })} />}
      {view === "week" && (
        <Week
          days={weekPartDays(date, part)}
          part={part}
          today={today}
          entries={entries}
          blocks={blocks}
          studios={studios}
          visible={visible}
          ppm={ppmOf(zoom)}
          dayHref={(day) => href({ view: "day", date: day })}
          bookAt={bookAt}
          nowMinute={nowMinute}
        />
      )}
      {view === "day" && (
        <Day date={date} entries={entries} blocks={blocks} studios={studios} visible={visible.has(date)} ppm={ppmOf(zoom)} bookAt={bookAt} today={today} nowMinute={nowMinute} />
      )}
      {view === "agenda" && (
        <Agenda days={Array.from({ length: AGENDA_DAYS }, (_, i) => addDays(date, i))} today={today} entries={entries} visible={visible} dayHref={(day) => href({ view: "day", date: day })} />
      )}

      {view !== "month" && view !== "agenda" && (
        <p className="cal-legend">
          <span className="cal-legend-buffer" aria-hidden="true" /> The {BUFFER_SHOWN_MINUTES} minutes kept free before and after
          each appointment.
          <span className="cal-legend-block" aria-hidden="true" /> Time the studio blocked.
          <span className="cal-legend-closed" aria-hidden="true" /> Closed: before opening and after closing.
        </p>
      )}
      {opened && openedLook && (
        <AppointmentDialog
          appointment={opened}
          look={openedLook}
          closeHref={href({})}
          bookAnotherHref={bookAnother}
          rescheduleHref={`${openedHref}&move=${localDateOf(new Date(opened.startAt))}`}
          move={move}
          today={today}
          selfHref={openedHref}
        />
      )}
      {bundles.length > 0 && (
        <p className="cal-legend cal-key">
          {bundles.map((bundle) => (
            <span key={bundle.name} className="cal-studio" style={{ "--studio": bundle.color } as CSSProperties}>
              <span className="cal-swatch" aria-hidden="true" />
              {bundle.name}
            </span>
          ))}
          <span>A photography session is a deeper shade of its studio&rsquo;s or bundle&rsquo;s colour.</span>
        </p>
      )}
    </AdminFrame>
  );
}

/** Every bundle the studios shown can make, with its name and colour. */
function bundlesOf(studios: CatalogStudio[]): AppointmentLook[] {
  const found: AppointmentLook[] = [];
  for (let mask = 1; mask < 1 << studios.length; mask++) {
    const held = studios.filter((_, index) => mask & (1 << index));
    if (held.length < 2 || studioCombinationError(studios, held.map((studio) => studio.id)) !== null) continue;
    found.push(appointmentLook(held, false));
  }
  return found.sort((a, b) => a.name.split(" + ").length - b.name.split(" + ").length || a.name.localeCompare(b.name));
}

// ── Month ────────────────────────────────────────────────────────────────────

function Month({
  date,
  today,
  entries,
  visible,
  dayHref,
}: {
  date: IsoDate;
  today: IsoDate;
  entries: Entry[];
  visible: Set<IsoDate>;
  dayHref: (day: IsoDate) => string;
}) {
  const month = date.slice(0, 7);
  return (
    <div className="cal-month-wrap">
      <table className="cal-month">
        <thead>
          <tr>
            {WEEKDAYS.map((name) => (
              <th key={name} scope="col">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthWeeks(date).map((week) => (
            <tr key={week[0]}>
              {week.map((day) => {
                const ofDay = entries.filter((entry) => entry.date === day);
                const more = ofDay.length - MONTH_CELL_LIMIT;
                return (
                  <td
                    key={day}
                    className={[day.startsWith(month) ? "" : "outside", day === today ? "today" : "", visible.has(day) ? "" : "unseen"].join(" ").trim()}
                  >
                    <Link href={dayHref(day)} className="cal-daynum" aria-label={longDateLabel(day)}>
                      {Number(day.slice(8))}
                    </Link>
                    {ofDay.slice(0, MONTH_CELL_LIMIT).map((entry) => (
                      <AppointmentChip key={entry.ref} entry={entry} />
                    ))}
                    {more > 0 && (
                      <Link href={dayHref(day)} className="cal-more">
                        +{more} more
                      </Link>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * "10:00 am", "12:15 pm": the calendar's one way of writing a time, on every appointment, in the hours beside the grid
 * and in the list (the owner, 2026-11-29: "Calendar is not consistent"; the owners' Website Fixes of 2026-11-30, item
 * 10: "Display time using am and pm instead of abbreviated "a" and "p." For example, 10:00 am instead of 10:00a").
 */
const shortTime = (minute: number) => minutesToLabel(minute).replace(" AM", " am").replace(" PM", " pm");
/** "10:00 am - 12:30 pm". */
const shortSpan = (entry: Pick<Entry, "startMinute" | "endMinute">) => `${shortTime(entry.startMinute)} - ${shortTime(entry.endMinute)}`;

/**
 * An appointment's status as a small box in its corner: a tick for a confirmed booking, in place of the word (the owner,
 * 2026-11-29: "I don't need the whole word "confirmed" ... just put a checkbox on the right"), and a sign of its own,
 * in the label's colours, for every other label. Its name is what a screen reader hears, and shows on hover.
 */
const STATUS_SIGN: Record<LabelKey, string> = {
  confirmed: "✓",
  checked_in: "✓",
  completed: "✓",
  rescheduled: "↻",
  no_show: "✕",
  reschedule_pending: "…",
  cancelled: "✕",
};
function StatusMark({ label }: { label: LabelKey }) {
  return (
    <span className={`status-mark status-${label}`} role="img" aria-label={LABEL_TEXT[label]} title={LABEL_TEXT[label]}>
      {STATUS_SIGN[label]}
    </span>
  );
}

/** "Dayglow · 1.5 hours": the studio or bundle, and the length (the owner's admin brief of 2026-11-22, item 4). */
const whatAndHowLong = (entry: Entry) => `${entry.look.name} · ${hoursText(entry.endMinute - entry.startMinute)}`;

/** "Extra guest ×2, Pet": an appointment's add-ons, as its block lists them. */
const addonsText = (entry: Entry) => entry.addons.map((addon) => (addon.quantity > 1 ? `${addon.name} ×${addon.quantity}` : addon.name)).join(", ");

/** Paid, or what it still owes: for a viewer who may see it (`owedCents`). */
const moneyText = (entry: Entry) => (entry.owedCents === null ? "" : entry.owedCents > 0 ? `Owes ${formatCents(entry.owedCents)}` : "Paid");

const describe = (entry: Entry) =>
  [
    `${minutesToLabel(entry.startMinute)} - ${minutesToLabel(entry.endMinute)}`,
    entry.customerName,
    whatAndHowLong(entry),
    entry.photography ? SERVICE_WORDS[entry.photography].session : "",
    entry.addons.length > 0 ? `add-ons: ${addonsText(entry)}` : "",
    LABEL_TEXT[entry.label],
    moneyText(entry),
    entry.notes ? `client's note: ${entry.notes}` : "",
    ...entry.teamNotes.map((note) => `team note: ${note}`),
  ]
    .filter(Boolean)
    .join(", ");

/** A "$" beside the status: paid in full, or in red while it owes (Acuity's sign, the owner, 2026-11-30). */
function MoneyMark({ entry }: { entry: Entry }) {
  if (entry.owedCents === null) return null;
  const owes = entry.owedCents > 0;
  return (
    <span className={`money-mark${owes ? " money-owes" : ""}`} role="img" aria-label={moneyText(entry)} title={moneyText(entry)}>
      $
    </span>
  );
}

/** An appointment as one line: its time and the client's name, in its studio's colour, with a dot for its status. */
function AppointmentChip({ entry }: { entry: Entry }) {
  return (
    <Link
      href={entry.openHref}
      scroll={false}
      className="cal-chip"
      style={{ "--studio": entry.look.color } as CSSProperties}
      title={describe(entry)}
      aria-label={describe(entry)}
    >
      <StatusMark label={entry.label} />
      <span className="cal-chip-text">
        {shortTime(entry.startMinute)} {entry.customerName}
      </span>
    </Link>
  );
}

// ── The time grid shared by the week and the day ─────────────────────────────

/** The part of the day a grid shows: from the earliest opening to the latest closing, and whatever lies outside them. */
function gridHours(days: IsoDate[], studios: CatalogStudio[], entries: Entry[], blocks: CalendarBlock[]): { start: number; end: number } {
  let start = 24 * 60;
  let end = 0;
  for (const day of days) {
    for (const studio of studios) {
      const hours = studio.hours[isoWeekday(day)];
      if (!hours) continue;
      start = Math.min(start, hours.openMinute);
      end = Math.max(end, hours.closeMinute);
    }
  }
  for (const item of [...entries, ...blocks]) {
    start = Math.min(start, item.startMinute);
    end = Math.max(end, item.endMinute);
  }
  if (start >= end) return { start: 9 * 60, end: 19 * 60 };
  // Whole hours, with room above and below for the buffers of the first and the last appointment.
  return { start: Math.max(0, Math.floor((start - BUFFER_SHOWN_MINUTES) / 60) * 60), end: Math.min(24 * 60, Math.ceil((end + BUFFER_SHOWN_MINUTES) / 60) * 60) };
}

function HourAxis({ start, end }: { start: number; end: number }) {
  const hours: number[] = [];
  for (let minute = start; minute < end; minute += 60) hours.push(minute);
  return (
    <div className="cal-axis" style={place(0, end - start)} aria-hidden="true">
      {hours.map((minute) => (
        <span key={minute} style={place(minute - start, 60)}>
          {shortTime(minute)}
        </span>
      ))}
    </div>
  );
}

/**
 * An appointment on the grid, with its buffers drawn above and below it: across `span` lanes from `lane`, so that a
 * bundle is one appointment over its studios. What it says, as the owner wrote it: the client, the studio or bundle
 * and the length, and the time and status where there is room.
 */
function GridAppointment({ entry, gridStart, lane, span, lanes }: { entry: Entry; gridStart: number; lane: number; span: number; lanes: number }) {
  return (
    <Link
      href={entry.openHref}
      scroll={false}
      className={`cal-appt${entry.look.bundle ? " cal-appt-bundle" : ""}`}
      style={
        {
          ...place(entry.startMinute - gridStart, entry.endMinute - entry.startMinute, entry.look.color),
          "--lane": lane,
          "--span": span,
          "--lanes": lanes,
        } as CSSProperties
      }
      title={describe(entry)}
    >
      {/*
        Everything about the appointment, as Acuity's blocks have it (the owner, 2026-11-30: "acuity one have much more
        information by the block ... they have a scroll option ... if all the info doesn't fit"): the client and the
        time, the studio and length with the session and the add-ons, then the note. The status and the "$" sit in the
        top right corner. What does not fit is a scroll away inside the block; the whole of it is also its title and
        its pop-up. The buffers are drawn outside, above and below.
      */}
      <span className="cal-appt-in">
        <span className="cal-appt-marks">
          <MoneyMark entry={entry} />
          <StatusMark label={entry.label} />
        </span>
        <span className="cal-appt-line">
          <span className="cal-appt-name">{entry.customerName}</span> <span className="cal-appt-time">{shortSpan(entry)}</span>
        </span>
        <span className="cal-appt-line">
          <span className="cal-appt-what">{whatAndHowLong(entry)}</span>
          {entry.photography && (
            <>
              {" "}
              <span className="cal-tag">{SERVICE_WORDS[entry.photography].name}</span>
            </>
          )}
          {entry.addons.length > 0 && <span className="cal-appt-addons"> + {addonsText(entry)}</span>}
        </span>
        {entry.notes && <span className="cal-appt-line cal-appt-note">{entry.notes}</span>}
        {/* The team's notes, after the client's and marked apart (Website Fixes of 2026-11-30, item 8). */}
        {entry.teamNotes.map((note, index) => (
          <span key={index} className="cal-appt-line cal-appt-note cal-appt-team-note">
            Note: {note}
          </span>
        ))}
      </span>
    </Link>
  );
}

/** How a tap on a free time starts a booking: the address for that day, that studio (or none) and that start. */
type BookAt = ((day: IsoDate, studioId: string | null, minute: number) => string) | null;

/** Free times are offered by the half hour. */
const TAP_STEP = 30;

/**
 * The column's open half hours to come, each a place to tap that starts a booking there (the owner, 2026-12-01: a client
 * leaving the studio books their next visit with the attendant, who has only the iPad: "easy to add a new appointment
 * through the calendar with only touchpad"). Under the appointments and blocked times, which keep their own taps; the
 * booking form shows only the times really free, so a tap on a taken one is told so there.
 */
function FreeTimes({ day, studios, studioId, start, end, bookAt, nowMinute, today }: {
  day: IsoDate;
  studios: CatalogStudio[];
  studioId: string | null;
  start: number;
  end: number;
  bookAt: BookAt;
  nowMinute: number;
  today: IsoDate;
}) {
  if (!bookAt || day < today) return null;
  const open = studios.map((studio) => studio.hours[isoWeekday(day)]).filter((hours) => hours !== undefined);
  const name = studioId ? (studios.find((studio) => studio.id === studioId)?.name ?? "") : "";
  const slots: number[] = [];
  for (let minute = Math.ceil(start / TAP_STEP) * TAP_STEP; minute + TAP_STEP <= end; minute += TAP_STEP) {
    if (day === today && minute <= nowMinute) continue;
    if (open.some((hours) => minute >= hours.openMinute && minute < hours.closeMinute)) slots.push(minute);
  }
  return slots.map((minute) => (
    <Link
      key={minute}
      href={bookAt(day, studioId, minute)}
      className="cal-free"
      style={place(minute - start, TAP_STEP)}
      aria-label={`New booking${name ? ` in ${name}` : ""}, ${longDateLabel(day)}, ${minutesToLabel(minute)}`}
      tabIndex={-1}
      prefetch={false}
    >
      <span aria-hidden="true">+ {minutesToLabel(minute)}</span>
    </Link>
  ));
}

/**
 * The hours a column is closed: before the first of its studios opens, between them, and after the last closes, in
 * grey (the owner, 2026-11-30: "I like how the time before openning and after closing times is blocked with gray").
 * A day none of them opens is grey all day.
 */
function ClosedHours({ day, studios, start, end }: { day: IsoDate; studios: CatalogStudio[]; start: number; end: number }) {
  const open = studios.map((studio) => studio.hours[isoWeekday(day)]).filter((hours) => hours !== undefined);
  return closedSpans(open, start, end).map((span) => <div key={span.from} className="cal-closed" style={place(span.from - start, span.to - span.from)} aria-hidden="true" />);
}

/** An appointment's places among the lanes: one for each run of studios side by side that it holds. */
const runsOf = (entry: Entry, studios: CatalogStudio[]) => lanesOf(entry.held.map((studio) => studio.id), studios);

function GridBlock({ block, gridStart, lane, lanes, studio }: { block: CalendarBlock; gridStart: number; lane: number; lanes: number; studio?: string }) {
  const words = `${studio ? `${studio}: ` : ""}${block.note || "Blocked"}`;
  return (
    <div
      className="cal-blocked"
      style={{ ...place(block.startMinute - gridStart, block.endMinute - block.startMinute), "--lane": lane, "--lanes": lanes } as CSSProperties}
      title={`Blocked${studio ? ` (${studio})` : ""}${block.note ? `: ${block.note}` : ""}`}
    >
      {words}
    </div>
  );
}

// ── Week ─────────────────────────────────────────────────────────────────────

function Week({
  days,
  part,
  today,
  entries,
  blocks,
  studios,
  visible,
  ppm,
  dayHref,
  bookAt,
  nowMinute,
}: {
  days: IsoDate[];
  part: WeekPart;
  today: IsoDate;
  entries: Entry[];
  blocks: CalendarBlock[];
  studios: CatalogStudio[];
  visible: Set<IsoDate>;
  ppm: number;
  dayHref: (day: IsoDate) => string;
  bookAt: BookAt;
  nowMinute: number;
}) {
  const ofDay = (day: IsoDate) => entries.filter((entry) => entry.date === day);
  const { start, end } = gridHours(days, studios, entries, blocks);
  // Each day's appointments and blocked times, and the places they take side by side.
  const laid = days.map((day) => {
    const dayBlocks = blocks.filter((block) => block.date === day);
    const dayEntries = ofDay(day);
    const places = overlapColumns([...dayBlocks, ...dayEntries], BUFFER_SHOWN_MINUTES);
    return { day, dayBlocks, dayEntries, places, lanes: Math.max(1, ...places.map((where) => where.columns)) };
  });
  // Every appointment as wide as every other (the owners' Website Fixes of 2026-11-30, item 10: "Keep appointment
  // blocks consistent in width"): a day is as many lanes wide as it has appointments side by side at once, each lane at
  // least `--lane-min` and the week's lanes all one width; when the screen has less room, the grid scrolls sideways
  // under fixed hours rather than squeezing a block.
  const allLanes = laid.reduce((sum, { lanes }) => sum + lanes, 0);
  const dayColumns = laid.map(({ lanes }) => `minmax(calc(${lanes} * var(--lane-min)), ${lanes}fr)`).join(" ");
  return (
    <>
      {/* The grid, for screens wide enough for the days side by side: seven on a computer, four or three on an upright iPad. */}
      <div
        className={`cal-grid cal-week${part === "all" ? "" : " cal-week-part"}${small(ppm) ? " cal-small" : ""}`}
        // A box made to scroll sideways, under its fixed hours, when the days do not fit (item 10).
        data-scrolls-sideways=""
        style={{ "--days": days.length, "--day-columns": dayColumns, "--lanes-total": allLanes, "--buffer": BUFFER_SHOWN_MINUTES, "--ppm": `${ppm}px` } as CSSProperties}
      >
        <div className="cal-head">
          <span />
          {days.map((day) => (
            <Link key={day} href={dayHref(day)} className={day === today ? "today" : undefined}>
              {shortDayLabel(day)}
              {visible.has(day) && <span className="cal-head-count"> · {ofDay(day).length}</span>}
            </Link>
          ))}
        </div>
        <div className="cal-body">
          <HourAxis start={start} end={end} />
          {laid.map(({ day, dayBlocks, dayEntries, places, lanes }) => {
            // Each appointment and each blocked time as wide as the day, unless it overlaps another in time (the owner,
            // 2026-11-28: a booking of one studio was too narrow to read the client's name). The studio is in its colour
            // and its words.
            return (
              <div key={day} className={`cal-col${visible.has(day) ? "" : " unseen"}`} style={place(0, end - start)}>
                {visible.has(day) && <ClosedHours day={day} studios={studios} start={start} end={end} />}
                {visible.has(day) && (
                  <FreeTimes day={day} studios={studios} studioId={studios.length === 1 ? studios[0].id : null} start={start} end={end} bookAt={bookAt} nowMinute={nowMinute} today={today} />
                )}
                {dayBlocks.map((block, index) => (
                  <GridBlock
                    key={index}
                    block={block}
                    gridStart={start}
                    lane={places[index].column}
                    lanes={lanes}
                    // The week no longer gives each studio a lane: a blocked time says whose it is.
                    studio={studios.length > 1 ? studios.find((s) => s.id === block.studioId)?.name : undefined}
                  />
                ))}
                {dayEntries.map((entry, index) => {
                  const where = places[dayBlocks.length + index];
                  return (
                    <GridAppointment key={entry.ref} entry={entry} gridStart={start} lane={where.column} span={1} lanes={lanes} />
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {/* The same week as a list, day by day, for a phone. */}
      <AgendaList className="cal-agenda" days={days} today={today} entries={entries} visible={visible} dayHref={dayHref} />
    </>
  );
}

// ── Agenda ───────────────────────────────────────────────────────────────────

/**
 * The agenda (the owner, 2026-11-23: "From the phone ... both: agenda view and daily view"): two weeks from the day
 * chosen as a list, on every screen, the days with appointments only. Day keeps its grid.
 */
function Agenda({ days, today, entries, visible, dayHref }: { days: IsoDate[]; today: IsoDate; entries: Entry[]; visible: Set<IsoDate>; dayHref: (day: IsoDate) => string }) {
  const busy = days.filter((day) => visible.has(day) && entries.some((entry) => entry.date === day));
  if (busy.length === 0) return <div className="admin-card">No appointments in these {AGENDA_DAYS} days.</div>;
  return <AgendaList className="cal-agenda cal-agenda-view" days={busy} today={today} entries={entries} visible={visible} dayHref={dayHref} />;
}

/** Days as a list, each appointment a row that opens it over the calendar. */
function AgendaList({
  className,
  days,
  today,
  entries,
  visible,
  dayHref,
}: {
  className: string;
  days: IsoDate[];
  today: IsoDate;
  entries: Entry[];
  visible: Set<IsoDate>;
  dayHref: (day: IsoDate) => string;
}) {
  const ofDay = (day: IsoDate) => entries.filter((entry) => entry.date === day);
  return (
      <div className={className}>
        {days.map((day) => {
          const listed = ofDay(day);
          return (
            <section key={day} className={day === today ? "today" : undefined}>
              <h3>
                <Link href={dayHref(day)}>{longDateLabel(day)}</Link>
                {visible.has(day) && listed.length > 0 && <span className="cal-head-count"> · {count(listed.length, "appointment")}</span>}
              </h3>
              {!visible.has(day) ? (
                <p>Not one of your days.</p>
              ) : listed.length === 0 ? (
                <p>No appointments.</p>
              ) : (
                <ul>
                  {listed.map((entry) => (
                    <li key={entry.ref} style={{ "--studio": entry.look.color } as CSSProperties}>
                      <Link href={entry.openHref} scroll={false}>
                        <span className="cal-agenda-time">{shortSpan(entry)}</span>
                        <strong>{entry.customerName}</strong>
                        <span>
                          {whatAndHowLong(entry)}
                          {entry.addons.length > 0 && ` + ${addonsText(entry)}`}
                        </span>
                      </Link>
                      <MoneyMark entry={entry} />
                      <StatusMark label={entry.label} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
  );
}

// ── Day ──────────────────────────────────────────────────────────────────────

function Day({
  date,
  entries,
  blocks,
  studios,
  visible,
  ppm,
  bookAt,
  today,
  nowMinute,
}: {
  date: IsoDate;
  entries: Entry[];
  blocks: CalendarBlock[];
  studios: CatalogStudio[];
  visible: boolean;
  ppm: number;
  bookAt: BookAt;
  today: IsoDate;
  nowMinute: number;
}) {
  if (!visible) return null;
  const { start, end } = gridHours([date], studios, entries, blocks);
  return (
    <div
      className={`cal-grid cal-day${small(ppm) ? " cal-small" : ""}`}
      data-scrolls-sideways=""
      style={{ "--days": studios.length, "--lanes-total": studios.length, "--buffer": BUFFER_SHOWN_MINUTES, "--ppm": `${ppm}px` } as CSSProperties}
    >
      <div className="cal-head">
        <span />
        {studios.map((studio) => (
          <span key={studio.id} className="cal-studio" style={{ "--studio": studio.color } as CSSProperties}>
            <span className="cal-swatch" aria-hidden="true" />
            {studio.name}
          </span>
        ))}
      </div>
      <div className="cal-body">
        <HourAxis start={start} end={end} />
        {studios.map((studio) => (
          <div key={studio.id} className="cal-col" style={place(0, end - start)}>
            <ClosedHours day={date} studios={[studio]} start={start} end={end} />
            <FreeTimes day={date} studios={[studio]} studioId={studio.id} start={start} end={end} bookAt={bookAt} nowMinute={nowMinute} today={today} />
            {blocks
              .filter((block) => block.studioId === studio.id)
              .map((block, index) => (
                <GridBlock key={index} block={block} gridStart={start} lane={0} lanes={1} />
              ))}
          </div>
        ))}
        {/* The appointments over the studios' columns, so that a bundle is one appointment across its studios. */}
        <div className="cal-lanes" style={{ "--lanes": studios.length } as CSSProperties}>
          {entries.flatMap((entry) =>
            runsOf(entry, studios).map((run) => (
              <GridAppointment key={`${entry.ref}-${run.lane}`} entry={entry} gridStart={start} lane={run.lane} span={run.span} lanes={studios.length} />
            )),
          )}
        </div>
      </div>
    </div>
  );
}
