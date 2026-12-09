"use client";

import Link from "next/link";
import { useActionState } from "react";
import { secondStepAction, type SecondStepState } from "@/app/account/two-factor/actions";

/**
 * The admin's second step (question 173): the first time, the QR code to set an authenticator app up with, and the
 * secret as text for one that cannot read it; then the app's code, and "Remember this device for 30 days". Once the app
 * is set up, the ten recovery codes are shown, once.
 */
export function TwoFactorForm({ next, email, setup }: { next: string; email: string; setup: { secret: string; qrSvg: string } | null }) {
  const [state, action, pending] = useActionState(secondStepAction, { error: "", recoveryCodes: null, next } satisfies SecondStepState);

  if (state.recoveryCodes) {
    return (
      <div className="confirmation-card two-factor" style={{ textAlign: "left" }}>
        <h1 style={{ textAlign: "center", fontSize: "1.5em", margin: "0 0 .83em" }}>Your recovery codes</h1>
        <p>
          Your authenticator app is set up. Keep these ten codes somewhere safe, away from your phone: if you lose it, each one
          signs you in once in place of the app&apos;s code. They are shown only now.
        </p>
        <ul className="two-factor-codes" aria-label="Recovery codes">
          {state.recoveryCodes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
        <p style={{ fontSize: ".875rem" }}>All used, or lost? An owner can reset your app under Staff, and you set it up again.</p>
        <Link href={state.next} className="btn btn-dark" style={{ width: "100%" }}>
          I have kept them: continue
        </Link>
      </div>
    );
  }

  return (
    <div className="confirmation-card two-factor" style={{ textAlign: "left" }}>
      <h1 style={{ textAlign: "center", fontSize: "1.5em", margin: "0 0 .83em" }}>{setup ? "Set up two-factor sign-in" : "Two-factor sign-in"}</h1>
      {setup ? (
        <>
          <p>
            The studio&apos;s admin asks everyone for a second code when they sign in. Install an authenticator app on your phone (Google
            Authenticator, Microsoft Authenticator, or your phone&apos;s passwords app), add an account in it, and scan this code:
          </p>
          {/* The library draws the QR code as plain SVG squares, here on the server. */}
          <div className="two-factor-qr" role="img" aria-label={`QR code for ${email}`} dangerouslySetInnerHTML={{ __html: setup.qrSvg }} />
          <p style={{ fontSize: ".875rem" }}>
            Can&apos;t scan it? Type this key in the app instead: <code className="two-factor-secret">{setup.secret.replace(/(.{4})/g, "$1 ").trim()}</code>
          </p>
          <p>Then type the 6 digits the app shows for The Visuals Photo Studio.</p>
        </>
      ) : (
        <p>Open your authenticator app and type the 6 digits it shows for The Visuals Photo Studio, or one of your recovery codes.</p>
      )}

      {state.error && (
        <div className="flash flash-error" role="alert">
          {state.error}
        </div>
      )}

      <form action={action}>
        <input type="hidden" name="next" value={next} />
        <div className="form-group">
          <label className="form-label" htmlFor="two-factor-code">
            {setup ? "Code from the app" : "Code from the app, or a recovery code"}
          </label>
          <input
            id="two-factor-code"
            name="code"
            className="form-control"
            inputMode={setup ? "numeric" : "text"}
            autoComplete="one-time-code"
            autoCapitalize="characters"
            maxLength={12}
            autoFocus
            required
          />
        </div>
        <label className="addon-row" style={{ borderBottom: "none" }}>
          <input type="checkbox" name="remember" />
          <span>Remember this device for 30 days</span>
        </label>
        <button type="submit" className="btn btn-dark" style={{ width: "100%", marginTop: "1rem" }} disabled={pending}>
          {pending ? "Checking…" : setup ? "Turn on two-factor sign-in" : "Continue"}
        </button>
      </form>
      <form action="/account/sign-out" method="post" style={{ marginTop: "1rem", textAlign: "center" }}>
        <button type="submit" className="btn btn-outline" style={{ padding: ".5rem 1.25rem", fontSize: ".78rem" }}>
          Sign out
        </button>
      </form>
    </div>
  );
}
