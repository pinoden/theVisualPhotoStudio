"use client";

import { useActionState, useEffect, useState } from "react";
import { SignaturePad } from "@/components/SignaturePad";
import type { SigningScreen } from "@/server/in-person";
import { signAction, type SignState } from "./actions";

/** "Jane Smith" → "JS". */
const initialsOf = (first: string, last: string) => `${first.trim().charAt(0)}${last.trim().charAt(0)}`.toUpperCase();

/**
 * The client's part of the signing screen: their details as the booking has them (they may correct them), each
 * agreement to read and tick, each statement to initial with one tap, and the signature. What they typed stays when
 * something is missing.
 */
export function SigningForm({ token, screen }: { token: string; screen: SigningScreen }) {
  const [state, action, pending] = useActionState<SignState, FormData>(signAction, { error: "" });
  const [first, setFirst] = useState(screen.firstName);
  const [last, setLast] = useState(screen.lastName);
  const [initialed, setInitialed] = useState<Record<string, boolean>>({});
  const initials = initialsOf(first, last);
  // Signed: the thank-you page, loaded afresh in place of this one, so nothing of this client stays in the tab.
  useEffect(() => {
    if (state.done) window.location.replace("/sign/done");
  }, [state.done]);

  return (
    <form action={action} className="kiosk-form">
      <input type="hidden" name="token" value={token} />
      {state.error && (
        <div className="flash flash-error" role="alert">
          {state.error}
        </div>
      )}

      <fieldset className="kiosk-section">
        <legend>Your details</legend>
        <div className="form-grid">
          <div className="form-group">
            <label className="form-label" htmlFor="sign-first">
              First name
            </label>
            <input id="sign-first" name="firstName" className="form-control" value={first} onChange={(event) => setFirst(event.target.value)} autoComplete="off" required />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="sign-last">
              Last name
            </label>
            <input id="sign-last" name="lastName" className="form-control" value={last} onChange={(event) => setLast(event.target.value)} autoComplete="off" required />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="sign-email">
              Email
            </label>
            <input id="sign-email" name="email" type="email" className="form-control" defaultValue={screen.email} autoComplete="off" />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="sign-phone">
              Phone
            </label>
            <input id="sign-phone" name="phone" type="tel" className="form-control" defaultValue={screen.phone} autoComplete="off" />
          </div>
        </div>
      </fieldset>

      {screen.documents.map((document, index) => (
        <fieldset key={`${document.title}-${document.number}`} className="kiosk-section">
          <legend>{document.title}</legend>
          <div className="kiosk-document">
            {document.body.split(/\n{2,}/).map((paragraph, at) => (
              <p key={at}>{paragraph}</p>
            ))}
          </div>
          <label className="kiosk-accept">
            <input type="checkbox" name={`accepted-${index}`} required /> I have read and agree to the {document.title}.
          </label>
        </fieldset>
      ))}

      {screen.statements.length > 0 && (
        <fieldset className="kiosk-section initials-form">
          <legend>Please add your initials</legend>
          <p className="initials-hint">
            Tap the box beside each statement to add your initials{initials && <>, <strong>{initials}</strong></>}.
          </p>
          {screen.statements.map((statement) => {
            const done = Boolean(initialed[statement.questionId]) && initials !== "";
            return (
              <label key={statement.questionId} className={`initials-item${done ? " initialed" : ""}`}>
                <input type="checkbox" checked={done} onChange={(event) => setInitialed((current) => ({ ...current, [statement.questionId]: event.target.checked }))} />
                <span className="initials-box" aria-hidden="true">
                  {done ? initials : "Initial"}
                </span>
                <span>{statement.label}</span>
                <input type="hidden" name={`initials-${statement.questionId}`} value={done ? initials : ""} />
              </label>
            );
          })}
        </fieldset>
      )}

      <fieldset className="kiosk-section">
        <legend>Signature</legend>
        <SignaturePad name="signature" label={`Signed by ${[first, last].join(" ").trim() || "the client"}`} />
      </fieldset>

      <button type="submit" className="btn btn-dark kiosk-submit" disabled={pending || state.done}>
        {pending || state.done ? "Saving…" : "Sign the agreement"}
      </button>
    </form>
  );
}
