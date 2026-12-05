import type { AppliedCode } from "@/lib/booking-progress";
import type { Quote } from "@/lib/domain/pricing";
import type { Service } from "@/lib/domain/services";
import { durationLabel } from "@/lib/domain/time";

/**
 * "Have a code?" on the details step: the field and "Apply", or the code applied with "Remove"; under them, why a code
 * was refused, or that it was taken off because the email address changed (a code is tied to its address).
 */
export function CodeField({
  current,
  applied,
  member,
  price,
  duration,
  photography,
  service,
  input,
  checking,
  error,
  onInput,
  onApply,
  onRemove,
}: {
  /** The code applied, while the email address is still the one it was applied for; `applied` is it whatever the address. */
  current: AppliedCode | null;
  applied: AppliedCode | null;
  /** The membership's code, when its hours can pay for this booking. */
  member: AppliedCode | null;
  price: Quote | null;
  duration: number;
  photography: boolean;
  service: Service;
  /** What is typed in the field. */
  input: string;
  /** The server is being asked about the code. */
  checking: boolean;
  error: string;
  onInput: (text: string) => void;
  onApply: () => void;
  onRemove: () => void;
}) {
  return (
    <div className="price-summary">
      <label className="form-label" htmlFor="promo-code">
        Have a code?
      </label>
      {current ? (
        <div className="price-row">
          <span>
            Code <strong>{current.code}</strong> applied.
            {member && price && price.membershipMinutes < duration && (
              <>
                {" "}
                It has {durationLabel(member.membership!.minutesLeft)} left: the rest of the time is paid.
              </>
            )}
          </span>
          <button type="button" className="link-button" onClick={onRemove}>
            Remove
          </button>
        </div>
      ) : (
        <div className="code-row">
          <input
            id="promo-code"
            className="form-control"
            placeholder={photography ? (service === "photography" ? "Photography code" : "Session code") : "Discount, reward, credit or membership code"}
            autoCapitalize="characters"
            autoComplete="off"
            value={input}
            onChange={(event) => onInput(event.target.value)}
            // Enter does what "Apply" does: a code typed and entered is not left unchecked.
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              onApply();
            }}
          />
          <button
            type="button"
            className="btn btn-outline"
            onClick={onApply}
            disabled={checking || input.trim() === ""}
          >
            {checking ? "Checking…" : "Apply"}
          </button>
        </div>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {applied && !current && (
        <p className="field-error">The code was removed because the email address changed. Apply it again.</p>
      )}
    </div>
  );
}
