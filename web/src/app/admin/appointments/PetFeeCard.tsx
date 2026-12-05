import Link from "next/link";
import { formatCents } from "@/lib/domain/pricing";
import type { Appointment } from "@/server/appointments";

/** The pet fee on a booking: returned as studio credit already, or how an owner returns it under Codes. For the owners. */
export function PetFeeCard({ bookingRef, petFee }: { bookingRef: string; petFee: NonNullable<Appointment["petFee"]> }) {
  return (
    <div className="admin-card" id="pet-fee">
      <h3>Pet fee</h3>
      {petFee.creditCode ? (
        <p style={{ marginBottom: 0 }}>
          {petFee.returnedCents < petFee.cents
            ? `${formatCents(petFee.returnedCents)} of the ${formatCents(petFee.cents)} pet fee was returned as studio credit, code `
            : `The ${formatCents(petFee.cents)} pet fee was returned as studio credit, code `}
          <strong>{petFee.creditCode}</strong>.
        </p>
      ) : (
        <>
          <p>
            Pet fee: {formatCents(petFee.cents)}. It isn&rsquo;t refundable to a card. If the pet didn&rsquo;t
            come, an owner can return it as studio credit under Codes.
          </p>
          {petFee.canReturn ? (
            <Link className="btn btn-outline btn-small" href={`/admin/codes?booking=${bookingRef}#pet-fee-credit`}>
              Go to Codes
            </Link>
          ) : (
            <p className="field-error" style={{ marginBottom: 0 }}>
              {petFee.why}
            </p>
          )}
        </>
      )}
    </div>
  );
}
