"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A box to sign in with a finger, a pencil or a mouse (the owners' Website Fixes of 2026-12-01, item 5: "draw their
 * signature using their finger"). What is drawn goes with the form as a PNG picture in `name`; "Clear" starts again.
 * The box keeps its drawing at the size of the screen's pixels, so it stays sharp on an iPad.
 */
export function SignaturePad({ name, label }: { name: string; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [value, setValue] = useState("");

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const ratio = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    const box = element.getBoundingClientRect();
    element.width = Math.round(box.width * ratio);
    element.height = Math.round(box.height * ratio);
    const context = element.getContext("2d");
    if (!context) return;
    context.scale(ratio, ratio);
    context.lineCap = "round";
    context.lineJoin = "round";
    context.lineWidth = 2.5;
    context.strokeStyle = "#1a1a1a";
  }, []);

  const point = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  const start = (event: React.PointerEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = true;
    last.current = point(event);
    // A tap leaves a dot.
    const context = event.currentTarget.getContext("2d");
    if (context && last.current) {
      context.beginPath();
      context.arc(last.current.x, last.current.y, 1.2, 0, Math.PI * 2);
      context.fillStyle = "#1a1a1a";
      context.fill();
    }
  };

  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !last.current) return;
    event.preventDefault();
    const context = event.currentTarget.getContext("2d");
    if (!context) return;
    const next = point(event);
    context.beginPath();
    context.moveTo(last.current.x, last.current.y);
    context.lineTo(next.x, next.y);
    context.stroke();
    last.current = next;
  };

  const end = () => {
    if (!drawing.current) return;
    drawing.current = false;
    last.current = null;
    if (canvas.current) setValue(canvas.current.toDataURL("image/png"));
  };

  const clear = () => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, element.width, element.height);
    context.restore();
    setValue("");
  };

  return (
    <div className="signature-pad">
      <span className="form-label" id={`${name}-label`}>
        {label}
      </span>
      <canvas
        ref={canvas}
        className="signature-pad-box"
        role="img"
        aria-labelledby={`${name}-label`}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onPointerLeave={end}
      />
      <input type="hidden" name={name} value={value} />
      <div className="signature-pad-foot">
        <span>{value ? "Signed." : "Sign in the box above with your finger."}</span>
        <button type="button" className="btn btn-outline btn-small" onClick={clear} disabled={!value}>
          Clear
        </button>
      </div>
    </div>
  );
}
