import { useEffect, useRef, useState } from "react";
import type { Dir, Slot } from "../engine/rules";

export const DIR_NAME = ["Up", "Right", "Down", "Left"] as const;

/** A staked slot, worth `value` dollars. The colour follows the slot, so the biggest stake is always gold. */
export const Coin = ({ slot, value, size }: { slot: Slot; value: number; size?: "small" }) => (
  <span className={`coin coin-${slot} ${size ?? ""} ${value >= 10 ? "wide" : ""}`} aria-label={`$${value} token`}>${value}</span>
);

export const Arrow = ({ dir }: { dir: Dir }) => (
  <svg className="arrow" viewBox="0 0 24 24" style={{ rotate: `${dir * 90}deg` }} aria-hidden>
    <path d="M12 4 L20 13 H15 V20 H9 V13 H4 Z" fill="currentColor" />
  </svg>
);

/** Counts down once fewer than `below` seconds are left. */
export function TimeLeft({ until, below, text }: { until: number; below: number; text: (seconds: number) => string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.ceil((until - now) / 1000));
  return s < below ? <>{text(s)}</> : null;
}

const KEYS = ["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"];

/** Full-screen swipe or arrow keys. */
export function useSwipe(active: boolean, onDir: (d: Dir) => void) {
  const cb = useRef(onDir);
  cb.current = onDir;
  useEffect(() => {
    if (!active) return;
    let start: { x: number; y: number; id: number } | null = null;
    const down = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.("button")) start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    };
    const move = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 48) return;
      start = null;
      cb.current(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0);
    };
    const end = () => { start = null; };
    const key = (e: KeyboardEvent) => {
      const d = KEYS.indexOf(e.key);
      if (d < 0) return;
      e.preventDefault();
      cb.current(d as Dir);
    };
    const ac = new AbortController();
    const opts = { signal: ac.signal };
    window.addEventListener("pointerdown", down, opts);
    window.addEventListener("pointermove", move, opts);
    window.addEventListener("pointerup", end, opts);
    window.addEventListener("pointercancel", end, opts);
    window.addEventListener("keydown", key, opts);
    return () => ac.abort();
  }, [active]);
}

/** Puts the tracker's own video element on screen, mirrored like a selfie. */
export function CameraView({ video }: { video: HTMLVideoElement }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.append(video);
    void video.play().catch(() => {});
    return () => video.remove();
  }, [video]);
  return <div className="camera" ref={ref} aria-hidden />;
}
