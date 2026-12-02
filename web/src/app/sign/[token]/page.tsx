import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db/client";
import { signingScreen } from "@/server/in-person";
import { SigningForm } from "./SigningForm";

export const metadata: Metadata = {
  title: "Sign Agreement",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * The client's signing screen on the studio's iPad (the owners' Website Fixes of 2026-12-01, item 5): the agreement
 * and nothing else, covering the website's header and footer, with no way into the admin. The link is good for one
 * signature and for 30 minutes (src/server/in-person.ts).
 */
export default function SignPage(props: PageProps<"/sign/[token]">) {
  return (
    <div className="kiosk">
      <Suspense fallback={<div className="spinner" />}>
        <Screen params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function Screen({ params, searchParams }: Pick<PageProps<"/sign/[token]">, "params" | "searchParams">) {
  await connection();
  const [{ token }, query] = await Promise.all([params, searchParams]);
  const screen = await signingScreen(await getDb(), token, new Date());
  if (!screen) {
    return (
      <div className="kiosk-card kiosk-done">
        <h1>This signing link is no longer valid</h1>
        <p>Please hand the iPad back to the studio&rsquo;s team.</p>
      </div>
    );
  }
  const error = typeof query.error === "string" ? query.error : "";
  return (
    <div className="kiosk-card">
      <p className="section-eyebrow">The Visuals Photo Studio</p>
      <h1>Studio Agreement</h1>
      <p className="kiosk-what">
        {screen.what} · {screen.when}
      </p>
      {error && (
        <div className="flash flash-error" role="alert">
          {error}
        </div>
      )}
      <SigningForm token={token} screen={screen} />
    </div>
  );
}
