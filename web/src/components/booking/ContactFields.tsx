import { EMAIL_FIELD } from "@/lib/parse";

/** Who is booking, on the details step: their full name, email address and phone number, and their notes for the studio. */
export function ContactFields({
  name,
  email,
  phone,
  notes,
  onName,
  onEmail,
  onPhone,
  onNotes,
}: {
  name: string;
  email: string;
  phone: string;
  notes: string;
  onName: (text: string) => void;
  onEmail: (text: string) => void;
  onPhone: (text: string) => void;
  onNotes: (text: string) => void;
}) {
  return (
    <>
      <div className="form-grid">
        <div className="form-group">
          <label className="form-label" htmlFor="customer-name">
            Full name *
          </label>
          <input
            id="customer-name"
            className="form-control"
            autoComplete="name"
            maxLength={120}
            value={name}
            onChange={(event) => onName(event.target.value)}
          />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="customer-email">
            Email address *
          </label>
          <input
            id="customer-email"
            {...EMAIL_FIELD}
            className="form-control"
            autoComplete="email"
            value={email}
            onChange={(event) => onEmail(event.target.value)}
          />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="customer-phone">
            Phone number *
          </label>
          <input
            id="customer-phone"
            type="tel"
            className="form-control"
            autoComplete="tel"
            maxLength={40}
            value={phone}
            onChange={(event) => onPhone(event.target.value)}
          />
        </div>
      </div>
      <div className="form-group">
        <label className="form-label" htmlFor="customer-notes">
          Notes / studio items you would like to use
        </label>
        <textarea
          id="customer-notes"
          className="form-control"
          rows={3}
          maxLength={2000}
          value={notes}
          onChange={(event) => onNotes(event.target.value)}
        />
      </div>
    </>
  );
}
