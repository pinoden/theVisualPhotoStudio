"use client";

import { startTransition, useActionState, useRef, useState } from "react";
import { payNowAction, reserveEquipmentAction, type EquipmentState } from "@/app/booking/actions";
import { formatCents } from "@/lib/domain/pricing";
import { CATEGORY_HEADINGS } from "@/lib/equipment";
import { priceWords, QuantityRow } from "./AddonRows";
import type { ClientEquipment } from "@/server/client-equipment";
import { buyerVerification, useCardForm } from "./square-card";
import { FAKE_PAYMENT_LABEL, FAKE_PAYMENT_NOTE, FAKE_PAYMENT_TOKEN } from "@/lib/fake-payment"; // FAKE PAYMENT

const IDLE: EquipmentState = { status: "idle", message: "" };

const CARD_CONTAINER = "equipment-card";

/**
 * The equipment of a booking, reserved after booking from its page (the owners' request of 2026-12-03, question 155,
 * part 2): complimentary and premium equipment, each with how many the booking holds, saved together. Premium equipment
 * is paid by card in the same step, before it is reserved (question 171): "Save equipment" first says what the change
 * costs, then the card pays it. When the booking owed something before, "Pay now" opens a payment link for it.
 * src/server/client-equipment.ts holds the rules.
 */
export function ReserveEquipment({
  bookingRef,
  token,
  equipment,
  dueCents,
  customer,
}: {
  bookingRef: string;
  token: string;
  equipment: ClientEquipment | null;
  /** What the booking owes now: "Pay now" is offered for it. */
  dueCents: number;
  /** The client's name and address, which their card's bank is given when it checks them. */
  customer: { name: string; email: string };
}) {
  const [saved, save, saving] = useActionState(reserveEquipmentAction, IDLE);
  const [paid, pay, paying] = useActionState(payNowAction, IDLE);
  const items = equipment?.items ?? [];
  const held = items.filter((item) => item.reserved > 0);

  return (
    <>
      {items.length > 0 && (
        <section className="price-summary equipment-reserve client-equipment" aria-labelledby="client-equipment-title">
          <h3 id="client-equipment-title" className="form-label">
            Reserve Additional Equipment
          </h3>
          <p className="addon-description equipment-reserve-note">
            {held.length > 0
              ? `Reserved for this appointment: ${held.map((item) => (item.reserved > 1 ? `${item.name} × ${item.reserved}` : item.name)).join(", ")}.`
              : "Nothing is reserved for this appointment yet."}{" "}
            Equipment is subject to availability; prices are per appointment.
          </p>
          {equipment?.blocked ? (
            <p className="addon-description">{equipment.blocked}</p>
          ) : (
            // Drawn anew once a save has changed what the booking holds.
            <EquipmentForm
              key={items.map((item) => `${item.id}:${item.reserved}`).join(",")}
              bookingRef={bookingRef}
              token={token}
              items={items}
              save={save}
              saving={saving}
              state={saved}
              customer={customer}
            />
          )}
          {saved.message && saved.status !== "pay" && (
            <p className={saved.status === "error" ? "form-error" : "notice"} role={saved.status === "error" ? "alert" : "status"}>
              {saved.message}
            </p>
          )}
        </section>
      )}

      {dueCents > 0 && (
        <form action={pay} className="client-pay-now">
          <input type="hidden" name="ref" value={bookingRef} />
          <input type="hidden" name="token" value={token} />
          <button type="submit" className="btn btn-dark" disabled={paying}>
            {paying ? "Opening the payment page…" : `Pay ${formatCents(dueCents)} now by card`}
          </button>
          {paid.message && (
            <p className="form-error" role="alert">
              {paid.message}
            </p>
          )}
        </form>
      )}
    </>
  );
}

function EquipmentForm({
  bookingRef,
  token,
  items,
  save,
  saving,
  state,
  customer,
}: {
  bookingRef: string;
  token: string;
  items: ClientEquipment["items"];
  save: (formData: FormData) => void;
  saving: boolean;
  /** The last answer: `pay` when the change is paid by card first. */
  state: EquipmentState;
  customer: { name: string; email: string };
}) {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const countOf = (id: string, reserved: number) => counts[id] ?? reserved;
  const changed = items.some((item) => countOf(item.id, item.reserved) !== item.reserved);
  const chosen = items.map((item) => `${item.id}:${countOf(item.id, item.reserved)}`).join(",");
  // The choice the price was asked for: changed since, the card step goes until it is asked again.
  const [quotedFor, setQuotedFor] = useState<string | null>(null);
  const [cardError, setCardError] = useState("");
  const paying = state.status === "pay" && state.payCents !== undefined && quotedFor === chosen;
  const card = useCardForm(paying, CARD_CONTAINER);
  // The answer there was when the card was last sent: one has come since, the attempt is over and the next press makes
  // a new token; none has, and the press sends the same attempt again (`useCardForm`).
  const sentAt = useRef<EquipmentState | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCardError("");
    const data = new FormData(event.currentTarget);
    if (paying) {
      if (sentAt.current && sentAt.current !== state) card.newAttempt();
      sentAt.current = state;
      // FAKE PAYMENT: which of the two buttons sent it.
      const fake = (event.nativeEvent as SubmitEvent).submitter?.hasAttribute("data-fake-payment") ?? false;
      const made = fake
        ? { ok: true as const, token: FAKE_PAYMENT_TOKEN } // FAKE PAYMENT
        : await card.token(buyerVerification({ amountCents: state.payCents!, intent: "CHARGE", name: customer.name, email: customer.email }));
      if (!made.ok) {
        setCardError(made.message);
        return;
      }
      data.set("cardToken", made.token);
      data.set("expectCents", String(state.payCents));
    } else {
      setQuotedFor(chosen);
    }
    startTransition(() => save(data));
  }

  return (
    <form onSubmit={submit}>
      <input type="hidden" name="ref" value={bookingRef} />
      <input type="hidden" name="token" value={token} />
      {(["complimentary", "premium"] as const).map((category) => {
        const group = items.filter((item) => item.category === category);
        return group.length === 0 ? null : (
          <div key={category} className="equipment-reserve-group">
            <span className="equipment-reserve-heading">{CATEGORY_HEADINGS[category]}</span>
            {group.map((item) => (
              <QuantityRow
                key={item.id}
                id={`equipment-${item.id}`}
                field={`qty-${item.id}`}
                item={{ name: item.name, price: priceWords(item, true), specs: item.specs, description: item.description, picture: item.picture, blank: true }}
                value={countOf(item.id, item.reserved)}
                most={item.most}
                limit={item.most === 0 ? "Already reserved at your time." : item.paidFor ? `Up to ${item.most}. What you paid for is taken off by the studio.` : `Up to ${item.most}.`}
                onChange={(many) => setCounts((current) => ({ ...current, [item.id]: many }))}
              />
            ))}
          </div>
        );
      })}
      {paying ? (
        <div className="client-equipment-pay">
          <p className="notice" role="status">
            {state.message}
          </p>
          {!card.config && !card.problem && <p>Loading payment form…</p>}
          {card.config?.mode === "mock" && (
            <div className="notice notice-warning">
              <strong>Test mode.</strong> No card processor is connected, so no card will be charged.
            </div>
          )}
          {card.config?.mode === "disabled" && <div className="notice notice-warning">Online payment is not available right now. Please contact the studio.</div>}
          {card.config?.mode === "square" && (
            <>
              <span className="form-label">Card details</span>
              <div id={CARD_CONTAINER} />
              <p style={{ fontSize: ".75rem", marginTop: ".5rem" }}>Secured by Square. Card details never reach our servers.</p>
            </>
          )}
          {(card.problem || cardError) && (
            <p className="form-error" role="alert">
              {card.problem || cardError}
            </p>
          )}
          {/* FAKE PAYMENT: the wrapper holds the test button beside the real one, which stays first: Enter presses it. */}
          <div className="wizard-actions-pay mt-2">
            <button type="submit" className="btn btn-dark" disabled={saving || card.config?.mode === "disabled" || (card.config?.mode === "square" && !card.ready)}>
              {saving ? "Paying…" : `Pay ${formatCents(state.payCents!)} and reserve`}
            </button>
            {card.config?.fakePayment && (
              <button type="submit" className="btn btn-outline" data-fake-payment disabled={saving}>
                {FAKE_PAYMENT_LABEL}
              </button>
            )}
          </div>
          {card.config?.fakePayment && <p className="fake-payment-note">{FAKE_PAYMENT_NOTE}</p>}
        </div>
      ) : (
        <button type="submit" className="btn btn-dark mt-2" disabled={!changed || saving}>
          {saving ? "Saving…" : "Save equipment"}
        </button>
      )}
    </form>
  );
}
