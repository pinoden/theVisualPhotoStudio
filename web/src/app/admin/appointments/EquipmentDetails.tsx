import { formatCents } from "@/lib/domain/pricing";
import type { Appointment } from "@/server/appointments";

/**
 * An appointment's equipment, as terms of its details list (the owners' request of 2026-12-03, question 155, item 6):
 * what comes with its studios, what it reserved (complimentary or premium) and how many, and whether the premium
 * equipment is paid for. Nothing for a booking with neither.
 */
export function EquipmentDetails({ equipment }: { equipment: Appointment["equipment"] }) {
  const reserved = equipment.reserved.map((item) => {
    const count = item.quantity > 1 ? ` × ${item.quantity}` : "";
    const price = item.category === "complimentary" ? "complimentary" : item.totalCents !== null ? formatCents(item.totalCents) : "premium";
    return `${item.name}${count} (${price})`;
  });
  return (
    <>
      {equipment.included.length > 0 && (
        <>
          <dt>Included equipment</dt>
          <dd>{equipment.included.join(", ")}</dd>
        </>
      )}
      <dt>Reserved equipment</dt>
      <dd>
        {reserved.length === 0 ? "None" : reserved.join(", ")}
        {equipment.paid !== null && <> · {equipment.paid ? "Paid" : "Not paid yet: part of the balance due"}</>}
      </dd>
    </>
  );
}
