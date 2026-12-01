import { describe, expect, it } from "vitest";
import { calendarFile, foldLine, icsText } from "./ics";

describe("a booking as a calendar file", () => {
  const event = {
    uid: "VS-KUAE5U@thevisualsphotostudio.com",
    startAt: new Date("2026-12-03T15:00:00Z"),
    endAt: new Date("2026-12-03T17:00:00Z"),
    summary: "Studio Blanche, The Visuals Photo Studio",
    location: "7457 Aloma Ave, Suite 301, Winter Park, FL 32792",
    description: "Booking VS-KUAE5U.\nSee or change it: https://example.com/booking/VS-KUAE5U?t=abc",
    url: "https://example.com/booking/VS-KUAE5U?t=abc",
    stamp: new Date("2026-12-01T05:13:00Z"),
    alarmMinutes: 60,
  };

  it("writes the event in UTC, with its text escaped and a reminder", () => {
    const file = calendarFile(event);
    expect(file.endsWith("\r\n")).toBe(true);
    const lines = file.split("\r\n");
    expect(lines[0]).toBe("BEGIN:VCALENDAR");
    expect(lines).toContain("DTSTART:20261203T150000Z");
    expect(lines).toContain("DTEND:20261203T170000Z");
    expect(lines).toContain("DTSTAMP:20261201T051300Z");
    expect(lines).toContain("SUMMARY:Studio Blanche\\, The Visuals Photo Studio");
    expect(lines).toContain("LOCATION:7457 Aloma Ave\\, Suite 301\\, Winter Park\\, FL 32792");
    expect(lines).toContain("TRIGGER:-PT60M");
    // A line over 75 octets continues on the next, after a space; unfolded it is the description as written.
    const unfolded = file.replace(/\r\n /g, "");
    expect(unfolded).toContain("DESCRIPTION:Booking VS-KUAE5U.\\nSee or change it: https://example.com/booking/VS-KUAE5U?t=abc");
    expect(file.split("\r\n").every((line) => new TextEncoder().encode(line).length <= 75)).toBe(true);
  });

  it("has no reminder when none is asked for", () => {
    expect(calendarFile({ ...event, alarmMinutes: 0 })).not.toContain("VALARM");
  });

  it("escapes and folds as the standard says", () => {
    expect(icsText("a;b,c\\d\ne")).toBe("a\\;b\\,c\\\\d\\ne");
    const long = "DESCRIPTION:" + "é".repeat(60);
    const folded = foldLine(long);
    expect(folded.replace(/\r\n /g, "")).toBe(long);
    expect(folded.split("\r\n").every((line) => new TextEncoder().encode(line).length <= 75)).toBe(true);
  });
});
