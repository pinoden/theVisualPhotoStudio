import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { getDb } from "@/db/client";
import { centsToInput, FEE_FIELD } from "@/lib/parse";
import { ownerNotifyEmail } from "@/server/runtime";
import { requireOwner } from "@/server/session";
import { ACCESS_INSTRUCTIONS_MAX, BOOKING_WELCOME_MAX, loadAccessInstructions, loadBookingWelcome, loadContactInbox, loadSettings, NUMBER_SETTING_RANGES } from "@/server/settings";
import { formatInstant } from "@/server/tz";
import { saveAccessInstructionsAction, saveBookingWelcomeAction, saveContactInboxAction, saveSettingsAction } from "../actions";
import { anchorOf } from "../admin-pages";
import { AdminFrame, AdminLoading } from "../frame";
import { SETTING_GROUPS, type SettingField } from "./fields";

export const metadata: Metadata = { title: "Settings", robots: { index: false } };

export default function SettingsPage(props: PageProps<"/admin/settings">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <SettingsForm searchParams={props.searchParams} />
    </Suspense>
  );
}

/**
 * What a switch does, "ON" and "OFF" each on a line of its own, in bold capitals (the owner, 2026-11-29: ""ON" and
 * "OFF" should be more visible - maybe bold/larger font. Also on different lines"). A booking keeps the rule it was made
 * under, whatever a switch says later.
 */
function SwitchHelp({ on, off, note }: { on: string; off: string; note?: ReactNode }) {
  return (
    <div className="switch-help">
      <p>
        <strong className="switch-state">On</strong> {on}
      </p>
      <p>
        <strong className="switch-state">Off</strong> {off}
      </p>
      {note && <p className="switch-note">{note}</p>}
    </div>
  );
}

type SettingsValues = Awaited<ReturnType<typeof loadSettings>>;

/** The numbers of a card, each with its label above and its explanation under it. */
function SettingsGrid({ fields, settings }: { fields: SettingField[]; settings: SettingsValues }) {
  return (
    <div className="settings-grid">
      {fields.map((field) => (
        <div className="form-group" key={field.key}>
          <label className="form-label" htmlFor={field.key}>
            {field.label}
          </label>
          {field.money ? (
            <input
              id={field.key}
              name={field.key}
              className="form-control"
              defaultValue={centsToInput(settings[field.key])}
              maxLength={12}
              {...FEE_FIELD}
              required
            />
          ) : (
            <input
              id={field.key}
              name={field.key}
              className="form-control"
              type="number"
              min={NUMBER_SETTING_RANGES[field.key][0]}
              max={NUMBER_SETTING_RANGES[field.key][1]}
              step={1}
              defaultValue={settings[field.key]}
              required
            />
          )}
          {field.help ? <div className="settings-help">{field.help}</div> : <div />}
        </div>
      ))}
    </div>
  );
}

/**
 * Cancelling, then rescheduling, each part's switches right under its own numbers, so that every explanation speaks of
 * what is beside it (the owners' Website Fixes of 2026-11-30, item 19: "the text says "as above," but the
 * corresponding settings are located below").
 */
function CancellingAndRescheduling({ fields, settings }: { fields: SettingField[]; settings: SettingsValues }) {
  return (
    <>
      <h4 className="settings-part">Cancellations</h4>
      <SettingsGrid fields={fields.filter((field) => field.part === "cancel")} settings={settings} />
      <label className="settings-switch">
        <input type="checkbox" name="cancelCodeEnabled" defaultChecked={settings.cancelCodeEnabled} /> Give credit for late cancellations
      </label>
      <SwitchHelp
        on="clients who cancel after the refund window, but before the late cancellation deadline above, get their payment back as credit."
        off="late cancellations get nothing back."
      />
      <label className="settings-switch">
        <input type="checkbox" name="lateCancelKeepsCode" defaultChecked={settings.lateCancelKeepsCode} /> Return discount codes, free hours and
        credit on any cancellation
      </label>
      <SwitchHelp
        on="the code, free hour or credit the client used is returned, no matter how late they cancel."
        off="it's returned only if they cancel within the refund window. For credit, they're asked to contact the studio."
        note="If the studio cancels, it's always returned."
      />
      <h4 className="settings-part">Rescheduling</h4>
      <SettingsGrid fields={fields.filter((field) => field.part === "reschedule")} settings={settings} />
      <label className="settings-switch">
        <input type="checkbox" name="weekdayCodeOnWeekdays" defaultChecked={settings.weekdayCodeOnWeekdays} /> Weekday rentals can only be
        rescheduled to a weekday
      </label>
      <SwitchHelp
        on="a reschedule code from a weekday rental works Monday to Friday only, not on holidays (the holidays and special dates set under Prices)."
        off="reschedule codes work on any day."
        note="Weekend bookings and photography or content sessions can always be rescheduled to any day."
      />
      <p className="switch-note settings-part-note">
        Each booking follows the rules in place when it was made. Staff can always reschedule, change, cancel or refund any booking from the
        calendar, whatever these settings say.
      </p>
    </>
  );
}

async function SettingsForm({ searchParams }: Pick<PageProps<"/admin/settings">, "searchParams">) {
  await connection();
  await requireOwner("/admin/settings");
  const db = await getDb();
  const [settings, access, inbox, welcome] = await Promise.all([loadSettings(db), loadAccessInstructions(db), loadContactInbox(db), loadBookingWelcome(db)]);
  const notices = ownerNotifyEmail();

  return (
    <AdminFrame active="/admin/settings" title="Settings" query={await searchParams}>
      <form action={saveContactInboxAction} className="admin-card" id="contact-inbox">
        <h3>Contact form messages</h3>
        <label className="form-label" htmlFor="contactInbox">
          Send to
        </label>
        <input id="contactInbox" name="contactInbox" type="email" className="form-control" maxLength={200} defaultValue={inbox} autoComplete="off" />
        <div style={{ fontSize: ".78rem", margin: ".25rem 0 1rem" }}>
          Where messages from the Contact page are sent, such as hello@. Replying answers the visitor directly.{" "}
          {inbox ? `Currently: ${inbox}.` : notices ? `Empty, so they go to the site's notification address: ${notices}.` : "Empty, and no notification address is set, so messages can't be sent."}
        </div>
        <button type="submit" className="btn btn-dark btn-small">
          Save email
        </button>
      </form>

      <form action={saveAccessInstructionsAction} className="admin-card" id="getting-in">
        <h3>Getting in</h3>
        <label className="form-label" htmlFor="accessInstructions">
          How clients get into the building
        </label>
        <textarea
          id="accessInstructions"
          name="accessInstructions"
          className="form-control"
          rows={4}
          maxLength={ACCESS_INSTRUCTIONS_MAX}
          defaultValue={access}
        />
        <div style={{ fontSize: ".78rem", margin: ".25rem 0 1rem" }}>
          For example, the door code and which floor. Clients see it in their confirmation email and on their booking
          page until their visit ends. It never appears on public pages. Leave empty to send nothing.
        </div>
        <button type="submit" className="btn btn-dark btn-small">
          Save instructions
        </button>
      </form>

      <form action={saveBookingWelcomeAction} className="admin-card" id="book-page-note">
        <h3>Book page message</h3>
        <label className="form-label" htmlFor="bookingWelcome">
          Message at the top of the Book page
        </label>
        <textarea id="bookingWelcome" name="bookingWelcome" className="form-control" rows={6} maxLength={BOOKING_WELCOME_MAX} defaultValue={welcome} />
        <div style={{ fontSize: ".78rem", margin: ".25rem 0 1rem" }}>
          The first line is the heading. Separate paragraphs with a blank line. Shown above the booking steps. Leave
          empty to show nothing.
        </div>
        <button type="submit" className="btn btn-dark btn-small">
          Save message
        </button>
      </form>

      <form action={saveSettingsAction}>
        {SETTING_GROUPS.map((group) => (
          <div className="admin-card" key={group.title} id={anchorOf(group.title)}>
            <h3>{group.title}</h3>
            {group.title === "Loyalty program" && (
              <>
                <label style={{ display: "block", marginBottom: ".4rem", fontSize: ".9rem" }}>
                  <input type="checkbox" name="loyaltyEnabled" defaultChecked={settings.loyaltyEnabled} /> Turn on
                  the loyalty program
                </label>
                <SwitchHelp
                  on="clients earn stamps and get a free hour by email when they reach the number of visits below."
                  off="no stamps or free hours. If turned back on, everyone's stamps start over at zero."
                  note={<>Free hours already sent stay valid.{settings.loyaltyStartedAt && <> Stamps count from {formatInstant(new Date(settings.loyaltyStartedAt))}.</>}</>}
                />
                <div className="form-group">
                  <label className="form-label" htmlFor="loyaltyOldProgramBefore">
                    Old program: clients with a stamp before
                  </label>
                  <input
                    id="loyaltyOldProgramBefore"
                    name="loyaltyOldProgramBefore"
                    type="date"
                    className="form-control"
                    defaultValue={settings.loyaltyOldProgramBefore}
                  />
                  <p style={{ fontSize: ".78rem", margin: ".3rem 0 0" }}>Leave empty until you have chosen the date.</p>
                </div>
              </>
            )}
            {group.title === "Memberships" && (
              <>
                <label style={{ display: "block", marginBottom: ".4rem", fontSize: ".9rem" }}>
                  <input type="checkbox" name="memberWeekendDifference" defaultChecked={settings.memberWeekendDifference} /> Members
                  pay the weekend difference
                </label>
                <SwitchHelp on="membership hours cover the weekday price, and members pay the difference on weekends." off="membership hours cover weekends in full." />
              </>
            )}
            {group.title === "Cancellations and rescheduling" ? (
              <CancellingAndRescheduling fields={group.fields} settings={settings} />
            ) : (
              <SettingsGrid fields={group.fields} settings={settings} />
            )}
          </div>
        ))}

        <button type="submit" className="btn btn-dark">
          Save settings
        </button>
      </form>
      <p style={{ fontSize: ".8rem", marginTop: "1rem" }}>
        The multi-studio discount is on the Prices page.
      </p>
    </AdminFrame>
  );
}
