import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db/client";
import { SWITCHABLE_EMAILS, TEMPLATE_GROUPS } from "@/lib/email-templates";
import { loadEmailsOff } from "@/server/settings";
import { setEmailSwitchAction } from "./actions";
import { listEmailTemplates } from "@/server/email-templates";
import { requireOwner } from "@/server/session";
import { anchorOf } from "../admin-pages";
import { AdminFrame, AdminLoading } from "../frame";
import { WordingNote } from "./wording-note";

export const metadata: Metadata = { title: "Emails", robots: { index: false } };

export default function EmailsPage(props: PageProps<"/admin/emails">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <EmailList searchParams={props.searchParams} />
    </Suspense>
  );
}

async function EmailList({ searchParams }: Pick<PageProps<"/admin/emails">, "searchParams">) {
  await connection();
  await requireOwner("/admin/emails");
  const templates = await listEmailTemplates(await getDb());
  const off = new Set(await loadEmailsOff(await getDb()));

  return (
    <AdminFrame active="/admin/emails" title="Emails" query={await searchParams}>
      {/* The owners' words (Website Fixes of 2026-11-30, item 16). */}
      <p className="admin-intro">
        Manage the automated emails sent to clients and the studio. Each email comes with a default template that you can
        customize at any time. Changes apply to all future emails once saved.
      </p>
      <p className="admin-intro">
        Booking details, such as the client&apos;s name, appointment date, time, and payment amount, are automatically
        inserted into each email.
      </p>
      <p className="admin-intro">
        &ldquo;Sent&rdquo;: an email that is not essential can be turned off, and nothing is sent in its place. Those marked
        &ldquo;Always&rdquo; are what a client needs for their booking, their payments and signing in.
      </p>
      {TEMPLATE_GROUPS.map((group) => (
        <div className="admin-card" key={group} id={anchorOf(group)}>
          <h3>{group}</h3>
          <div className="data-table-wrap">
            <table className="data-table email-list">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>When it is sent</th>
                  <th>Wording</th>
                  <th>Sent</th>
                </tr>
              </thead>
              <tbody>
                {templates
                  .filter((template) => template.spec.group === group)
                  .map((template) => (
                    <tr key={template.spec.key}>
                      <td>
                        <Link href={`/admin/emails/${template.spec.key}`}>
                          <strong>{template.spec.title}</strong>
                        </Link>
                      </td>
                      <td>{template.spec.when}</td>
                      <td>
                        <WordingNote template={template} />
                      </td>
                      {/* On or off, for one that is not essential (the owners' Website Fixes of 2026-11-30, item 17). */}
                      <td>
                        {SWITCHABLE_EMAILS.has(template.spec.key) ? (
                          <form action={setEmailSwitchAction} className="email-switch">
                            <input type="hidden" name="key" value={template.spec.key} />
                            <input type="hidden" name="on" value={off.has(template.spec.key) ? "1" : "0"} />
                            <span className={off.has(template.spec.key) ? "email-off" : "email-on"}>{off.has(template.spec.key) ? "OFF" : "ON"}</span>
                            <button type="submit" className="btn btn-outline btn-small" aria-label={`${off.has(template.spec.key) ? "Turn on" : "Turn off"}: ${template.spec.title}`}>
                              {off.has(template.spec.key) ? "Turn on" : "Turn off"}
                            </button>
                          </form>
                        ) : (
                          <span className="email-always">Always</span>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </AdminFrame>
  );
}
