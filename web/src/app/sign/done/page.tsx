import type { Metadata } from "next";

export const metadata: Metadata = { title: "Thank You", robots: { index: false, follow: false } };

/**
 * Where the signing screen goes once the client has signed (the owners' Website Fixes of 2026-12-01, item 5: "Return to
 * a neutral confirmation screen after signing so the next client cannot see previous client information"): no name, no
 * booking, no way anywhere.
 */
export default function SignedPage() {
  return (
    <div className="kiosk">
      <div className="kiosk-card kiosk-done" role="status">
        <div className="confirmation-icon">✓</div>
        <h1>Thank you!</h1>
        <p>Your agreement is signed. Please hand the iPad back to the studio&rsquo;s team.</p>
      </div>
    </div>
  );
}
