// Small pieces every screen shares: a key cap, place names, the busy pill, the touch joystick.
import { useEffect, useRef, useState } from "react";
import { PATCHES } from "../game/room.ts";
import { L, msg, tr } from "../i18n.ts";

/** A ball the seeker remembers: where it landed (grid step and height) and what it found. */
export type Note = { gx: number; gz: number; y: number; kind: "miss" | "rustle"; at: number };
export type ScanResult = { zones: number[]; counts: number[] };
export type Kind = "hit" | "rustle" | "miss";

export const touch = typeof window !== "undefined" && matchMedia("(pointer: coarse)").matches;

export const where = (region: number) => L(PATCHES[region]?.name.toLowerCase() ?? "floor", tr(PATCHES[region]?.name ?? "Floor"));
export const img = (f: string) => `${import.meta.env.BASE_URL}img/${f}`;

export function Key({ k }: { k: string }) {
  return <kbd className="key">{k}</kbd>;
}

/** What the chain is doing right now, with a running clock so a long wait never looks frozen. */
export function BusyPill({ label }: { label: string }) {
  const [t0] = useState(() => Date.now());
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.floor((Date.now() - t0) / 1000);
  return (
    <div className="busy" role="status">
      <div className="spinner" />
      <span>{msg(label)}</span>
      {/* making the proof takes about 12 seconds: say so, or the wait looks like a hang */}
      {s >= 3 && <span className="busy-clock">{/^Encrypting/.test(label) ? `${s}s / ~12s` : `${s}s`}</span>}
    </div>
  );
}

export function Stick({ onMove }: { onMove: (x: number, y: number) => void }) {
  const [knob, setKnob] = useState<{ x: number; y: number } | null>(null);
  const base = useRef<HTMLDivElement>(null);
  const move = (e: React.PointerEvent) => {
    const r = base.current!.getBoundingClientRect();
    const R = r.width / 2;
    let x = (e.clientX - r.left - R) / R;
    let y = (e.clientY - r.top - R) / R;
    const l = Math.hypot(x, y);
    if (l > 1) {
      x /= l;
      y /= l;
    }
    setKnob({ x, y });
    onMove(x, -y);
  };
  const end = () => {
    setKnob(null);
    onMove(0, 0);
  };
  return (
    <div
      ref={base}
      className="stick"
      onPointerDown={(e) => {
        try {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
        } catch {}
        move(e);
      }}
      onPointerMove={(e) => knob && move(e)}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <span style={knob ? { transform: `translate(${knob.x * 34}px, ${knob.y * 34}px)` } : undefined} />
    </div>
  );
}

/** Opens a post on X with this text (the player writes and sends it themselves). */
export function shareOnX(text: string) {
  window.open(`https://x.com/intent/tweet?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
}
