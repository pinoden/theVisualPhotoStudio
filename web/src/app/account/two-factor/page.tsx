import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import QRCode from "qrcode";
import { TwoFactorForm } from "@/components/TwoFactorForm";
import { getDb } from "@/db/client";
import { twoFactorState } from "@/server/two-factor";
import { pendingSecondStep, safeNextPath } from "@/server/session";

export const metadata: Metadata = { title: "Two-Factor Sign-In", robots: { index: false } };

/**
 * The admin's second step (question 173): set the authenticator app up, once, with a QR code; afterwards type its code.
 * Only for someone who works in the admin and has not passed it in this session; anyone else goes on.
 */
export default function TwoFactorPage(props: PageProps<"/account/two-factor">) {
  return (
    <section className="section section-cream">
      <Suspense
        fallback={
          <div className="confirmation-card">
            <div className="spinner" />
          </div>
        }
      >
        <TwoFactor searchParams={props.searchParams} />
      </Suspense>
    </section>
  );
}

async function TwoFactor({ searchParams }: Pick<PageProps<"/account/two-factor">, "searchParams">) {
  await connection();
  const next = safeNextPath((await searchParams).next);
  const pending = await pendingSecondStep();
  if (!pending) redirect(next);
  const state = await twoFactorState(await getDb(), pending.user);
  // The QR code is drawn here, as an SVG of squares: the secret never leaves the site for another service.
  const qr = state.setup ? await QRCode.toString(state.setup.url, { type: "svg", margin: 1, errorCorrectionLevel: "M" }) : null;
  return <TwoFactorForm next={next} email={pending.user.email} setup={state.setup ? { secret: state.setup.secret, qrSvg: qr! } : null} />;
}
