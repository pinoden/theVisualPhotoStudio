"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { cancelBookingAction, rescheduleBookingAction, type ManageState } from "@/app/booking/actions";
import type { StudioContact } from "@/lib/studio-contact";
import { ContactForChanges } from "./ContactForChanges";

const IDLE: ManageState = { status: "idle", message: "" };

export interface ManageChoice {
  allowed: boolean;
  /** What will happen, or why it is not possible. */
  text: string;
  /** False when the studio does not offer this at all: its button is then left out. */
  offered?: boolean;
  /** It cannot be done online, but the studio can do it: the client is asked to call, text or write (item 18). */
  contact?: boolean;
}

/**
 * Cancel and reschedule buttons for one booking. Each asks for confirmation
 * and says beforehand exactly what will happen to the customer's money.
 * `choices` is null once the booking is no longer active; the component stays
 * mounted so the result of the action remains on screen. While a cancellation
 * or release the client asked for waits for the card processor (`waiting`),
 * it says so in their place, with a button that asks again.
 */
export function ManageBooking({
  bookingRef,
  token,
  choices,
  waiting = null,
  keepInPlace = false,
  contact,
}: {
  bookingRef: string;
  /** The secret from the customer's link. Omitted for a signed-in customer. */
  token?: string;
  choices: { cancel: ManageChoice; reschedule: ManageChoice } | null;
  /** What the client asked for that waits (`endRequestText` in manage.ts): `choices` is then null. */
  waiting?: { kind: "cancel" | "reschedule"; text: string } | null;
  /**
   * In a list, the page is not re-rendered after the action: the booking's
   * card would move away and take the result message with it.
   */
  keepInPlace?: boolean;
  /** How the client reaches the studio about a change the website does not make. */
  contact: StudioContact;
}) {
  const [cancelState, cancelAction, cancelling] = useActionState(cancelBookingAction, IDLE);
  const [moveState, moveAction, moving] = useActionState(rescheduleBookingAction, IDLE);
  const [asking, setAsking] = useState<"cancel" | "move" | null>(null);
  const busy = cancelling || moving;

  const result =
    moveState.status === "rescheduled"
      ? moveState
      : cancelState.status === "cancelled"
        ? cancelState
        : cancelState.status === "waiting"
            ? cancelState
            : moveState.status === "waiting"
              ? moveState
              : null;
  const error =
    cancelState.status === "error"
      ? cancelState.message
      : moveState.status === "error"
        ? moveState.message
        : "";

  if (result) {
    return (
      <div className="notice" role="status">
        <p style={{ marginTop: 0 }}>{result.message}</p>
        {result.code && result.bookPath && (
          <>
            <div className="booking-ref" style={{ textAlign: "center", margin: "1rem 0" }}>
              {result.code}
            </div>
            <p style={{ marginBottom: 0 }}>
              <Link href={result.bookPath} className="btn btn-dark">
                Book a new time
              </Link>
            </p>
          </>
        )}
      </div>
    );
  }

  const hidden = (
    <>
      <input type="hidden" name="ref" value={bookingRef} />
      {token && <input type="hidden" name="token" value={token} />}
      {keepInPlace && <input type="hidden" name="keepInPlace" value="1" />}
    </>
  );

  // What the client asked for waits for the card processor: said in place of the choices, with a way to ask again.
  if (waiting) {
    return (
      <div className="notice" role="status">
        {error && (
          <div className="flash flash-error" role="alert">
            {error}
          </div>
        )}
        <p style={{ marginTop: 0 }}>{waiting.text}</p>
        <form action={waiting.kind === "cancel" ? cancelAction : moveAction} style={{ marginBottom: 0 }}>
          {hidden}
          <button type="submit" className="btn btn-outline btn-small" disabled={busy}>
            {busy ? "Checking…" : "Try again now"}
          </button>
        </form>
      </div>
    );
  }

  // Nothing left to choose (the booking ended meanwhile): what the last press was told still shows.
  if (!choices) {
    return error ? (
      <div className="flash flash-error" role="alert">
        {error}
      </div>
    ) : null;
  }

  return (
    <div className="manage-booking">
      {error && (
        <div className="flash flash-error" role="alert">
          {error}
        </div>
      )}

      {asking === null && (
        <div style={{ display: "flex", gap: ".75rem", flexWrap: "wrap" }}>
          {choices.reschedule.offered !== false && !(choices.reschedule.contact && !choices.reschedule.allowed) && (
            <button type="button" className="btn btn-outline" onClick={() => setAsking("move")} disabled={busy}>
              Reschedule
            </button>
          )}
          <button type="button" className="btn btn-outline" onClick={() => setAsking("cancel")} disabled={busy}>
            Cancel booking
          </button>
        </div>
      )}
      {/* Outside the window, or with the free move used: the owners' sentence and the ways to reach them, in place of a
          request sent through the website (the owners' Website Fixes of 2026-11-30, item 18). */}
      {asking === null && choices.reschedule.contact && !choices.reschedule.allowed && (
        <ContactForChanges contact={contact} why={choices.reschedule.text} />
      )}

      {asking === "move" && (
        <div className="notice">
          <strong style={{ color: "var(--color-dark)" }}>Reschedule this booking?</strong>
          <p>{choices.reschedule.text}</p>
          <form action={moveAction} style={{ display: "flex", gap: ".75rem", flexWrap: "wrap" }}>
            {hidden}
            {/* What the client was told: if moving would give something else now, nothing is done until they look again. */}
            <input type="hidden" name="seen" value={choices.reschedule.text} />
            {choices.reschedule.allowed && (
              <button type="submit" className="btn btn-dark" disabled={busy}>
                {moving ? "Working…" : "Yes, release it and send my code"}
              </button>
            )}
            <button type="button" className="btn btn-outline" onClick={() => setAsking(null)} disabled={busy}>
              {choices.reschedule.allowed ? "Keep my booking" : "Back"}
            </button>
          </form>
        </div>
      )}

      {asking === "cancel" && (
        <div className="notice">
          <strong style={{ color: "var(--color-dark)" }}>Cancel this booking?</strong>
          <p>{choices.cancel.text}</p>
          {choices.cancel.allowed && choices.reschedule.allowed && (
            <p style={{ fontSize: ".85rem" }}>You can also reschedule instead, for a code to book a new time.</p>
          )}
          <form action={cancelAction} style={{ display: "flex", gap: ".75rem", flexWrap: "wrap" }}>
            {hidden}
            {/* What the client was told: if cancelling would give back something else now, nothing is done until they look again. */}
            <input type="hidden" name="seen" value={choices.cancel.text} />
            {choices.cancel.allowed && (
              <button type="submit" className="btn btn-dark" disabled={busy}>
                {cancelling ? "Working…" : "Yes, cancel it"}
              </button>
            )}
            <button type="button" className="btn btn-outline" onClick={() => setAsking(null)} disabled={busy}>
              {choices.cancel.allowed ? "Keep my booking" : "Back"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
