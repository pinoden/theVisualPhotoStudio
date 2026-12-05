import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { BookingSummary } from "@/components/BookingSummary";
import { getDb } from "@/db/client";
import { studios as studiosTable } from "@/db/schema";
import { appointmentLook } from "@/lib/domain/appointment-look";
import { LABEL_MEANING, LABEL_TEXT } from "@/lib/domain/labels";
import { isIsoDate } from "@/lib/domain/time";
import { getAppointment, moveOptions } from "@/server/appointments";
import { editOptions } from "@/server/edit-booking";
import { signedInPerson } from "@/server/in-person";
import { resolvePayments } from "@/server/payments";
import { requireStaff } from "@/server/session";
import { loadSettings } from "@/server/settings";
import { signedRecordOf } from "@/server/signed-record";
import { moneyKindOf } from "@/server/test-mode";
import { formatInstant, localDateOf } from "@/server/tz";
import { AdminFrame, AdminLoading } from "../../frame";
import { ChangeBooking } from "../ChangeBooking";
import { ChargesCard } from "../ChargesCard";
import { DetailsCard } from "../DetailsCard";
import { HistoryCard } from "../HistoryCard";
import { InternalNotes } from "../InternalNotes";
import { MoveToNewTime } from "../MoveToNewTime";
import { PaymentCard } from "../PaymentCard";
import { PetFeeCard } from "../PetFeeCard";
import { SignedAgreements } from "../SignedAgreements";
import { StatusButtons } from "../StatusButtons";

export const metadata: Metadata = { title: "Appointment", robots: { index: false } };

export default function AppointmentPage(props: PageProps<"/admin/appointments/[ref]">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <AppointmentDetails params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

/**
 * One appointment, for every level of the admin. `getAppointment` decides
 * what this viewer sees: an attendant gets "not found" for a day that is not
 * theirs, and nobody below an owner sees prices unless the owners allow it.
 * Each of its cards is a component of its own, in the folder above.
 */
async function AppointmentDetails({
  params,
  searchParams,
}: Pick<PageProps<"/admin/appointments/[ref]">, "params" | "searchParams">) {
  await connection();
  const { ref } = await params;
  const viewer = await requireStaff(`/admin/appointments/${encodeURIComponent(ref)}`);
  const db = await getDb();
  const now = new Date();
  const [appointment, settings] = await Promise.all([getAppointment(db, viewer, ref, now), loadSettings(db)]);
  if (!appointment) notFound();
  const query = await searchParams;
  // "Move to a new time" works in two steps: choose the date, then one of the times that are free on it.
  const moveDate = appointment.may.move && !appointment.moveBlocked && typeof query.move === "string" && isIsoDate(query.move) ? query.move : null;
  // An owner's form with every start of the day (question 79): `&anyTime=1` beside the date.
  const anyTime = viewer.role === "owner" && query.anyTime === "1";
  const moveTimes = moveDate ? await moveOptions(db, viewer, ref, moveDate, now, { anyTime }) : null;
  // An owner changes its studios, length, guests and add-ons (question 75); a booking that cannot be changed says why.
  const changing = await editOptions(db, viewer, ref, now);
  // "View Signed Agreements" (item 9): a pop-up over the page, `?agreements=1`.
  const page = `/admin/appointments/${encodeURIComponent(appointment.ref)}`;
  const signed = query.agreements === "1" ? await signedRecordOf(db, appointment.ref, appointment.studios, now) : null;
  const inPerson = signed ? await signedInPerson(db, appointment.ref) : [];

  // Its studio's or bundle's colour, as on the calendar (the owner's admin brief of 2026-11-22, item 2). Studio names are unique.
  const allStudios = await db.select({ id: studiosTable.id, slug: studiosTable.slug, name: studiosTable.name, color: studiosTable.color }).from(studiosTable);
  const look = appointmentLook(
    allStudios.filter((studio) => appointment.studios.includes(studio.name)),
    appointment.photography?.service ?? false,
  );
  // A booking of the other kind of money than this site's card processor moves: one a server in the other mode made.
  const processorName = resolvePayments().provider?.name ?? null;
  const otherMoney = processorName !== null && moneyKindOf(processorName) !== appointment.moneyKind ? appointment.moneyKind : null;

  return (
    <AdminFrame
      active={viewer.role === "owner" ? "/admin/bookings" : "/staff"}
      title={appointment.customerName}
      query={query}
      viewer={viewer}
      settings={settings}
    >
      {otherMoney && (
        <div className="admin-card">
          <h3>{otherMoney === "test" ? "Test booking" : "Real booking"}</h3>
          <p style={{ margin: 0 }}>
            {otherMoney === "test"
              ? "This is a test booking, so no real money was charged. It will be removed along with the rest of the test data. See the Overview for details."
              : "The site is in test mode, but this booking is real. Test mode shouldn't use a database with real bookings. See the Overview for details."}
          </p>
        </div>
      )}
      {appointment.endRequest && (
        <div className="admin-card" id="waiting-request">
          <h3>{appointment.endRequest.kind === "cancel" ? "Pending cancellation" : "Pending reschedule"}</h3>
          <p style={{ margin: 0 }}>
            On {formatInstant(new Date(appointment.endRequest.at))} the client asked to{" "}
            {appointment.endRequest.kind === "cancel" ? "cancel this booking" : "reschedule this booking"}, but the site couldn&rsquo;t yet
            tell whether its payment link was paid. The booking keeps its time until that&rsquo;s known. Then it&rsquo;s{" "}
            {appointment.endRequest.kind === "cancel" ? "canceled" : "released for a reschedule code"} under the terms in place when the
            client asked, and the client is emailed. The site checks automatically. To finish now, click &ldquo;Check whether it was
            paid&rdquo; under <a href="#payment-link">Payment link</a>, or look up the link in Square and close it there if it wasn&rsquo;t
            paid.
          </p>
        </div>
      )}
      <DetailsCard appointment={appointment} look={look} page={page} />

      <div className="admin-card">
        <InternalNotes bookingRef={appointment.ref} notes={appointment.internalNotes} />
      </div>

      {appointment.may.setLabels && (
        <div className="admin-card">
          <h3>Status</h3>
          <StatusButtons appointment={appointment} />
          <ul className="label-meanings">
            {appointment.labelChoices.map((choice) => (
              <li key={choice.key}>
                <strong>{LABEL_TEXT[choice.key]}:</strong> {LABEL_MEANING[choice.key]}
                {!choice.allowed && choice.key !== appointment.label && <em> {choice.why}</em>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {appointment.may.move && (
        <div className="admin-card" id="move">
          <h3>Reschedule</h3>
          <MoveToNewTime
            appointment={appointment}
            moveDate={moveDate}
            moveTimes={moveTimes}
            dateForm={{ action: `/admin/appointments/${appointment.ref}#move`, keep: {} }}
            back={null}
            today={localDateOf(now)}
            idPrefix="move"
            owner={viewer.role === "owner"}
            anyTime={anyTime}
          />
        </div>
      )}

      {changing && (
        <div className="admin-card" id="change">
          <h3>Edit booking</h3>
          {changing.editable ? <ChangeBooking bookingRef={appointment.ref} options={changing} /> : <p style={{ margin: 0 }}>{changing.why}</p>}
        </div>
      )}

      {appointment.money && (
        <div className="admin-card">
          <h3>Price</h3>
          <BookingSummary booking={appointment.money} />
        </div>
      )}

      {appointment.charges && (appointment.charges.canAdd || appointment.charges.lines.length > 0) && <ChargesCard appointment={appointment} charges={appointment.charges} />}

      {/* For whoever cannot see the booking's payments: the fact, without its amount (the owners' decision of 2026-11-27). */}
      {appointment.refundOwed && !appointment.payments && (
        <p className="refund-owed" role="status">
          <strong>A refund is owed to the client.</strong> They paid more than the booking now costs. The owners have been notified and
          will issue the refund.
        </p>
      )}

      {/* Also for an open link of a booking that ended with nothing paid: an owner may have to close it by hand. */}
      {appointment.payments && (appointment.payments.payments.length > 0 || appointment.payments.dueCents > 0 || appointment.payLink) && (
        <PaymentCard appointment={appointment} payments={appointment.payments} />
      )}

      {appointment.petFee && <PetFeeCard bookingRef={appointment.ref} petFee={appointment.petFee} />}

      <HistoryCard history={appointment.history} />
      {signed && (
        <SignedAgreements record={signed} inPerson={inPerson} closeHref={page} pdfHref={`${page}/agreements/pdf`} inPersonPdfHref={(id) => `${page}/in-person/${id}/pdf`} acceptedHref={(id) => `${page}/accepted/${id}`} />
      )}
    </AdminFrame>
  );
}
