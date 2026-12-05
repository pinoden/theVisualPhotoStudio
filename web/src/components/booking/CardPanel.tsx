import type { useCardForm } from "@/components/square-card";

/**
 * The payment step's card: Square's card form in its container, or what stands in its place: nothing to pay, the form
 * still loading, the pretend processor of test mode, online payment switched off, or what went wrong with the form.
 * The form itself is the booking screen's (`useCardForm`), which also sends the booking.
 */
export function CardPanel({ needsCard, priced, cardForm }: { /** The booking costs money. */ needsCard: boolean; /** It has a price at all. */ priced: boolean; cardForm: ReturnType<typeof useCardForm> }) {
  return (
    <>
    {!needsCard && priced && (
      <div className="notice">Nothing to pay: your code covers this booking. No card is needed.</div>
    )}
    {needsCard && !cardForm.config && !cardForm.problem && <p>Loading payment form…</p>}
    {needsCard && cardForm.config?.mode === "mock" && (
      <div className="notice notice-warning">
        <strong>Test mode.</strong> No card processor is connected, so no card will be charged. The booking
        will be created as if payment succeeded.
      </div>
    )}
    {needsCard && cardForm.config?.mode === "disabled" && (
      <div className="notice notice-warning">
        Online payment is not available right now. Please contact the studio to book.
      </div>
    )}
    {needsCard && cardForm.config?.mode === "square" && (
      <>
        <span className="form-label" style={{ marginBottom: ".5rem" }}>
          Card details
        </span>
        <div id="card-container" />
        <p style={{ fontSize: ".75rem", marginTop: ".5rem" }}>
          Secured by Square. Card details never reach our servers.
        </p>
      </>
    )}
    {needsCard && cardForm.problem && (
      <div className="flash flash-error" role="alert">
        {cardForm.problem}
      </div>
    )}
    </>
  );
}
