/**
 * A booking's reference: "VS-" and six capital letters or digits ("VS-7K2M9Q"). Made in src/server/bookings.ts
 * (`newRef`). Whatever reads one from an address or a form checks it here first, so that no query and no path is ever
 * built from other text.
 */
export function isBookingRef(value: string): boolean {
  return /^VS-[0-9A-Z]{6}$/.test(value);
}

/** The appointment's page in the admin, or `otherwise` when `ref` is not a booking's reference. */
export function appointmentPath(ref: string, otherwise: string): string {
  return isBookingRef(ref) ? `/admin/appointments/${ref}` : otherwise;
}
