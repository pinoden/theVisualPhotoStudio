import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db/client";
import { EMAIL_FIELD } from "@/lib/parse";
import { ADMIN_LEVELS, MANAGER_SWITCH_KEYS, MANAGER_SWITCHES, switchFor, type AdminLevel } from "@/lib/abilities";
import { listStaff } from "@/server/admin";
import { requireOwner } from "@/server/session";
import { loadSettings } from "@/server/settings";
import { addStaffAction, removeStaffAction, saveManagerAbilitiesAction, setStaffLevelAction } from "../actions";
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
  const [staff, settings] = await Promise.all([listStaff(db), loadSettings(db)]);

  return (
    <AdminFrame active="/admin/staff" title="Staff" query={await searchParams}>
      <div className="admin-card">
        <h3>How staff access works</h3>
        <p style={{ fontSize: ".875rem" }}>
          The admin has three levels. Everyone signs in with their email address.
        </p>
        <ul style={{ fontSize: ".875rem", margin: 0 }}>
          <li>
            <strong>Owners</strong> have all of it, Content Creation included. You are an owner because your address is
            in the site&rsquo;s configuration, which this page cannot change.
          </li>
          <li>
            <strong>Studio Attendants</strong> run the bookings: they see every day with its contact details, change
            status labels, move a booking and make one for a client. Their switches below decide the rest.
          </li>
          <li>
            <strong>Photographers</strong> run the bookings as an attendant does, and keep their own schedule: the
            photographer&rsquo;s working hours, days off and blocked time, under Photography. The sessions on sale,
            their prices and the photography photos stay with the owners. Their own switches below decide the rest.
          </li>
        </ul>
        <p style={{ fontSize: ".875rem", margin: ".75rem 0 0" }}>
          Prices, studios and add-ons, opening hours, codes, Content Creation, these switches and the settings stay
          with the owners.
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
            A change applies at once, to every {ADMIN_LEVELS[level]}. Nothing has to be redeployed.
          </div>
          <button type="submit" className="btn btn-dark btn-small">
            Save what {ADMIN_LEVELS[level]}s can do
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

      {staff.length === 0 && <div className="admin-card">No staff yet.</div>}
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
            <form action={removeStaffAction}>
              <input type="hidden" name="userId" value={person.id} />
              <button type="submit" className="btn btn-outline btn-small">
                Remove staff access
              </button>
            </form>
          </div>
        </div>
      ))}
    </AdminFrame>
  );
}
