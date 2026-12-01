import type { BookingNote } from "@/server/booking-notes";
import { NOTE_MAX } from "@/server/booking-notes";
import { formatInstant } from "@/server/tz";
import { addNoteAction, deleteNoteAction, editNoteAction } from "./actions";

/**
 * The team's internal notes on an appointment (the owners' Website Fixes of 2026-11-30, item 8): each with who wrote
 * it and when, changed or deleted in place, and a box for a new one. A section of its own, apart from what the client
 * wrote. `back` is the page the forms return to (an address `backTo` in actions.ts lets through).
 */
export function InternalNotes({ bookingRef, notes, back }: { bookingRef: string; notes: BookingNote[]; back?: string }) {
  const hidden = (
    <>
      <input type="hidden" name="ref" value={bookingRef} />
      {back && <input type="hidden" name="back" value={back} />}
    </>
  );
  return (
    <section className="internal-notes" id="internal-notes" aria-labelledby="internal-notes-title">
      <h3 id="internal-notes-title">Internal notes</h3>
      <p className="internal-notes-help">For the team only: the client never sees them, in their account, emails or receipts.</p>
      {notes.length === 0 ? (
        <p className="internal-notes-none">No notes yet.</p>
      ) : (
        <ol className="internal-notes-list">
          {notes.map((note) => (
            <li key={note.id}>
              <p className="internal-note-body">{note.body}</p>
              <p className="internal-note-meta">
                {note.authorName} · {formatInstant(new Date(note.createdAt))}
                {note.editedAt && ` · edited by ${note.editedBy ?? "someone"}, ${formatInstant(new Date(note.editedAt))}`}
              </p>
              <details className="internal-note-edit">
                <summary>Edit or delete</summary>
                <form action={editNoteAction}>
                  {hidden}
                  <input type="hidden" name="noteId" value={note.id} />
                  <label className="form-label" htmlFor={`note-${note.id}`}>
                    The note
                  </label>
                  <textarea id={`note-${note.id}`} name="body" className="form-control" rows={3} maxLength={NOTE_MAX} defaultValue={note.body} required />
                  <button type="submit" className="btn btn-dark btn-small">
                    Save the note
                  </button>
                </form>
                <form action={deleteNoteAction}>
                  {hidden}
                  <input type="hidden" name="noteId" value={note.id} />
                  <button type="submit" className="btn btn-outline btn-small">
                    Delete the note
                  </button>
                </form>
              </details>
            </li>
          ))}
        </ol>
      )}
      <form action={addNoteAction} className="internal-note-new">
        {hidden}
        <label className="form-label" htmlFor={`new-note-${bookingRef}`}>
          Add a note
        </label>
        <textarea id={`new-note-${bookingRef}`} name="body" className="form-control" rows={2} maxLength={NOTE_MAX} required />
        <button type="submit" className="btn btn-dark btn-small">
          Add the note
        </button>
      </form>
    </section>
  );
}
