import { LABEL_MEANING, LABEL_TEXT } from "@/lib/domain/labels";
import type { Appointment } from "@/server/appointments";
import { setLabelAction } from "./actions";

/**
 * The statuses a booking can be given by hand, each set with one press. In the calendar's pop-up (`dialog`) the page
 * comes back to the pop-up, and each button says when pointed at what it means, or why it cannot be chosen now: the
 * appointment's own page lists the meanings under the buttons instead.
 */
export function StatusButtons({ appointment, dialog }: { appointment: Pick<Appointment, "ref" | "label" | "labelChoices">; dialog?: { back: string } }) {
  return (
    <form action={setLabelAction} className={`label-buttons${dialog ? " appt-dialog-labels" : ""}`} aria-label={dialog ? "Status" : undefined}>
      <input type="hidden" name="ref" value={appointment.ref} />
      {dialog && <input type="hidden" name="back" value={dialog.back} />}
      {appointment.labelChoices.map((choice) => (
        <button
          key={choice.key}
          type="submit"
          name="label"
          value={choice.key}
          className={`btn btn-small status-choice status-${choice.key}${choice.key === appointment.label ? " current" : ""}`}
          disabled={!choice.allowed}
          aria-pressed={choice.key === appointment.label}
          title={dialog ? (choice.allowed || choice.key === appointment.label ? LABEL_MEANING[choice.key] : choice.why) : undefined}
        >
          {LABEL_TEXT[choice.key]}
        </button>
      ))}
    </form>
  );
}
