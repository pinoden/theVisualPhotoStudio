import type { useCardForm } from "@/components/square-card";

import type { WalletKind } from "@/components/square-card";

/**
 * The payment step's card: Square's card form in its container, or what stands in its place: nothing to pay, the form
 * still loading, the pretend processor of test mode, online payment switched off, or what went wrong with the form.
 * The form itself is the booking screen's (`useCardForm`), which also sends the booking.
 *
 * With `onWallet`, Apple Pay and Google Pay stand above the card (question 174), each only where it is offered: Google's
 * button drawn by Square in `GOOGLE_PAY_CONTAINER`, Apple's drawn by Safari (`.apple-pay-button`). A press opens the
 * wallet's sheet and then sends the booking as the card's button does.
 */
export const GOOGLE_PAY_CONTAINER = "google-pay-button";

export function CardPanel({
  needsCard,
  priced,
  cardForm,
  onWallet,
  busy,
}: {
  /** The booking costs money. */ needsCard: boolean;
  /** It has a price at all. */ priced: boolean;
  cardForm: ReturnType<typeof useCardForm>;
  /** Pays with a wallet: the buttons are offered only with it. */ onWallet?: (how: WalletKind) => void;
  /** A payment is being sent: a press does nothing. */ busy?: boolean;
}) {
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
        {onWallet && (
          <div className="wallets">
            {cardForm.offered.applePay && (
              <button
                type="button"
                className="apple-pay-button"
                aria-label="Pay with Apple Pay"
                lang="en"
                onClick={() => {
                  if (!busy) onWallet("applePay");
                }}
              />
            )}
            {/* Square draws Google's own button (a real button) here, and the press is caught on the box around it. The
                box stays shown while empty: Square cannot draw into a hidden one. */}
            <div
              id={GOOGLE_PAY_CONTAINER}
              role="presentation"
              onClick={() => {
                if (!busy) onWallet("googlePay");
              }}
            />
            {(cardForm.offered.applePay || cardForm.offered.googlePay) && <p className="wallets-or">or pay by card</p>}
          </div>
        )}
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
