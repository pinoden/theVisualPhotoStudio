import type { UIEvent } from "react";
import type { QuestionKind } from "@/lib/booking-form-keys";

/** A question of the intake form, as the booking page asks it (`/api/checkout-forms`). */
export interface FormQuestion {
  id: string;
  label: string;
  help: string;
  kind: QuestionKind;
  options: string[];
  required: boolean;
}

/** An agreement beside the studio policies, as published (`/api/checkout-forms`). */
export interface FormAgreement {
  versionId: string;
  number: number;
  title: string;
  body: string;
}

/**
 * The policies step (the owner's brief of 2026-11-22, item 6), once the booking's form is read: the intake questions,
 * the studio policies and the agreements in a box that is read to its end, the statements the client initials (the
 * owner, 2026-11-27), and the agreement, which can be ticked once the box is read. What the client answered is the
 * booking screen's: this draws it and says what changed.
 */
export function PoliciesForm({
  forms,
  policies,
  answers,
  statements,
  initials,
  isInitialed,
  terms,
  readToEnd,
  onAnswer,
  onInitial,
  onTerms,
  onReadToEnd,
}: {
  forms: { questions: FormQuestion[]; agreements: FormAgreement[] };
  /** The website's Policies page as published, as HTML cleaned as the page's own. */
  policies: { html: string } | null;
  /** The client's answers, by question. */
  answers: Record<string, string | boolean>;
  /** The statements of the form that are initialed, apart from its questions. */
  statements: FormQuestion[];
  /** The client's initials, from the full name they gave, or "". */
  initials: string;
  isInitialed: (statement: FormQuestion) => boolean;
  terms: boolean;
  readToEnd: boolean;
  onAnswer: (questionId: string, value: string | boolean) => void;
  onInitial: (statement: FormQuestion, initialed: boolean) => void;
  onTerms: (agreed: boolean) => void;
  onReadToEnd: () => void;
}) {
  /** Whether the policies box is read to its end, or so short that there is nothing to scroll. */
  function noticeEnd(box: HTMLDivElement | null) {
    if (box && box.scrollTop + box.clientHeight >= box.scrollHeight - 4) onReadToEnd();
  }
  return (
    <>
    {forms.questions.length > statements.length && (
      <fieldset className="intake-form">
        <legend>A few questions</legend>
        {forms.questions.filter((question) => question.kind !== "initials").map((question) => (
          <IntakeField
            key={question.id}
            question={question}
            value={answers[question.id]}
            onChange={(value) => onAnswer(question.id, value)}
          />
        ))}
      </fieldset>
    )}
    <p className="text-muted" style={{ marginBottom: ".5rem" }}>
      Please read the studio policies and booking terms to the end.
    </p>
    <div
      className="policies-box"
      ref={noticeEnd}
      onScroll={(event: UIEvent<HTMLDivElement>) => noticeEnd(event.currentTarget)}
      tabIndex={0}
      role="region"
      aria-label="Studio policies and booking terms"
    >
      {policies && <div className="rich-text" dangerouslySetInnerHTML={{ __html: policies.html }} />}
      {forms.agreements.map((agreement) => (
        <section key={agreement.versionId} className="policies-agreement">
          <h4>{agreement.title}</h4>
          {agreement.body.split(/\n{2,}/).map((paragraph, index) => (
            <p key={index}>{paragraph}</p>
          ))}
        </section>
      ))}
    </div>
    {statements.length > 0 && (
      <fieldset className="initials-form">
        <legend>Please add your initials</legend>
        <p className="initials-hint">
          One click beside each statement adds your initials{initials && <>, <strong>{initials}</strong></>}, taken from the full name you gave.
        </p>
        {statements.map((statement) => {
          const done = isInitialed(statement);
          return (
            <label key={statement.id} className={`initials-item${done ? " initialed" : ""}`}>
              <input
                type="checkbox"
                checked={done}
                onChange={(event) => onInitial(statement, event.target.checked)}
              />
              {/* The box is the tick box as it looks: what it says is the box's own state. */}
              <span className="initials-box" aria-hidden="true">
                {done ? initials : "Initial"}
              </span>
              <span>
                {statement.label}
                {statement.help && <span className="intake-help">{statement.help}</span>}
              </span>
            </label>
          );
        })}
      </fieldset>
    )}
    <label className={`policies-agree${readToEnd ? "" : " policies-agree-locked"}`}>
      <input
        type="checkbox"
        checked={terms}
        disabled={!readToEnd}
        onChange={(event) => onTerms(event.target.checked)}
      />
      <span>I have read and agree to The Visuals Photo Studio&rsquo;s policies and booking terms.</span>
    </label>
    {!readToEnd && <p className="policies-hint">Scroll to the end of the policies to agree.</p>}
    </>
  );
}

/** One question of the intake form, as its kind asks it. */
function IntakeField({ question, value, onChange }: { question: FormQuestion; value: string | boolean | undefined; onChange: (value: string | boolean) => void }) {
  const id = `intake-${question.id}`;
  const label = (
    <>
      {question.label}
      {question.required && " *"}
    </>
  );
  const help = question.help ? <span className="intake-help">{question.help}</span> : null;
  if (question.kind === "checkbox") {
    return (
      <label className="intake-check">
        <input type="checkbox" checked={value === true} onChange={(event) => onChange(event.target.checked)} />
        <span>
          {label}
          {help}
        </span>
      </label>
    );
  }
  if (question.kind === "choice") {
    return (
      <fieldset className="intake-choice">
        <legend>{label}</legend>
        {help}
        {question.options.map((option) => (
          <label key={option} className="intake-option">
            <input type="radio" name={id} value={option} checked={value === option} onChange={() => onChange(option)} /> {option}
          </label>
        ))}
      </fieldset>
    );
  }
  return (
    <div className="form-group">
      <label className="form-label" htmlFor={id}>
        {label}
      </label>
      {help}
      {question.kind === "dropdown" ? (
        <select id={id} className="form-control" value={typeof value === "string" ? value : ""} onChange={(event) => onChange(event.target.value)}>
          <option value="">Choose…</option>
          {question.options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : (
        <textarea id={id} className="form-control" rows={2} maxLength={1000} value={typeof value === "string" ? value : ""} onChange={(event) => onChange(event.target.value)} />
      )}
    </div>
  );
}
