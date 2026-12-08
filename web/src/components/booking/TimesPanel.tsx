import { Fragment, useState, type KeyboardEvent } from "react";
import { WaitlistJoin } from "@/components/WaitlistJoin";
import type { BookingMode } from "@/lib/booking-progress";
import { studiosFreeAt, type availabilityGrid } from "@/lib/domain/availability";
import type { Service, ServiceWords } from "@/lib/domain/services";
import { longDateLabel, minutesToLabel } from "@/lib/domain/time";
import { count } from "@/lib/words";
import type { DayAvailability } from "@/server/availability";

/**
 * The times offered are one stop of the keyboard, as a group of choices is: the keyboard-only booking of 2026-11-21
 * pressed Tab up to 40 times from a chosen time to "Next". Tab reaches one time (`timeStop`), the arrow keys move to
 * the next or the one before, as in a group of radio buttons, Home and End to the first and the last, and Enter or
 * Space chooses, as a click does.
 */
function moveAmongTimes(event: KeyboardEvent<HTMLDivElement>): void {
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
  const at = buttons.indexOf(event.target as HTMLButtonElement);
  if (at < 0) return;
  const moves: Record<string, number> = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: buttons.length - 1 };
  if (!Object.hasOwn(moves, event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  buttons[Math.min(Math.max(moves[event.key], 0), buttons.length - 1)].focus();
}

/** A studio's name without the word "Studio" in front of it: "Studio Dayglow" is "Dayglow" beside a time. */
function shortStudioName(name: string): string {
  return name.replace(/^studio\s+/i, "").trim() || name;
}

/**
 * The part of the day a start time falls in, for the headings between the start times when a day has many: Morning
 * before noon, Afternoon to 5 PM, Evening after, as a phone's clock and calendar apps group times.
 */
function partOfDay(minute: number): "Morning" | "Afternoon" | "Evening" {
  return minute < 12 * 60 ? "Morning" : minute < 17 * 60 ? "Afternoon" : "Evening";
}

/**
 * The start times of the day chosen, on the date step (the owner's brief of 2026-11-24, item 3): beside the calendar on
 * a computer, below it on a phone; choosing another day shows its times here at once. With them, what a day without
 * times says, and the waitlist of a day whose studios are open.
 */
export function TimesPanel({
  mode,
  photography,
  service,
  words,
  studios,
  studioIds,
  date,
  today,
  duration,
  start,
  setupNotes,
  loading,
  availability,
  times,
  grid,
  firstDate,
  noticeWords,
  maxAdvanceDays,
  waitlistHours,
  onChoose,
  onFreeNow,
}: {
  mode: BookingMode;
  photography: boolean;
  service: Service;
  words: ServiceWords;
  /** Every studio, in the owners' order: their names at each start time when booking by date. */
  studios: readonly { id: string; name: string }[];
  studioIds: string[];
  /** The day chosen, or "". */
  date: string;
  /** Today on the studio's clock: known in the browser only, "" on the server. */
  today: string;
  duration: number;
  /** The start chosen, in minutes of the day. */
  start: number | null;
  /** What is said of a seasonal decor setup in a chosen studio on the day (question 101), before a time is chosen. */
  setupNotes: string[];
  loading: boolean;
  availability: DayAvailability | null;
  /** The starts offered: of the chosen studios together, or in the time-first flow of any studio. */
  times: number[];
  /** Which studios are free at each start: read in the time-first flow. */
  grid: ReturnType<typeof availabilityGrid> | null;
  /** The first day that can be booked, and the notice that makes it so, in words. */
  firstDate: string;
  noticeWords: string;
  maxAdvanceDays: number;
  /** The hours every chosen studio is open on the day, when its waitlist can be joined. */
  waitlistHours: { open: number; close: number } | null;
  onChoose: (minute: number) => void;
  /** A waitlist's time came free while the client looked: the day's times are read again. */
  onFreeNow: () => void;
}) {
  /** The time the keyboard last reached, or the one chosen here: Safari gives a clicked button no focus of its own. */
  const [timeFocus, setTimeFocus] = useState<number | null>(null);
  // The times' one Tab stop: the time the keyboard last reached, else the chosen one, else the first.
  const timeStop = timeFocus !== null && times.includes(timeFocus) ? timeFocus : start !== null && times.includes(start) ? start : (times[0] ?? null);
  // Headings for the parts of the day only when the times are many and run over more than one part.
  const timesInParts = times.length > 8 && new Set(times.map(partOfDay)).size > 1;
  return (
    <section className="form-group when-times" aria-labelledby="when-times-title" aria-busy={loading || undefined}>
      <span className="form-label" id="when-times-title">
        {date ? `Start times, ${longDateLabel(date)}` : "Start times"}
      </span>
      {setupNotes.map((note) => (
        <p key={note} className="notice setup-notice">
          {note}
        </p>
      ))}
      {!date ? (
        <p className="month-cal-wait">Choose a day to see its start times.</p>
      ) : today && date < today ? (
        <div className="notice">That date has already passed.</div>
      ) : duration <= 0 ? (
        <p className="month-cal-wait">Choose {photography ? "a session" : "a duration"} to see the start times.</p>
      ) : (
        <>
          {loading && (
            <div style={{ textAlign: "center", padding: "1.5rem" }}>
              <div className="spinner" />
              <p style={{ marginTop: "1rem", fontSize: ".9rem" }}>Checking availability…</p>
            </div>
          )}
          {!loading && availability && (
            <>
              <div className="time-slots" role="group" aria-label="Start times" onKeyDown={moveAmongTimes}>
                {times.map((minute, at) => {
                  // Booking by date: which studios are free for the whole length from this time, by name (the owners'
                  // requests of 2026-12-08, question 186: "9:00 AM — Dayglow, Paris"), in the studios' order.
                  const free = mode === "time" && grid ? studiosFreeAt(grid, minute) : [];
                  const freeNames = studios.filter((studio) => free.includes(studio.id)).map((studio) => shortStudioName(studio.name));
                  // A heading where a new part of the day begins, on a day long enough to need them.
                  const part = partOfDay(minute);
                  const heading = timesInParts && (at === 0 || partOfDay(times[at - 1]) !== part);
                  return (
                    <Fragment key={minute}>
                    {heading && <span className="time-part">{part}</span>}
                    <button
                      type="button"
                      className={`time-slot-btn${start === minute ? " selected" : ""}`}
                      aria-pressed={start === minute}
                      tabIndex={minute === timeStop ? 0 : -1}
                      onFocus={() => setTimeFocus(minute)}
                      onClick={() => {
                        setTimeFocus(minute);
                        onChoose(minute);
                      }}
                    >
                      {minutesToLabel(minute)}
                      {mode === "time" && <small className="time-slot-studios">{freeNames.join(", ")}</small>}
                    </button>
                    </Fragment>
                  );
                })}
              </div>
              {times.length === 0 && (
                <div className="notice" style={{ textAlign: "center" }}>
                  {availability.problem === "past"
                    ? "That date has already passed."
                    : availability.problem === "too_far"
                      ? `Bookings open ${count(maxAdvanceDays, "day")} ahead.`
                      : firstDate && date < firstDate
                        ? `${photography ? `${words.Session}s` : "Bookings"} are made at least ${noticeWords} ahead. Please choose a later date.`
                        : mode === "studio" && studioIds.length > 1
                          ? "These studios are not free together on this date. Try another day, or fewer studios."
                          : "No times are available on this date. Please try another day."}
                </div>
              )}
            </>
          )}
          {/* Outside the times, which are read again while it stays: it keeps what it says when they reload. */}
          {waitlistHours && (
            <WaitlistJoin
              key={`${studioIds.join(",")}|${date}|${duration}`}
              studioIds={studioIds}
              photography={photography}
              service={service}
              durationMinutes={duration}
              date={date}
              openMinute={waitlistHours.open}
              closeMinute={waitlistHours.close}
              onFreeNow={onFreeNow}
            />
          )}
        </>
      )}
    </section>
  );
}
