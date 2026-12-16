import type { MoneySettingKey, NumberSettingKey } from "@/server/settings";

/** A whole number of the Settings page, or an amount of money (`money`), typed in dollars and kept in cents. */
export type SettingField = ({ key: NumberSettingKey; label: string; help: string; money?: undefined } | { key: MoneySettingKey; label: string; help: string; money: true }) & {
  /** In "Cancelling and rescheduling": the part of the card it is in. */
  part?: "cancel" | "reschedule";
};

/** The numbers of the Settings page, in its groups, with the words the page shows for each. */
export const SETTING_GROUPS: { title: string; fields: SettingField[] }[] = [
  // The admin's wording in plain American English (the owners, 2026-12-02, question 154). What the settings do is unchanged.
  {
    title: "Booking",
    fields: [
      { key: "minLeadHours", label: "Minimum notice (hours)", help: "How far in advance a client must book." },
      { key: "maxAdvanceDays", label: "Book up to (days ahead)", help: "How far into the future clients can book." },
      { key: "photoMinLeadHours", label: "Minimum notice for photography (hours)", help: "How far in advance a photography session must be booked. 336 hours = 2 weeks." },
      {
        key: "contentNoticeBusinessDays",
        label: "Minimum notice for content creation (business days)",
        help: "Counts Monday to Friday, starting tomorrow. Example: with 3, a session booked on Monday can be on Thursday or later.",
      },
      { key: "slotIncrementMinutes", label: "Start time interval (minutes)", help: "With 15, clients can start at 9:00, 9:15, 9:30, and so on." },
      { key: "holdMinutes", label: "Checkout hold (minutes)", help: "How long a time slot is held for a client while they pay." },
      {
        key: "reminderHours",
        label: "Reminder email (hours before)",
        help: "Set to 0 to turn reminders off. A booking made less than this many hours ahead gets no reminder.",
      },
      {
        key: "twoStudioGuestLimit",
        label: "Max guests, two studios",
        help: "Counts all guests, including extra guests. Each studio's own guest limits are under Studios.",
      },
      { key: "threeStudioGuestLimit", label: "Max guests, all three studios", help: "Counts all guests, including extra guests." },
      {
        key: "equipmentTurnaroundMinutes",
        label: "Equipment turnaround (minutes)",
        help: "Kept free before and after each reservation of complimentary or premium equipment (not props), to move it between studios and get it ready.",
      },
    ],
  },
  // Cancellations first, then rescheduling, each part's switches right under its numbers (the owners' Website Fixes of
  // 2026-11-30, item 19). `part` says which.
  {
    title: "Cancellations and rescheduling",
    fields: [
      {
        key: "refundWindowHours",
        label: "Full refund window (hours)",
        help: "A studio rental canceled at least this many hours before it starts is refunded to the card automatically. 168 hours = 7 days.",
        part: "cancel",
      },
      {
        key: "photoRefundWindowHours",
        label: "Full refund window, photography and content creation (hours)",
        help: "The same, for photography and content creation sessions. 336 hours = 14 days.",
        part: "cancel",
      },
      { key: "refundFeePercent", label: "Processing fee (%)", help: "Kept from each automatic refund. Set to 0 to refund in full.", part: "cancel" },
      {
        key: "cancelCodeUntilHours",
        label: "Late cancellation credit (hours)",
        help: "A booking canceled after the refund window, but at least this many hours before it starts, gets its payment back as credit (if turned on below). Later cancellations get nothing back. 48 hours = 2 days.",
        part: "cancel",
      },
      {
        key: "rescheduleCutoffHours",
        label: "Online rescheduling cutoff (hours)",
        help: "Clients can reschedule online up to this many hours before the start. After that, they need to contact the studio. 48 hours = 2 days.",
        part: "reschedule",
      },
      {
        key: "maxReschedules",
        label: "Free reschedules per booking",
        help: "How many times a client can reschedule a booking online for free. Set to 0 to turn off online rescheduling.",
        part: "reschedule",
      },
      {
        key: "rescheduleFeeCents",
        label: "Fee for each extra reschedule ($)",
        help: "After the free reschedules are used, only staff can reschedule, and this fee is added to the balance. Set to 0 for no fee.",
        money: true,
        part: "reschedule",
      },
      {
        key: "creditValidDays",
        label: "Reschedule and credit codes expire after (days)",
        help: "To reschedule, a client releases their booking for a code worth what they paid, then books a new time with it. Applies to that code and to late cancellation credit.",
        part: "reschedule",
      },
    ],
  },
  {
    title: "Loyalty program",
    fields: [
      { key: "loyaltyVisits", label: "Visits for a free hour", help: "Only one visit per day counts. Visits booked with a free hour don't count." },
      { key: "loyaltyOldProgramVisits", label: "Visits for the old program's reward", help: "For clients finishing the old program: one free hour at this many visits, then the number above." },
      { key: "loyaltyValidDays", label: "Free hour expires after (days)", help: "" },
      { key: "loyaltyDelayMinutes", label: "Count a visit after (minutes)", help: "Minutes after the visit ends, so staff have time to mark a no-show. 30 = half an hour." },
    ],
  },
  {
    title: "Memberships",
    fields: [
      {
        key: "memberReturnHours",
        label: "Return membership hours if canceled (hours before)",
        help: "A booking made with membership hours and canceled at least this many hours before it starts gets its hours back. 48 hours = 2 days.",
      },
    ],
  },
  {
    title: "Records",
    fields: [
      {
        key: "retentionYears",
        label: "Keep email and sign-in history (years)",
        help: "Copies of sent emails, sign-in codes and sessions, and the log of who viewed client details. Older entries are deleted daily. Bookings, payments and clients are always kept.",
      },
    ],
  },
];

/** What the Settings page calls a number, for a message about it. */
export function settingLabel(key: NumberSettingKey | MoneySettingKey): string {
  for (const group of SETTING_GROUPS) {
    const field = group.fields.find((entry) => entry.key === key);
    if (field) return field.label;
  }
  return key;
}
