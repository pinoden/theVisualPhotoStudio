"use client";

import Image from "next/image";
import { useActionState, useState } from "react";
import { payNowAction, reserveEquipmentAction, type EquipmentState } from "@/app/booking/actions";
import { formatCents } from "@/lib/domain/pricing";
import { CATEGORY_HEADINGS } from "@/lib/equipment";
import type { ClientEquipment } from "@/server/client-equipment";

const IDLE: EquipmentState = { status: "idle", message: "" };

/**
 * The equipment of a booking, reserved after booking from its page (the owners' request of 2026-12-03, question 155,
 * part 2): complimentary and premium equipment, each with how many the booking holds, saved together; then, when the
 * booking owes something, "Pay now" by card. src/server/client-equipment.ts holds the rules.
 */
export function ReserveEquipment({
  bookingRef,
  token,
  equipment,
  dueCents,
}: {
  bookingRef: string;
  token: string;
  equipment: ClientEquipment | null;
  /** What the booking owes now: "Pay now" is offered for it. */
  dueCents: number;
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
            />
          )}
          {saved.message && (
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
}: {
  bookingRef: string;
  token: string;
  items: ClientEquipment["items"];
  save: (formData: FormData) => void;
  saving: boolean;
}) {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const countOf = (id: string, reserved: number) => counts[id] ?? reserved;
  const changed = items.some((item) => countOf(item.id, item.reserved) !== item.reserved);
  return (
    <form action={save}>
      <input type="hidden" name="ref" value={bookingRef} />
      <input type="hidden" name="token" value={token} />
      {(["complimentary", "premium"] as const).map((category) => {
        const group = items.filter((item) => item.category === category);
        return group.length === 0 ? null : (
          <div key={category} className="equipment-reserve-group">
            <span className="equipment-reserve-heading">{CATEGORY_HEADINGS[category]}</span>
            {group.map((item) => (
              <div className="addon-row addon-quantity" key={item.id}>
                <select
                  id={`equipment-${item.id}`}
                  name={`qty-${item.id}`}
                  className="form-control addon-count"
                  value={countOf(item.id, item.reserved)}
                  disabled={item.most === 0}
                  aria-describedby={`equipment-${item.id}-limit`}
                  onChange={(event) =>
                    setCounts((current) => ({
                      ...current,
                      [item.id]: Number(event.target.value),
                    }))
                  }
                >
                  {Array.from({ length: item.most + 1 }, (_, n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
                {item.picture ? (
                  <Image
                    className="addon-picture"
                    src={item.picture.url}
                    width={item.picture.width}
                    height={item.picture.height}
                    alt={item.picture.alt}
                    sizes="64px"
                  />
                ) : (
                  <span className="addon-picture addon-picture-blank" aria-hidden="true" />
                )}
                <span className="addon-text">
                  <span className="addon-head">
                    <label htmlFor={`equipment-${item.id}`}>
                      <strong>{item.name}</strong>
                    </label>
                    <span className="addon-price">{item.category === "complimentary" ? "Complimentary" : `${formatCents(item.priceCents)} each`}</span>
                  </span>
                  {item.specs && <span className="addon-description addon-specs">{item.specs}</span>}
                  {item.description && <span className="addon-description">{item.description}</span>}
                  <span className="addon-description" id={`equipment-${item.id}-limit`}>
                    {item.most === 0
                      ? "Already reserved at your time."
                      : item.paidFor
                        ? `Up to ${item.most}. What you paid for is taken off by the studio.`
                        : `Up to ${item.most}.`}
                  </span>
                </span>
              </div>
            ))}
          </div>
        );
      })}
      <button type="submit" className="btn btn-dark mt-2" disabled={!changed || saving}>
        {saving ? "Saving…" : "Save equipment"}
      </button>
    </form>
  );
}
