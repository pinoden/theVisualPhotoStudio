import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type CSSProperties } from "react";
import { getDb } from "@/db/client";
import { monthTitle, shiftMonth, weeksOf } from "@/lib/domain/months";
import { longDateLabel, minutesToHHMM, minutesToLabel, type IsoDate } from "@/lib/domain/time";
import { requireStaff } from "@/server/session";
import { loadSettings } from "@/server/settings";
import { loadSchedule, NOTE_MAX, type ScheduleMember, type Shift, type Unavailable } from "@/server/staff-schedule";
import { localDateOf } from "@/server/tz";
import { AdminFrame, AdminLoading } from "../frame";
import { assignShiftsAction, markUnavailableAction, removeShiftAction, removeUnavailableAction, updateShiftAction } from "./actions";

export const metadata: Metadata = { title: "Staff Schedule", robots: { index: false } };

export default function StaffSchedulePage(props: PageProps<"/admin/schedule">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <StaffSchedule searchParams={props.searchParams} />
    </Suspense>
  );
}

/** One color for each person, in the order of the list: told apart on the calendar, with dark text on a light tint. */
const COLORS = ["#2f6f9f", "#b5523b", "#4f7d3a", "#8a5aa8", "#a8741a", "#2a8a83", "#a8437a", "#5d6470"];
const colorOf = (member: ScheduleMember | undefined) => COLORS[(member?.index ?? 0) % COLORS.length];

/** "10:00 am" */
const clock = (minutes: number) => (minutes >= 1440 ? "midnight" : minutesToLabel(minutes).toLowerCase());
/** "10:00 am - 4:00 pm" */
const hoursText = (start: number, end: number) => `${clock(start)} - ${clock(end)}`;
const offText = (row: Unavailable) => (row.startMinute === null || row.endMinute === null ? "All day" : hoursText(row.startMinute, row.endMinute));
const nameOf = (member: ScheduleMember | undefined) => (member ? member.name || member.email : "Someone");
/** "Amy": the first name, for the calendar's narrow days. */
const shortName = (member: ScheduleMember | undefined) => nameOf(member).split(/[\s@]/)[0];

/**
 * Staff Schedule (question 163, the owners' request of 2026-12-03): a month calendar on which each staff member ticks
 * the days they can't work, and the owners (and whom they allow) see everyone and assign shifts. Apart from the
 * bookings: nothing here blocks an appointment.
 */
async function StaffSchedule({ searchParams }: Pick<PageProps<"/admin/schedule">, "searchParams">) {
  await connection();
  const viewer = await requireStaff("/admin/schedule");
  const query = await searchParams;
  const db = await getDb();
  const settings = await loadSettings(db);
  const today = localDateOf(new Date());
  const month = typeof query.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(query.month) ? query.month : today.slice(0, 7);
  const schedule = (await loadSchedule(db, viewer, { from: `${month}-01`, today }))!;
  const { manages, onSchedule, members } = schedule;

  const whoParam = typeof query.who === "string" ? query.who : "";
  const who = manages && members.some((member) => member.id === whoParam) ? whoParam : "";
  const shown = (row: { userId: string }) => who === "" || row.userId === who;
  const memberOf = new Map(members.map((member) => [member.id, member]));
  const link = (next: { month?: string; who?: string }) => {
    const params = new URLSearchParams();
    params.set("month", next.month ?? month);
    const person = next.who ?? who;
    if (person) params.set("who", person);
    return `/admin/schedule?${params.toString()}`;
  };

  const shiftsByDay = new Map<IsoDate, Shift[]>();
  for (const shift of schedule.shifts) if (shown(shift)) shiftsByDay.set(shift.day, [...(shiftsByDay.get(shift.day) ?? []), shift]);
  const offByDay = new Map<IsoDate, Unavailable[]>();
  for (const row of schedule.unavailable) if (shown(row)) offByDay.set(row.day, [...(offByDay.get(row.day) ?? []), row]);

  const upcomingShifts = schedule.shifts.filter((shift) => shift.day >= today && (manages ? shown(shift) : shift.userId === viewer.id));
  const upcomingOff = schedule.unavailable.filter((row) => row.day >= today && (manages ? shown(row) : row.userId === viewer.id));
  const canMark = onSchedule || (manages && members.length > 0);
  const hidden = (
    <>
      <input type="hidden" name="month" value={month} />
      {who && <input type="hidden" name="who" value={who} />}
    </>
  );

  return (
    <AdminFrame active="/admin/schedule" title="Staff Schedule" query={query} viewer={viewer} settings={settings}>
      <p className="sched-intro">
        {manages
          ? "Everyone's shifts and the times they can't work, on one calendar. Tick days on the calendar, then mark them unavailable or assign a shift below."
          : "Tick the days you can't work on the calendar, then mark them below. Your shifts appear here once they're assigned."}{" "}
        This schedule is separate from bookings: it never blocks a client&apos;s appointment.
      </p>

      {members.length === 0 ? (
        <div className="admin-card">
          <p style={{ marginBottom: 0 }}>
            Nobody is on the schedule yet. Add Studio Attendants and Photographers under <Link href="/admin/staff">Staff</Link>.
          </p>
        </div>
      ) : (
        <form className="admin-card" id="schedule-form" aria-label="Staff schedule">
          {hidden}
          <div className="cal-nav avail-month-nav">
            <Link href={link({ month: shiftMonth(month, -1) })} className="btn btn-outline btn-small" aria-label="Previous month">
              ←
            </Link>
            <Link href={link({ month: today.slice(0, 7) })} className="btn btn-outline btn-small">
              This month
            </Link>
            <Link href={link({ month: shiftMonth(month, 1) })} className="btn btn-outline btn-small" aria-label="Next month">
              →
            </Link>
            <h3 className="cal-title">{monthTitle(month)}</h3>
          </div>

          {manages && (
            <nav className="sched-people" aria-label="Show one person">
              <Link href={link({ who: "" })} aria-current={who === "" ? "page" : undefined} className="sched-person">
                Everyone
              </Link>
              {members.map((member) => (
                <Link
                  key={member.id}
                  href={link({ who: member.id })}
                  aria-current={who === member.id ? "page" : undefined}
                  className="sched-person"
                  style={{ "--person": colorOf(member) } as CSSProperties}
                >
                  <span className="sched-swatch" aria-hidden="true" /> {nameOf(member)}
                </Link>
              ))}
            </nav>
          )}
          <p className="sched-legend">
            <span className="sched-chip sched-shift" style={{ "--person": colorOf(members[0]) } as CSSProperties}>
              Shift
            </span>{" "}
            <span className="sched-chip sched-off" style={{ "--person": colorOf(members[0]) } as CSSProperties}>
              Unavailable
            </span>
          </p>

          <div className="cal-month-wrap">
            <table className="sched-month">
              <thead>
                <tr>
                  {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((name) => (
                    <th key={name} scope="col">
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {weeksOf(month).map((week, index) => (
                  <tr key={index}>
                    {week.map((day, column) => (
                      <td key={day ?? `empty-${column}`} className={[day === null ? "outside" : "", day === today ? "today" : "", day !== null && day < today ? "past" : ""].join(" ").trim() || undefined}>
                        {day && (
                          <>
                            {day >= today ? (
                              <label className="sched-day">
                                <input type="checkbox" name="day" value={day} aria-label={longDateLabel(day)} /> <span className="sched-daynum">{Number(day.slice(8))}</span>
                              </label>
                            ) : (
                              <span className="sched-day">
                                <span className="sched-daynum">{Number(day.slice(8))}</span>
                              </span>
                            )}
                            {(shiftsByDay.get(day) ?? []).map((shift) => {
                              const member = memberOf.get(shift.userId);
                              const said = `${nameOf(member)}: shift ${hoursText(shift.startMinute, shift.endMinute)}${shift.note ? `. ${shift.note}` : ""}`;
                              return (
                                <span key={shift.id} className="sched-chip sched-shift" style={{ "--person": colorOf(member) } as CSSProperties} title={said}>
                                  <span className="visually-hidden">{said}</span>
                                  <span aria-hidden="true">
                                    {manages ? `${shortName(member)} ` : ""}
                                    {clock(shift.startMinute)}
                                  </span>
                                </span>
                              );
                            })}
                            {(offByDay.get(day) ?? []).map((row) => {
                              const member = memberOf.get(row.userId);
                              const said = `${nameOf(member)}: unavailable ${offText(row).toLowerCase()}${row.note ? `. ${row.note}` : ""}`;
                              return (
                                <span key={row.id} className="sched-chip sched-off" style={{ "--person": colorOf(member) } as CSSProperties} title={said}>
                                  <span className="visually-hidden">{said}</span>
                                  <span aria-hidden="true">
                                    {manages ? `${shortName(member)} ` : ""}
                                    {row.startMinute === null ? "off" : `off ${clock(row.startMinute)}`}
                                  </span>
                                </span>
                              );
                            })}
                          </>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="avail-hint" style={{ marginTop: ".5rem" }}>
            Tick one day or several, then use one of the forms below. Days that have passed can&apos;t be ticked.
          </p>

          <div className="sched-forms">
            {canMark && (
              <fieldset className="admin-fieldset sched-fieldset">
                <legend className="form-label">{manages ? "Mark unavailable" : "I can't work"}</legend>
                {manages && (
                  <div className="form-group">
                    <label className="form-label" htmlFor="off-for">
                      Who
                    </label>
                    <select id="off-for" name="offFor" className="form-control" defaultValue={onSchedule ? viewer.id : (who || members[0].id)}>
                      {members.map((member) => (
                        <option key={member.id} value={member.id}>
                          {nameOf(member)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <label className="avail-check">
                  <input type="checkbox" name="offAllDay" value="1" defaultChecked /> All day
                </label>
                <div className="admin-form-row">
                  <div className="form-group">
                    <label className="form-label" htmlFor="off-start">
                      From
                    </label>
                    <input id="off-start" name="offStart" type="time" step={900} className="form-control" defaultValue="09:00" />
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="off-end">
                      Until
                    </label>
                    <input id="off-end" name="offEnd" type="time" step={900} className="form-control" defaultValue="13:00" />
                  </div>
                </div>
                <p className="avail-hint">For part of a day, untick All day and enter the hours.</p>
                <div className="form-group">
                  <label className="form-label" htmlFor="off-note">
                    Note (optional)
                  </label>
                  <input id="off-note" name="offNote" className="form-control" maxLength={NOTE_MAX} />
                </div>
                <button type="submit" formAction={markUnavailableAction} className="btn btn-dark btn-small">
                  Mark unavailable
                </button>
              </fieldset>
            )}

            {manages && (
              <fieldset className="admin-fieldset sched-fieldset">
                <legend className="form-label">Assign a shift</legend>
                <div className="form-group">
                  <label className="form-label" htmlFor="shift-for">
                    Who
                  </label>
                  <select id="shift-for" name="shiftFor" className="form-control" defaultValue={who || members[0].id}>
                    {members.map((member) => (
                      <option key={member.id} value={member.id}>
                        {nameOf(member)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="admin-form-row">
                  <div className="form-group">
                    <label className="form-label" htmlFor="shift-start">
                      Start
                    </label>
                    <input id="shift-start" name="shiftStart" type="time" step={900} className="form-control" defaultValue="09:00" />
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="shift-end">
                      End
                    </label>
                    <input id="shift-end" name="shiftEnd" type="time" step={900} className="form-control" defaultValue="17:00" />
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="shift-note">
                    Note (optional)
                  </label>
                  <input id="shift-note" name="shiftNote" className="form-control" maxLength={NOTE_MAX} />
                </div>
                <button type="submit" formAction={assignShiftsAction} className="btn btn-dark btn-small">
                  Assign shift
                </button>
              </fieldset>
            )}
          </div>
        </form>
      )}

      {(onSchedule || manages) && members.length > 0 && (
        <div className="admin-card" id="shifts">
          <h3>{manages ? "Upcoming shifts" : "Your upcoming shifts"}</h3>
          {upcomingShifts.length === 0 ? (
            <p style={{ marginBottom: 0 }}>{manages ? "No shifts are assigned yet." : "No shifts are assigned to you yet."}</p>
          ) : (
            <ul className="sched-list">
              {upcomingShifts.map((shift) => {
                const member = memberOf.get(shift.userId);
                return (
                  <li key={shift.id} style={{ "--person": colorOf(member) } as CSSProperties}>
                    <div className="sched-list-line">
                      <span>
                        <strong>{longDateLabel(shift.day)}</strong>, {hoursText(shift.startMinute, shift.endMinute)}
                        {manages && <> · {nameOf(member)}</>}
                        {shift.note && <span className="sched-note"> · {shift.note}</span>}
                      </span>
                      {manages && (
                        <form action={removeShiftAction}>
                          {hidden}
                          <input type="hidden" name="id" value={shift.id} />
                          <button type="submit" className="btn btn-outline btn-small" aria-label={`Remove the shift of ${nameOf(member)} on ${longDateLabel(shift.day)}`}>
                            Remove
                          </button>
                        </form>
                      )}
                    </div>
                    {manages && (
                      <details className="sched-edit">
                        <summary>Edit</summary>
                        <form action={updateShiftAction} className="admin-form-row" aria-label={`Edit the shift of ${nameOf(member)} on ${longDateLabel(shift.day)}`}>
                          {hidden}
                          <input type="hidden" name="id" value={shift.id} />
                          <div className="form-group">
                            <label className="form-label" htmlFor={`who-${shift.id}`}>
                              Who
                            </label>
                            <select id={`who-${shift.id}`} name="shiftFor" className="form-control" defaultValue={shift.userId}>
                              {members.map((option) => (
                                <option key={option.id} value={option.id}>
                                  {nameOf(option)}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="form-group">
                            <label className="form-label" htmlFor={`day-${shift.id}`}>
                              Day
                            </label>
                            <input id={`day-${shift.id}`} name="day" type="date" min={today} className="form-control" defaultValue={shift.day} required />
                          </div>
                          <div className="form-group">
                            <label className="form-label" htmlFor={`start-${shift.id}`}>
                              Start
                            </label>
                            <input id={`start-${shift.id}`} name="shiftStart" type="time" step={900} className="form-control" defaultValue={minutesToHHMM(shift.startMinute)} />
                          </div>
                          <div className="form-group">
                            <label className="form-label" htmlFor={`end-${shift.id}`}>
                              End
                            </label>
                            <input id={`end-${shift.id}`} name="shiftEnd" type="time" step={900} className="form-control" defaultValue={minutesToHHMM(shift.endMinute)} />
                          </div>
                          <div className="form-group" style={{ flex: "2 1 12rem" }}>
                            <label className="form-label" htmlFor={`note-${shift.id}`}>
                              Note
                            </label>
                            <input id={`note-${shift.id}`} name="shiftNote" className="form-control" maxLength={NOTE_MAX} defaultValue={shift.note} />
                          </div>
                          <button type="submit" className="btn btn-dark btn-small">
                            Save
                          </button>
                        </form>
                      </details>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {(onSchedule || manages) && members.length > 0 && (
        <div className="admin-card" id="unavailable">
          <h3>{manages ? "Unavailable" : "When you can't work"}</h3>
          {upcomingOff.length === 0 ? (
            <p style={{ marginBottom: 0 }}>Nothing is marked.</p>
          ) : (
            <ul className="sched-list">
              {upcomingOff.map((row) => {
                const member = memberOf.get(row.userId);
                return (
                  <li key={row.id} style={{ "--person": colorOf(member) } as CSSProperties} className="sched-list-off">
                    <div className="sched-list-line">
                      <span>
                        <strong>{longDateLabel(row.day)}</strong>, {offText(row).toLowerCase()}
                        {manages && <> · {nameOf(member)}</>}
                        {row.note && <span className="sched-note"> · {row.note}</span>}
                      </span>
                      <form action={removeUnavailableAction}>
                        {hidden}
                        <input type="hidden" name="id" value={row.id} />
                        <button type="submit" className="btn btn-outline btn-small" aria-label={`Remove: ${nameOf(member)} unavailable on ${longDateLabel(row.day)}`}>
                          Remove
                        </button>
                      </form>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </AdminFrame>
  );
}
