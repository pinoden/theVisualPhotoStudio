import type { MoneySettingKey, NumberSettingKey } from "@/server/settings";

/** A whole number of the Settings page, or an amount of money (`money`), typed in dollars and kept in cents. */
export type SettingField = ({ key: NumberSettingKey; label: string; help: string; money?: undefined } | { key: MoneySettingKey; label: string; help: string; money: true }) & {
  /** In "Cancelling and rescheduling": the part of the card it is in. */
  part?: "cancel" | "reschedule";
};

/** The numbers of the Settings page, in its groups, with the words the page shows for each. */
export const SETTING_GROUPS: { title: string; fields: SettingField[] }[] = [
  {
    title: "Booking",
    fields: [
      { key: "minLeadHours", label: "Minimum notice (hours)", help: "How far ahead a booking must be made." },
      { key: "maxAdvanceDays", label: "Booking horizon (days)", help: "How far ahead the calendar is open." },
      { key: "photoMinLeadHours", label: "Minimum notice for photography (hours)", help: "336 is two weeks. A session with the photographer cannot be booked closer than this." },
      { key: "contentNoticeBusinessDays", label: "Minimum notice for content creation (business days)", help: "Monday to Friday, counted from tomorrow: 3 booked on a Monday makes Thursday the first day; on a Friday or at the weekend, Wednesday." },
      { key: "slotIncrementMinutes", label: "Start times every (minutes)", help: "15 offers 9:00, 9:15, 9:30 and so on." },
      { key: "holdMinutes", label: "Hold while paying (minutes)", help: "How long a slot is kept for a customer at checkout." },
      {
        key: "reminderHours",
        label: "Reminder email (hours before the start)",
        help: "0 sends none. A booking made closer to its start than this gets none: its confirmation was just sent.",
      },
      {
        key: "twoStudioGuestLimit",
        label: "Most guests for two studios together",
        help: "Every guest counts, those included and the extra ones. Each studio's included and extra guests are set under Studios.",
      },
      { key: "threeStudioGuestLimit", label: "Most guests for all three studios", help: "Every guest counts, those included and the extra ones." },
    ],
  },
  // In plain words, each explanation about its own setting and in the order of the page: cancelling first, then
  // rescheduling, each part's switches right under its numbers (the owners' Website Fixes of 2026-11-30, item 19).
  // `part` says which. What the settings do is unchanged.
  {
    title: "Cancelling and rescheduling",
    fields: [
      {
        key: "refundWindowHours",
        label: "Refund window (hours before start)",
        help: "A studio rental cancelled at least this long before its start is refunded to the card automatically. 168 is 7 days.",
        part: "cancel",
      },
      {
        key: "photoRefundWindowHours",
        label: "Refund window for photography and content creation (hours before start)",
        help: "The same for a session with a photographer or a content creator. 336 is 14 days.",
        part: "cancel",
      },
      { key: "refundFeePercent", label: "Processing fee kept (%)", help: "Kept from every automatic refund. 0 refunds in full.", part: "cancel" },
      {
        key: "cancelCodeUntilHours",
        label: "Credit code for a late cancellation until (hours before start)",
        help: "Cancelled after the refund window but at least this long before the start: what was paid becomes a credit code, if the switch below is on. Later: nothing back. 48 is 2 days.",
        part: "cancel",
      },
      {
        key: "rescheduleCutoffHours",
        label: "Reschedule cut-off (hours before start)",
        help: "Clients can move a booking online until this long before its start. After that, they contact the studio. 48 is 2 days.",
        part: "reschedule",
      },
      {
        key: "maxReschedules",
        label: "Free reschedules per booking",
        help: "How many times a client can move one booking online, for free. 0 turns online moves off.",
        part: "reschedule",
      },
      {
        key: "rescheduleFeeCents",
        label: "Fee for each further reschedule ($)",
        help: "Once the free moves are used, only the studio moves the booking, and this fee is added to what the client owes. 0: no fee.",
        money: true,
        part: "reschedule",
      },
      {
        key: "creditValidDays",
        label: "Reschedule code valid for (days)",
        help: "A client moves a booking by releasing it for a code worth what they paid, then booking a new time with it. That code, and a late cancellation's credit code, can be used for this many days.",
        part: "reschedule",
      },
    ],
  },
  {
    title: "Loyalty: a free hour for regular visitors",
    fields: [
      { key: "loyaltyVisits", label: "Visits that earn a free hour", help: "Counted on separate days. A visit made with a free hour does not count." },
      { key: "loyaltyValidDays", label: "Free hour valid for (days)", help: "" },
      { key: "loyaltyDelayMinutes", label: "A visit counts after (minutes)", help: "Time after the visit ends, so staff can mark a no-show first. 30 is half an hour; 120, two hours." },
    ],
  },
  {
    title: "Memberships",
    fields: [
      {
        key: "memberReturnHours",
        label: "Membership hours given back (hours before start)",
        help: "48 is two days. A booking made with membership hours and cancelled at least this long before it starts gives its hours back.",
      },
    ],
  },
  {
    title: "Records",
    fields: [
      {
        key: "retentionYears",
        label: "Keep email copies and sign-in records for (years)",
        help: "Copies of the emails the site sent, its sign-in codes, ended sign-ins and the log of who opened a customer's page. Older ones are deleted once a day. Bookings, payments and clients are kept.",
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
