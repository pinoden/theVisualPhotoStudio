"use client";

import Image from "next/image";
import { useId, useState, useTransition, type DragEvent } from "react";
import { ChoosePictures } from "@/components/media/PictureChooser";
import { PICTURE_TYPES, uploadPicture } from "@/components/media/upload";
import {
  addStudioPhotosAction,
  makeStudioCoverAction,
  moveStudioPhotoEarlierAction,
  moveStudioPhotoLaterAction,
  publishStudioUploadsAction,
  removeStudioPhotoAction,
  reorderStudioPhotosAction,
  replaceStudioPhotoAction,
} from "../actions";

export interface ManagedPhoto {
  id: string;
  url: string;
  width: number;
  height: number;
  alt: string;
}

/**
 * A studio's photos, for the owners (the owners' Website Fixes of 2026-11-30, item 13: "Upload multiple images at
 * once. Delete and replace existing images. Reorder images using drag and drop. Select a main cover image for each
 * studio. Preview images before publishing."). The first photo is the cover, on the studio's card and first on its
 * page. A photo is dragged to its place, or moved with its arrows (the way for a keyboard); "Make cover" puts it first;
 * "Replace" puts another picture of the library in its place; "Take off" removes it from the studio (it stays in the
 * library). The page gives it a `key` of its photos, so that the order the server sends after a change starts it
 * afresh. New photos are chosen from the device, shown here with a box for what each shows, and published together;
 * or chosen from the library.
 */
export function StudioPhotoManager({ studioId, studioName, photos, limit }: { studioId: string; studioName: string; photos: ManagedPhoto[]; limit: number }) {
  const [order, setOrder] = useState(photos);
  const [dragged, setDragged] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [saving, startSaving] = useTransition();
  const last = order.length - 1;

  const drop = (to: number) => {
    if (dragged === null || dragged === to) return;
    const next = [...order];
    const [moved] = next.splice(dragged, 1);
    next.splice(to, 0, moved);
    setOrder(next);
    setDragged(null);
    setOver(null);
    const data = new FormData();
    data.set("studioId", studioId);
    data.set("order", next.map((photo) => photo.id).join(","));
    startSaving(() => reorderStudioPhotosAction(data));
  };

  return (
    <>
      {order.length > 0 && (
        <ol className={`studio-photo-grid${saving ? " saving" : ""}`} aria-label={`Photos of ${studioName}, the cover first`}>
          {order.map((photo, index) => (
            <li
              key={photo.id}
              draggable
              className={`${index === dragged ? "dragged" : ""}${index === over ? " over" : ""}`}
              onDragStart={(event: DragEvent) => {
                setDragged(index);
                event.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(event) => {
                event.preventDefault();
                setOver(index);
              }}
              onDragLeave={() => setOver((now) => (now === index ? null : now))}
              onDrop={(event) => {
                event.preventDefault();
                drop(index);
              }}
              onDragEnd={() => {
                setDragged(null);
                setOver(null);
              }}
            >
              <div className="studio-photo-frame">
                <Image src={photo.url} width={photo.width} height={photo.height} alt={photo.alt} sizes="200px" draggable={false} />
                {index === 0 && <span className="studio-photo-cover">Cover</span>}
              </div>
              <span className="media-facts">{photo.alt}</span>
              <span className="editor-row-buttons">
                <form action={moveStudioPhotoEarlierAction}>
                  <input type="hidden" name="studioId" value={studioId} />
                  <input type="hidden" name="mediaId" value={photo.id} />
                  <button type="submit" className="btn btn-outline btn-small" disabled={index === 0} aria-label={`Move photo ${index + 1} of ${studioName} earlier`}>
                    ↑
                  </button>
                </form>
                <form action={moveStudioPhotoLaterAction}>
                  <input type="hidden" name="studioId" value={studioId} />
                  <input type="hidden" name="mediaId" value={photo.id} />
                  <button type="submit" className="btn btn-outline btn-small" disabled={index === last} aria-label={`Move photo ${index + 1} of ${studioName} later`}>
                    ↓
                  </button>
                </form>
                {index > 0 && (
                  <form action={makeStudioCoverAction}>
                    <input type="hidden" name="studioId" value={studioId} />
                    <input type="hidden" name="mediaId" value={photo.id} />
                    <button type="submit" className="btn btn-outline btn-small" aria-label={`Make cover: photo ${index + 1} of ${studioName}`}>
                      Make cover
                    </button>
                  </form>
                )}
                <ChoosePictures label={`Replace photo ${index + 1}`} action={replaceStudioPhotoAction} fields={{ studioId, mediaId: photo.id }} multiple={false} />
                <form action={removeStudioPhotoAction}>
                  <input type="hidden" name="studioId" value={studioId} />
                  <input type="hidden" name="mediaId" value={photo.id} />
                  <button type="submit" className="btn btn-outline btn-small" aria-label={`Remove photo ${index + 1} of ${studioName}`}>
                    Remove
                  </button>
                </form>
              </span>
            </li>
          ))}
        </ol>
      )}
      {order.length < limit && (
        <div className="studio-photo-add">
          <StudioUploader studioId={studioId} studioName={studioName} room={limit - order.length} />
          <ChoosePictures label={`Add photos of ${studioName} from the library`} action={addStudioPhotosAction} fields={{ studioId }} />
        </div>
      )}
    </>
  );
}

interface Chosen {
  file: File;
  preview: string;
  alt: string;
}

/**
 * New photos from the device: shown first, each with a box for what it shows, then published together (item 13:
 * "Preview images before publishing"). Each goes into the media library as it is published.
 */
function StudioUploader({ studioId, studioName, room }: { studioId: string; studioName: string; room: number }) {
  const input = useId();
  const [chosen, setChosen] = useState<Chosen[]>([]);
  const [problem, setProblem] = useState("");
  const [sending, setSending] = useState(false);
  const [, startPublishing] = useTransition();

  const clear = () => {
    for (const item of chosen) URL.revokeObjectURL(item.preview);
    setChosen([]);
  };

  const publish = async () => {
    if (chosen.some((item) => item.alt.trim() === "")) {
      setProblem("Describe what each photo shows, for people who can't see it and for search engines.");
      return;
    }
    setProblem("");
    setSending(true);
    const sent: { id: string; alt: string }[] = [];
    for (const item of chosen) {
      const answer = await uploadPicture(item.file);
      if (!answer.ok) {
        setSending(false);
        setProblem(`${item.file.name}: ${answer.message}`);
        return;
      }
      sent.push({ id: answer.id, alt: item.alt.trim() });
    }
    const data = new FormData();
    data.set("studioId", studioId);
    data.set("photos", JSON.stringify(sent));
    startPublishing(async () => {
      await publishStudioUploadsAction(data);
      clear();
      setSending(false);
    });
  };

  return (
    <div className="studio-upload">
      <label htmlFor={input} className="btn btn-dark btn-small">
        Upload photos of {studioName}
      </label>
      <input
        id={input}
        className="visually-hidden"
        type="file"
        accept={PICTURE_TYPES}
        multiple
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []).slice(0, room);
          event.target.value = "";
          clear();
          setProblem(files.length < (event.target.files?.length ?? 0) ? `Only ${room} more fit, so only the first ${room} are shown.` : "");
          setChosen(files.map((file) => ({ file, preview: URL.createObjectURL(file), alt: "" })));
        }}
      />
      {chosen.length > 0 && (
        <div className="studio-upload-preview" role="group" aria-label="Photos to publish">
          <p className="editor-hint">
            This is a preview; nothing is on the website yet. Describe each photo, then publish {chosen.length === 1 ? "it" : "them"}.
          </p>
          <ul>
            {chosen.map((item, index) => (
              <li key={item.preview}>
                {/* A picture on this device, not yet sent: shown as it is. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={item.preview} alt="" />
                <label className="form-label" htmlFor={`${input}-alt-${index}`}>
                  What {item.file.name} shows
                </label>
                <input
                  id={`${input}-alt-${index}`}
                  className="form-control"
                  maxLength={200}
                  value={item.alt}
                  onChange={(event) => setChosen((now) => now.map((one, at) => (at === index ? { ...one, alt: event.target.value } : one)))}
                />
              </li>
            ))}
          </ul>
          {problem && (
            <p className="flash flash-error" role="alert">
              {problem}
            </p>
          )}
          <div className="editor-row-buttons">
            <button type="button" className="btn btn-dark btn-small" disabled={sending} onClick={() => void publish()}>
              {sending ? "Publishing…" : `Publish ${chosen.length === 1 ? "the photo" : `${chosen.length} photos`}`}
            </button>
            <button type="button" className="btn btn-outline btn-small" disabled={sending} onClick={clear}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {chosen.length === 0 && problem && (
        <p className="flash flash-error" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
