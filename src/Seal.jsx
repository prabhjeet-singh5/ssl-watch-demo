import { useEffect, useRef } from "react";
import { drawSeal } from "./seal.js";

const DRAW_MS = 900;
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** `live` draws the seal in stroke by stroke and lets the pointer tilt it like foil. `replay` draws it in again on every change. */
export default function Seal({ row, live = false, replay = true, selected = false }) {
  const canvasRef = useRef(null);
  const drawn = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    const tilt = { x: 0, y: 0 };
    let amount = live && !calm() && (replay || !drawn.current) ? 0 : 1;
    drawn.current = true;
    let frame = 0;
    let started = 0;

    const paint = () => {
      const size = canvas.clientWidth;
      if (!size) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const pixels = Math.round(size * ratio);
      if (canvas.width !== pixels) canvas.width = canvas.height = pixels;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawSeal(ctx, size, row, { color: getComputedStyle(canvas).color, amount, tilt, small: !live });
    };

    const step = now => {
      started ||= now;
      const t = Math.min(1, (now - started) / DRAW_MS);
      amount = 1 - (1 - t) ** 3;
      paint();
      if (t < 1) frame = requestAnimationFrame(step);
    };
    if (amount === 1) paint(); else frame = requestAnimationFrame(step);

    const resize = new ResizeObserver(() => amount === 1 && paint());
    resize.observe(canvas);

    const move = event => {
      if (amount < 1 || calm()) return;
      const box = canvas.getBoundingClientRect();
      tilt.x = ((event.clientX - box.left) / box.width - 0.5) * 2.4;
      tilt.y = ((event.clientY - box.top) / box.height - 0.5) * 2.4;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(paint);
    };
    if (live) canvas.addEventListener("pointermove", move);

    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      canvas.removeEventListener("pointermove", move);
    };
  }, [row.domain, row.status, row.reason, row.result?.fingerprint, live, replay, selected]);

  return <canvas ref={canvasRef} className="seal" aria-hidden="true" />;
}
