import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ChoosePictures } from "@/components/media/PictureChooser";
import { getDb } from "@/db/client";
import { SETUP_LIMITS, setupDaysText, setupsByState, setupState, type Setup } from "@/lib/domain/setups";
import { studioToday } from "@/lib/domain/time";
import { loadCatalog, type CatalogStudio } from "@/server/catalog";
import { loadPictures, type Picture } from "@/server/media";
import { requireOwner } from "@/server/session";
import { listSetups } from "@/server/setups";
import { AdminFrame, AdminLoading } from "../frame";
import {
  addSetupPhotosAction,
  deleteSetupAction,
  moveSetupPhotoEarlierAction,
  moveSetupPhotoLaterAction,
  removeSetupPhotoAction,
  saveSetupAction,
} from "./actions";

export const metadata: Metadata = { title: "Seasonal setups", robots: { index: false } };

export default function SetupsPage(props: PageProps<"/admin/setups">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <Setups searchParams={props.searchParams} />
    </Suspense>
  );
}

const STATE_WORDS = { current: "In the studio now", upcoming: "Coming", past: "Past" } as const;

/**
 * Admin → Seasonal setups (the owner, 2026-11-28: "On the old website, we have "decor setup", we don't have that on
 * the new one, please add"; question 101). Each setup: its name, studio, days, what it is and its pictures. The Styled
 * Setups page shows them, current, upcoming and past by their days, and the booking screen tells a client who books a
 * studio on a day with one in it.
 */
async function Setups({ searchParams }: Pick<PageProps<"/admin/setups">, "searchParams">) {
  await connection();
  await requireOwner("/admin/setups");
  const db = await getDb();
  const [catalog, setups] = await Promise.all([loadCatalog(db), listSetups(db)]);
  const pictures = await loadPictures(
    db,
    setups.flatMap((setup) => setup.photos),
  );
  const today = studioToday();
  const by = setupsByState(setups, today);
  const ordered = [...by.current, ...by.upcoming, ...by.past];
  return (
    <AdminFrame active="/admin/setups" title="Seasonal setups" query={await searchParams}>
      <div className="admin-card">
        <p style={{ fontSize: ".9rem", marginBottom: 0 }}>
          The decor installations of a season in a studio, included with its rental. The{" "}
          <Link href="/styled-setups">Styled Setups</Link> page shows them as current, upcoming or past by their days, each with its pictures and a
          button that books its studio, and the booking screen tells a client who books that studio on one of those days. A change shows at once.
        </p>
      </div>
      <div className="admin-card" id="new-setup">
        <h3>Add a setup</h3>
        <form action={saveSetupAction}>
          <SetupFields id="new" studios={catalog.studios} />
          <button type="submit" className="btn btn-dark btn-small">
            Add the setup
          </button>
        </form>
      </div>
      {ordered.length === 0 && (
        <div className="admin-card">
          <p>No setup yet.</p>
        </div>
      )}
      {ordered.map((setup) => (
        <SetupCard key={setup.id} setup={setup} studios={catalog.studios} pictures={pictures} state={STATE_WORDS[setupState(setup, today)]} />
      ))}
    </AdminFrame>
  );
}

function SetupCard({ setup, studios, pictures, state }: { setup: Setup; studios: CatalogStudio[]; pictures: Map<string, Picture>; state: string }) {
  const photos = setup.photos.flatMap((id) => pictures.get(id) ?? []);
  const last = photos.length - 1;
  const studio = studios.find((entry) => entry.id === setup.studioId);
  const hidden = { setupId: setup.id, slug: setup.slug };
  return (
    <div className="admin-card" id={`setup-${setup.slug}`}>
      <h3>
        {setup.name} · {studio?.name ?? "A studio taken off"}
      </h3>
      <p style={{ fontSize: ".875rem" }}>
        {state}: {setupDaysText(setup)}. On the website at <Link href={`/styled-setups#${setup.slug}`}>/styled-setups#{setup.slug}</Link>.
      </p>
      <h4>Pictures</h4>
      {photos.length === 0 ? (
        <p style={{ fontSize: ".875rem" }}>None yet. The first is the largest on the page, and the only one once the setup is past.</p>
      ) : (
        <ol className="media-ordered">
          {photos.map((photo, index) => (
            <li key={photo.id}>
              <Image src={photo.url} width={photo.width} height={photo.height} alt={photo.alt} sizes="160px" />
              <span className="media-facts">{photo.alt}</span>
              <span className="editor-row-buttons">
                <form action={moveSetupPhotoEarlierAction}>
                  <PhotoFields hidden={hidden} mediaId={photo.id} />
                  <button type="submit" className="btn btn-outline btn-small" disabled={index === 0} aria-label={`Move picture ${index + 1} of ${setup.name} earlier`}>
                    ↑
                  </button>
                </form>
                <form action={moveSetupPhotoLaterAction}>
                  <PhotoFields hidden={hidden} mediaId={photo.id} />
                  <button type="submit" className="btn btn-outline btn-small" disabled={index === last} aria-label={`Move picture ${index + 1} of ${setup.name} later`}>
                    ↓
                  </button>
                </form>
                <form action={removeSetupPhotoAction}>
                  <PhotoFields hidden={hidden} mediaId={photo.id} />
                  <button type="submit" className="btn btn-outline btn-small" aria-label={`Take off picture ${index + 1} of ${setup.name}`}>
                    Take off
                  </button>
                </form>
              </span>
            </li>
          ))}
        </ol>
      )}
      {photos.length < SETUP_LIMITS.photos && <ChoosePictures label={`Add pictures of ${setup.name}`} action={addSetupPhotosAction} fields={hidden} />}
      <details className="prop-edit">
        <summary>Edit {setup.name}</summary>
        <form action={saveSetupAction}>
          <input type="hidden" name="setupId" value={setup.id} />
          <SetupFields id={setup.slug} setup={setup} studios={studios} />
          <button type="submit" className="btn btn-dark btn-small">
            Save {setup.name}
          </button>
        </form>
      </details>
      <form action={deleteSetupAction}>
        <input type="hidden" name="setupId" value={setup.id} />
        <button type="submit" className="btn btn-outline btn-small">
          Delete {setup.name} ({studio?.name ?? "a studio"})
        </button>
      </form>
    </div>
  );
}

function PhotoFields({ hidden, mediaId }: { hidden: { setupId: string; slug: string }; mediaId: string }) {
  return (
    <>
      <input type="hidden" name="setupId" value={hidden.setupId} />
      <input type="hidden" name="slug" value={hidden.slug} />
      <input type="hidden" name="mediaId" value={mediaId} />
    </>
  );
}

/** The fields of one setup. `id` keeps the field ids on the page apart: the setup's address, or "new". */
function SetupFields({ id, setup, studios }: { id: string; setup?: Setup; studios: CatalogStudio[] }) {
  const field = (name: string) => `setup-${id}-${name}`;
  return (
    <>
      <div className="admin-form-row">
        <div className="form-group" style={{ flex: "2 1 14rem" }}>
          <label className="form-label" htmlFor={field("name")}>
            Name
          </label>
          <input id={field("name")} name="name" className="form-control" maxLength={SETUP_LIMITS.name} defaultValue={setup?.name ?? ""} placeholder="Christmas 2026" required />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor={field("studio")}>
            Studio
          </label>
          <select id={field("studio")} name="studioId" className="form-control" defaultValue={setup?.studioId ?? studios[0]?.id} required>
            {studios.map((studio) => (
              <option key={studio.id} value={studio.id}>
                {studio.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor={field("from")}>
            First day
          </label>
          <input id={field("from")} name="startsOn" type="date" className="form-control" defaultValue={setup?.startsOn ?? ""} required />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor={field("to")}>
            Last day
          </label>
          <input id={field("to")} name="endsOn" type="date" className="form-control" defaultValue={setup?.endsOn ?? ""} required />
        </div>
      </div>
      <div className="form-group">
        <label className="form-label" htmlFor={field("description")}>
          Description
        </label>
        <textarea id={field("description")} name="description" className="form-control" rows={3} maxLength={SETUP_LIMITS.description} defaultValue={setup?.description ?? ""} />
        <p className="avail-hint">A blank line starts a new paragraph.</p>
      </div>
      <div className="form-group">
        <label className="form-label" htmlFor={field("highlights")}>
          Highlights (one a line, up to {SETUP_LIMITS.highlights})
        </label>
        <textarea id={field("highlights")} name="highlights" className="form-control" rows={3} defaultValue={setup?.highlights.join("\n") ?? ""} />
      </div>
      <div className="form-group">
        <label style={{ display: "block", fontSize: ".9rem" }}>
          <input type="checkbox" name="fixed" defaultChecked={setup?.fixed ?? true} /> Fixed in the room: it cannot be moved during a booking
        </label>
      </div>
    </>
  );
}
