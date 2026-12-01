import { CONTACT_FOR_CHANGES, type StudioContact } from "@/lib/studio-contact";

/**
 * In place of a request to move a booking (the owners' Website Fixes of 2026-11-30, item 18: "I don't want clients to
 * submit rescheduling requests through the website"): their sentence, with a link to call, to text and to write on
 * Instagram.
 */
export function ContactForChanges({ contact, why }: { contact: StudioContact; why?: string }) {
  return (
    <div className="notice contact-for-changes">
      {why && <p style={{ marginTop: 0 }}>{why}</p>}
      <p style={why ? undefined : { marginTop: 0 }}>{CONTACT_FOR_CHANGES}</p>
      <ul className="contact-for-changes-links">
        <li>
          <a href={contact.call} className="btn btn-outline btn-small">
            Call {contact.phone}
          </a>
        </li>
        <li>
          <a href={contact.text} className="btn btn-outline btn-small">
            Text us
          </a>
        </li>
        <li>
          <a href={contact.instagram} className="btn btn-outline btn-small" target="_blank" rel="noopener noreferrer">
            Instagram DM
          </a>
        </li>
      </ul>
    </div>
  );
}
