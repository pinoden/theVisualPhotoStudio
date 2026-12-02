import Link from "next/link";
import { AcceptedWords } from "@/components/AcceptedTerms";
import type { InPersonSigned } from "@/server/in-person";
import type { SignedRecord } from "@/server/signed-record";
import { formatInstant } from "@/server/tz";
import { CloseOnEscape } from "../calendar/CloseOnEscape";

/**
 * "View Signed Agreements" (the owners' Website Fixes of 2026-11-30, item 9): everything the client signed and
 * answered at checkout, over the appointment's page, in place of a list on it. Who and when at the top, then their
 * initials beside each statement, their answers, and each agreement and the policies in the words they read. "Download
 * PDF" gives the same as one file, for a dispute. It is part of the page (`?agreements=1`); closing it is a link back.
 */
export function SignedAgreements({
  record,
  inPerson,
  closeHref,
  pdfHref,
  inPersonPdfHref,
  acceptedHref,
}: {
  record: SignedRecord;
  /** Signed again on the studio's iPad (the owners' Website Fixes of 2026-12-01, item 5): a record apart, the newest first. */
  inPerson: InPersonSigned[];
  closeHref: string;
  pdfHref: string;
  inPersonPdfHref: (id: string) => string;
  acceptedHref: (id: string) => string;
}) {
  return (
    <div className="appt-dialog-backdrop">
      <CloseOnEscape href={closeHref} />
      <dialog open className="appt-dialog signed-agreements" aria-labelledby="signed-title">
        <div className="appt-dialog-actions">
          <a href={pdfHref} className="btn btn-dark btn-small">
            Download PDF
          </a>
          <Link href={closeHref} scroll={false} className="appt-dialog-close" aria-label="Close">
            ×
          </Link>
        </div>
        <h2 id="signed-title">Signed agreements</h2>
        <dl className="detail-list">
          <dt>Client</dt>
          <dd>
            {record.customerName} · {record.customerEmail}
          </dd>
          <dt>Booking</dt>
          <dd>
            {record.ref}: {record.what}, {record.when}
          </dd>
          <dt>Accepted</dt>
          <dd>{record.acceptedAt ? `Online, ${formatInstant(new Date(record.acceptedAt))} (Eastern Time)` : "Booked by the studio: nothing was accepted online."}</dd>
        </dl>

        {record.initialed.length > 0 && (
          <section aria-labelledby="signed-initialed">
            <h3 id="signed-initialed">Initialed</h3>
            <ul className="signed-initialed">
              {record.initialed.map((item, index) => (
                <li key={index}>
                  <span className="signed-initials" aria-label={`Initials ${item.initials}`}>
                    {item.initials}
                  </span>
                  <span>{item.words}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {record.answers.length > 0 && (
          <section aria-labelledby="signed-answers">
            <h3 id="signed-answers">Answers</h3>
            <dl className="detail-list">
              {record.answers.map((answer, index) => (
                <div key={index} style={{ display: "contents" }}>
                  <dt>{answer.label}</dt>
                  <dd>{answer.answer}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        {record.documents.map((text) => (
          <section key={text.id} className="signed-document" aria-label={text.title}>
            <h3>{text.title}</h3>
            <AcceptedWords text={text} pdfHref={`${acceptedHref(text.id)}/pdf`} />
          </section>
        ))}
        {record.documents.length === 0 && record.initialed.length === 0 && record.answers.length === 0 && <p>Nothing was signed or answered online for this booking.</p>}

        {inPerson.map((signed) => (
          <section key={signed.id} className="signed-in-person" aria-label={`Signed in person on ${formatInstant(new Date(signed.signedAt))}`}>
            <h3>Signed in person</h3>
            <dl className="detail-list">
              <dt>Client</dt>
              <dd>
                {signed.firstName} {signed.lastName}
                {signed.email && ` · ${signed.email}`}
                {signed.phone && ` · ${signed.phone}`}
              </dd>
              <dt>Signed</dt>
              <dd>
                {formatInstant(new Date(signed.signedAt))} (Eastern Time), on the screen opened by {signed.openedBy}
              </dd>
              {signed.documents.length > 0 && (
                <>
                  <dt>Read and accepted</dt>
                  <dd>{signed.documents.map((document) => `${document.title}, version ${document.number}`).join("; ")}</dd>
                </>
              )}
            </dl>
            {signed.initialed.length > 0 && (
              <ul className="signed-initialed">
                {signed.initialed.map((item, index) => (
                  <li key={index}>
                    <span className="signed-initials" aria-label={`Initials ${item.initials}`}>
                      {item.initials}
                    </span>
                    <span>{item.label}</span>
                  </li>
                ))}
              </ul>
            )}
            {/* The signature as drawn: a picture the client made, kept with the record. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={signed.signature} alt={`Signature of ${signed.firstName} ${signed.lastName}`} className="signed-signature" />
            <p>
              <a href={inPersonPdfHref(signed.id)} className="btn btn-outline btn-small">
                Download this as a PDF
              </a>
            </p>
          </section>
        ))}
      </dialog>
    </div>
  );
}
