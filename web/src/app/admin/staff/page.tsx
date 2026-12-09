import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db/client";
import { EMAIL_FIELD } from "@/lib/parse";
import { ADMIN_LEVELS, MANAGER_SWITCH_KEYS, MANAGER_SWITCHES, switchFor, type AdminLevel } from "@/lib/abilities";
import { listOwners, listStaff } from "@/server/admin";
import { ownerEmails, requireOwner } from "@/server/session";
import { loadSettings } from "@/server/settings";
import { addStaffAction, removeStaffAction, resetTwoFactorAction, saveManagerAbilitiesAction, setManagesScheduleAction, setStaffLevelAction } from "../actions";
import { AdminFrame, AdminLoading } from "../frame";

export const metadata: Metadata = { title: "Staff", robots: { index: false } };

export default function StaffAdminPage(props: PageProps<"/admin/staff">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <Staff searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Staff({ searchParams }: Pick<PageProps<"/admin/staff">, "searchParams">) {
  await connection();
  await requireOwner("/admin/staff");
  const db = await getDb();
  const [staff, settings, owners] = await Promise.all([listStaff(db), loadSettings(db), listOwners(db, ownerEmails())]);
  /** Their two-factor sign-in (question 173): whether it is set up, and the owner's reset for a lost or new phone. */
  const twoFactor = (person: { id: string; name: string; email: string; twoFactorOn: boolean }) => (
    <form action={resetTwoFactorAction} className="admin-form-row two-factor-status" style={{ marginBottom: 0, alignItems: "center" }}>
      <input type="hidden" name="userId" value={person.id} />
      <span style={{ fontSize: ".9rem" }}>
        Two-factor sign-in: {person.twoFactorOn ? "set up" : "not set up yet: they set their app up at their next sign-in"}
      </span>
      {person.twoFactorOn && (
        <button type="submit" className="btn btn-outline btn-small" aria-label={`Reset two-factor sign-in of ${person.name || person.email}`}>
          Reset (lost or new phone)
        </button>
      )}
    </form>
  );

  return (
    <AdminFrame active="/admin/staff" title="Staff" query={await searchParams}>
      <div className="admin-card">
        <h3>How staff access works</h3>
        <p style={{ fontSize: ".875rem" }}>
          There are three access levels. Everyone signs in with their email address.
        </p>
        <ul style={{ fontSize: ".875rem", margin: 0 }}>
          <li>
            <strong>Owners</strong> have full access, including Content Creation. Owner addresses are set in the
            site&rsquo;s configuration and can&rsquo;t be changed here.
          </li>
          <li>
            <strong>Studio Attendants</strong> manage bookings: they can see the full calendar with client contact
            details, update statuses, reschedule bookings and book for clients. The settings below control the rest.
          </li>
          <li>
            <strong>Photographers</strong> can do everything an attendant can, plus manage their own schedule under
            Photography: working hours, days off and blocked time. Session types, prices and photos stay with the
            owners. Their own settings below control the rest.
          </li>
        </ul>
        <p style={{ fontSize: ".875rem", margin: ".75rem 0 0" }}>
          Only owners can change prices, studios, add-ons, opening hours, codes, Content Creation, staff access and
          settings.
        </p>
      </div>

      {(["manager", "photographer"] as AdminLevel[]).map((level) => (
        <form action={saveManagerAbilitiesAction} className="admin-card" key={level} aria-label={`What ${ADMIN_LEVELS[level]}s can do`}>
          <input type="hidden" name="level" value={level} />
          <h3>What {ADMIN_LEVELS[level]}s can do</h3>
          {MANAGER_SWITCH_KEYS.map((key) => {
            const setting = switchFor(level, key);
            return (
              <label key={setting} style={{ display: "block", marginBottom: ".5rem", fontSize: ".9rem" }}>
                <input type="checkbox" name={setting} defaultChecked={settings[setting]} /> {MANAGER_SWITCHES[key]}
              </label>
            );
          })}
          <div style={{ fontSize: ".78rem", margin: ".5rem 0 1rem" }}>
            Changes apply right away to every {ADMIN_LEVELS[level]}.
          </div>
          <button type="submit" className="btn btn-dark btn-small">
            Save
          </button>
        </form>
      ))}

      <div className="admin-card" id="add-staff">
        <h3>Add a staff member</h3>
        <form action={addStaffAction} className="admin-form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="staff-email">
              Email
            </label>
            <input id="staff-email" name="email" className="form-control" {...EMAIL_FIELD} required />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="staff-name">
              Name
            </label>
            <input id="staff-name" name="name" className="form-control" maxLength={120} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="staff-level">
              Level
            </label>
            <select id="staff-level" name="level" className="form-control" defaultValue="manager" required>
              {Object.entries(ADMIN_LEVELS).map(([key, title]) => (
                <option key={key} value={key}>
                  {title}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="btn btn-dark btn-small">
            Add
          </button>
        </form>
      </div>

      <div className="admin-card" id="owners-two-factor">
        <h3>Two-factor sign-in</h3>
        <p style={{ fontSize: ".875rem" }}>
          Everyone who works in the admin signs in with the emailed code, then a code from an authenticator app on their phone, set up once
          with a QR code at their first sign-in, with ten recovery codes for a lost phone. A device can be remembered for 30 days. Lost
          phone and no recovery codes left? Reset their two-factor sign-in here: they are signed out and set the app up again. Clients&rsquo;
          accounts are not affected.
        </p>
        {owners.map((owner) => (
          <div key={owner.id} style={{ marginTop: ".75rem" }}>
            <strong>{owner.name || owner.email}</strong> <span className="status-badge status-confirmed">Owner</span>
            {twoFactor(owner)}
          </div>
        ))}
      </div>

      {staff.length === 0 && <div className="admin-card">No staff members yet.</div>}
      {staff.map((person) => (
        <div className="admin-card" key={person.id}>
          <h3>
            {person.name || person.email}{" "}
            {person.name && <span style={{ fontFamily: "var(--font-sans)", fontSize: ".8rem" }}>{person.email}</span>}{" "}
            <span className="status-badge status-confirmed">{ADMIN_LEVELS[person.level]}</span>
          </h3>
          <div style={{ display: "flex", gap: "1.5rem", flexWrap: "wrap", alignItems: "flex-end" }}>
            <form action={setStaffLevelAction} className="admin-form-row" style={{ marginBottom: 0 }}>
              <input type="hidden" name="userId" value={person.id} />
              <div className="form-group">
                <label className="form-label" htmlFor={`level-${person.id}`}>
                  Level
                </label>
                <select id={`level-${person.id}`} name="level" className="form-control" defaultValue={person.level}>
                  {Object.entries(ADMIN_LEVELS).map(([key, title]) => (
                    <option key={key} value={key}>
                      {title}
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className="btn btn-outline btn-small">
                Change level
              </button>
            </form>
            {/* One person at a time, not a whole level (the owners' answers of 2026-12-08, 19; question 179). */}
            <form action={setManagesScheduleAction} className="admin-form-row" style={{ marginBottom: 0, alignItems: "center" }}>
              <input type="hidden" name="userId" value={person.id} />
              <label style={{ fontSize: ".9rem" }}>
                <input type="checkbox" name="managesSchedule" defaultChecked={person.managesSchedule} /> Manages the Staff Schedule:
                sees everyone&rsquo;s availability, and assigns, changes and removes shifts
              </label>
              <button type="submit" className="btn btn-outline btn-small" aria-label={`Save who manages the Staff Schedule: ${person.name || person.email}`}>
                Save
              </button>
            </form>
            {twoFactor(person)}
            <form action={removeStaffAction}>
              <input type="hidden" name="userId" value={person.id} />
              <button type="submit" className="btn btn-outline btn-small">
                Remove access
              </button>
            </form>
          </div>
        </div>
      ))}
    </AdminFrame>
  );
}
