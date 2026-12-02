import type { TemplateState } from "@/server/email-templates";
import { formatInstant } from "@/server/tz";

/** Whose wording an email is sent in, in a few words. */
export function WordingNote({ template }: { template: TemplateState }) {
  if (template.wording === "site") return <>Default</>;
  const saved = `${template.updatedAt ? `, saved ${formatInstant(template.updatedAt)}` : ""}${template.updatedBy ? ` by ${template.updatedBy}` : ""}`;
  if (template.wording === "owners") return <>Custom{saved}</>;
  return (
    <>
      <span className="badge badge-cancelled">Custom template has an error</span> The default is sent instead.
    </>
  );
}
