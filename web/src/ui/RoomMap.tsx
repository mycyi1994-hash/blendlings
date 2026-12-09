// Top-down map of the room: the six scan areas, furniture, your earlier rustles and misses, and where you stand.
import { PATCHES, PROPS, ROOM, ZONE_NAMES } from "../game/room.ts";

export type MapNote = { patch: number; kind: "miss" | "rustle" };
type Props = {
  picked: number[];
  result: { zones: number[]; counts: number[] } | null;
  notes: MapNote[];
  me: { x: number; z: number; yaw: number } | null;
  onZone?: (z: number) => void;
};

const R = ROOM.w / 2;
const deg = (d: number) => (d * Math.PI) / 180;
/** Zone k covers angles [60k - 30, 60k + 30) of atan2(z, x) around the middle (same rule as room.ts). */
function sector(k: number) {
  const a0 = deg(60 * k - 30);
  const a1 = deg(60 * k + 30);
  const r = 9;
  return `M0 0 L${r * Math.cos(a0)} ${r * Math.sin(a0)} A${r} ${r} 0 0 1 ${r * Math.cos(a1)} ${r * Math.sin(a1)} Z`;
}

export function RoomMap({ picked, result, notes, me, onZone }: Props) {
  const tone = (z: number) => {
    const k = result?.zones.indexOf(z) ?? -1;
    if (k >= 0) return result!.counts[k] > 0 ? "warm" : "cold";
    return picked.includes(z) ? "picked" : "";
  };
  return (
    <svg className="room-map" viewBox={`${-R - 0.5} ${-R - 0.5} ${2 * R + 1} ${2 * R + 1}`} role="img" aria-label="Map of the room seen from above">
      <defs>
        <clipPath id="room-clip">
          <rect x={-R} y={-R} width={2 * R} height={2 * R} rx="0.25" />
        </clipPath>
      </defs>
      <rect className="map-floor" x={-R} y={-R} width={2 * R} height={2 * R} rx="0.25" />
      <g clipPath="url(#room-clip)">
        {ZONE_NAMES.map((_, z) => (
          <path key={z} d={sector(z)} className={`map-zone ${tone(z)} ${onZone ? "live" : ""}`} onClick={() => onZone?.(z)} />
        ))}
        {PROPS.filter((p) => Math.min(p.size[0], p.size[2]) > 0.15).map((p, i) => (
          <rect
            key={i}
            className="map-prop"
            x={p.center[0] - p.size[0] / 2}
            y={p.center[2] - p.size[2] / 2}
            width={p.size[0]}
            height={p.size[2]}
            rx="0.06"
            style={{ fill: p.color }}
          />
        ))}
      </g>
      {/* walls: window at the back (blue), door at the front */}
      <rect className="map-wall" x={-R} y={-R} width={2 * R} height={2 * R} rx="0.25" />
      <line className="map-window" x1={0.3} x2={2.9} y1={R} y2={R} />
      <line className="map-door" x1={-3.4} x2={-2.2} y1={R} y2={R} />
      {ZONE_NAMES.map((name, z) => {
        const a = deg(60 * z);
        const x = 3.1 * Math.cos(a);
        const y = 3.1 * Math.sin(a);
        const k = result?.zones.indexOf(z) ?? -1;
        // two short lines ("Bookshelf &" / "sideboard") so neighbouring labels never collide
        const [a1, a2] = name.includes(" & ") ? [name.split(" & ")[0] + " &", name.split(" & ")[1]] : [name, ""];
        const top = k >= 0 ? 0.2 : -0.1;
        return (
          <g key={name} className="map-label" transform={`translate(${x} ${y})`} pointerEvents="none">
            {k >= 0 && <text className="map-count" y="-0.42">{result!.counts[k] > 0 ? `${result!.counts[k]} hiding` : "empty"}</text>}
            <text y={top}>{a1}</text>
            {a2 && <text y={top + 0.45}>{a2}</text>}
          </g>
        );
      })}
      {notes.map((n, i) => {
        const c = PATCHES[n.patch].center;
        return (
          <text key={i} className={`map-note ${n.kind}`} x={c[0] + ((i % 3) - 1) * 0.18} y={c[2] + 0.15}>
            {n.kind === "rustle" ? "?" : "×"}
          </text>
        );
      })}
      {me && (
        <g transform={`translate(${me.x} ${me.z}) rotate(${(-me.yaw * 180) / Math.PI})`} className="map-me">
          <path d="M0 -0.42 L0.28 0.26 L0 0.12 L-0.28 0.26 Z" />
        </g>
      )}
    </svg>
  );
}
