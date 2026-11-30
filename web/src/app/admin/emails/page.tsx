import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db/client";
import { TEMPLATE_GROUPS } from "@/lib/email-templates";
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
