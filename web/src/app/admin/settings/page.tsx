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
      <h4 className="settings-part">Cancelling</h4>
      <SettingsGrid fields={fields.filter((field) => field.part === "cancel")} settings={settings} />
      <label className="settings-switch">
        <input type="checkbox" name="cancelCodeEnabled" defaultChecked={settings.cancelCodeEnabled} /> Give a credit code for a late cancellation
      </label>
      <SwitchHelp
        on="a client who cancels after the refund window, but before the credit code hours above, gets what they paid as a credit code."
        off="a late cancellation gets nothing back."
      />
      <label className="settings-switch">
        <input type="checkbox" name="lateCancelKeepsCode" defaultChecked={settings.lateCancelKeepsCode} /> Give back a discount code, free hour or
        studio credit after any cancellation
      </label>
      <SwitchHelp
        on="whatever the client booked with comes back, however late they cancel."
        off="it comes back only when they cancel within the refund window. For studio credit, they are asked to contact you."
        note="When the studio cancels, it always comes back."
      />
      <h4 className="settings-part">Rescheduling</h4>
      <SettingsGrid fields={fields.filter((field) => field.part === "reschedule")} settings={settings} />
      <label className="settings-switch">
        <input type="checkbox" name="weekdayCodeOnWeekdays" defaultChecked={settings.weekdayCodeOnWeekdays} /> A weekday studio rental can only be moved
        to another weekday
      </label>
      <SwitchHelp
        on="the reschedule code from a weekday rental works Monday to Friday, not on holidays (Prices, “Holidays and special dates”)."
        off="every reschedule code works on any day."
        note="Weekend bookings and sessions can always move to any day."
      />
      <p className="switch-note settings-part-note">
        Each booking keeps the rules that were in force when it was made. You can always move, change, cancel or refund any booking yourself from the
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
        <h3>Messages from the contact form</h3>
        <label className="form-label" htmlFor="contactInbox">
          Send them to
        </label>
        <input id="contactInbox" name="contactInbox" type="email" className="form-control" maxLength={200} defaultValue={inbox} autoComplete="off" />
        <div style={{ fontSize: ".78rem", margin: ".25rem 0 1rem" }}>
          The inbox that gets what visitors write on the Contact page, such as hello@. A reply goes straight to the
          visitor. {inbox ? `Now: ${inbox}.` : notices ? `Empty, so they go where the site's notices go: ${notices}.` : "Empty, and no address for the site's notices is set: messages cannot be sent."}
        </div>
        <button type="submit" className="btn btn-dark btn-small">
          Save the address
        </button>
      </form>

      <form action={saveAccessInstructionsAction} className="admin-card" id="getting-in">
        <h3>Getting in</h3>
        <label className="form-label" htmlFor="accessInstructions">
          How customers get into the building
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
          For example the code for the building door and the floor. Customers with a confirmed booking get it in
          their confirmation email and see it on their booking page until their visit ends. It is never shown on a
          public page. Leave it empty to send nothing.
        </div>
        <button type="submit" className="btn btn-dark btn-small">
          Save getting-in text
        </button>
      </form>

      <form action={saveBookingWelcomeAction} className="admin-card" id="book-page-note">
        <h3>Note on the Book page</h3>
        <label className="form-label" htmlFor="bookingWelcome">
          The note at the top of the Book page
        </label>
        <textarea id="bookingWelcome" name="bookingWelcome" className="form-control" rows={6} maxLength={BOOKING_WELCOME_MAX} defaultValue={welcome} />
        <div style={{ fontSize: ".78rem", margin: ".25rem 0 1rem" }}>
          The first line is its heading; the rest are its paragraphs, with an empty line between two. Every visitor of
          the Book page sees it above the booking steps. Leave it empty to show no note.
        </div>
        <button type="submit" className="btn btn-dark btn-small">
          Save the note
        </button>
      </form>

      <form action={saveSettingsAction}>
        {SETTING_GROUPS.map((group) => (
          <div className="admin-card" key={group.title} id={anchorOf(group.title)}>
            <h3>{group.title}</h3>
            {group.title.startsWith("Loyalty") && (
              <>
                <label style={{ display: "block", marginBottom: ".4rem", fontSize: ".9rem" }}>
                  <input type="checkbox" name="loyaltyEnabled" defaultChecked={settings.loyaltyEnabled} /> Email a free
                  hour to customers when their visits have earned one
                </label>
                <SwitchHelp
                  on="a free hour is emailed when a client's visits earn one."
                  off="none is sent. Switched on again, every client's stamps start from nothing."
                  note={<>Free hours already sent stay valid.{settings.loyaltyStartedAt && <> Stamps are counted from {formatInstant(new Date(settings.loyaltyStartedAt))}.</>}</>}
                />
              </>
            )}
            {group.title === "Memberships" && (
              <>
                <label style={{ display: "block", marginBottom: ".4rem", fontSize: ".9rem" }}>
                  <input type="checkbox" name="memberWeekendDifference" defaultChecked={settings.memberWeekendDifference} /> At
                  weekends, members pay the difference to the weekend price
                </label>
                <SwitchHelp on="their hours cover the weekday price; they pay the rest of the weekend price." off="their hours cover weekend time in full." />
              </>
            )}
            {group.title === "Cancelling and rescheduling" ? (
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
        The discount for booking several studios together is on the Prices page.
      </p>
    </AdminFrame>
  );
}
