import { LABEL_TEXT } from "@/lib/domain/labels";
import type { Appointment } from "@/server/appointments";
import { BY_CUSTOMER, BY_SYSTEM } from "@/server/history";
import { formatInstant } from "@/server/tz";

const WHO: Record<string, string> = { [BY_CUSTOMER]: "The customer", [BY_SYSTEM]: "The site" };

/** Everything that happened to a booking, oldest first: each change of its status, and what else was recorded, with who did it. */
export function HistoryCard({ history }: { history: Appointment["history"] }) {
  return (
    <div className="admin-card">
      <h3>History</h3>
      {history.length === 0 ? (
        <p style={{ marginBottom: 0 }}>No changes yet.</p>
      ) : (
        <div className="data-table-wrap">
          <table className="data-table history-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Change</th>
                <th>By</th>
              </tr>
            </thead>
            <tbody>
              {history.map((event, index) => (
                <tr key={index}>
                  <td style={{ whiteSpace: "nowrap" }}>{formatInstant(new Date(event.at))}</td>
                  <td>
                    {/* A line with the same label on both sides records something else that happened: its note says what. */}
                    {event.from === "new" ? "Booked" : event.from === event.to ? event.note : `${LABEL_TEXT[event.from]} → ${LABEL_TEXT[event.to]}`}
                    {event.note && event.from !== event.to && <div style={{ fontSize: ".8rem" }}>{event.note}</div>}
                  </td>
                  <td>{WHO[event.actor] ?? event.actor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
