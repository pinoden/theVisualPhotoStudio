/**
 * A booking as a calendar file (iCalendar, RFC 5545), for "Add to Calendar" on the booking's page: an iPhone or a Mac
 * opens it in Calendar with an "Add" button, and Google Calendar and Outlook import it. Times are written in UTC, so
 * the event lands at the right hour in any time zone.
 */
export interface CalendarEvent {
  /** Unique and stable for the booking, so that a second download replaces the event rather than adding another. */
  uid: string;
  startAt: Date;
  endAt: Date;
  summary: string;
  location: string;
  description: string;
  url: string;
  /** When the file was made. */
  stamp: Date;
  /** Minutes before the start for the calendar's own reminder; none when 0. */
  alarmMinutes: number;
}

/** 2026-12-03T15:00:00.000Z as 20261203T150000Z. */
const utc = (at: Date) => at.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** A text value: backslash, semicolon, comma and line breaks escaped (RFC 5545, 3.3.11). */
export const icsText = (value: string) =>
  value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");

/** A line longer than 75 octets folded onto continuation lines that start with a space (RFC 5545, 3.1). */
export function foldLine(line: string): string {
  const bytes = new TextEncoder();
  const parts: string[] = [];
  let current = "";
  for (const char of line) {
    const limit = parts.length === 0 ? 75 : 74;
    if (bytes.encode(current + char).length > limit) {
      parts.push(current);
      current = char;
    } else current += char;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

export function calendarFile(event: CalendarEvent): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//The Visuals Photo Studio//Bookings//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${icsText(event.uid)}`,
    `DTSTAMP:${utc(event.stamp)}`,
    `DTSTART:${utc(event.startAt)}`,
    `DTEND:${utc(event.endAt)}`,
    `SUMMARY:${icsText(event.summary)}`,
    `LOCATION:${icsText(event.location)}`,
    `DESCRIPTION:${icsText(event.description)}`,
    `URL:${event.url}`,
    ...(event.alarmMinutes > 0
      ? ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(event.summary)}`, `TRIGGER:-PT${event.alarmMinutes}M`, "END:VALARM"]
      : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
