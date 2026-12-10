// Top-down map of the level: the scan areas, furniture, your earlier rustles and misses, and where you stand.
// The Atelier is one round room split into six slices; The House is a floor plan with twelve areas.
import { IS_ATELIER, LEVEL, PATCHES, PROPS, ROOM, ZONE_NAMES } from "../game/room.ts";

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
/** Zone k covers angles [60k - 30, 60k + 30) of atan2(z, x) around the middle (same rule as atelier.ts). */
function sector(k: number) {
  const a0 = deg(60 * k - 30);
  const a1 = deg(60 * k + 30);
  const r = 9;
  return `M0 0 L${r * Math.cos(a0)} ${r * Math.sin(a0)} A${r} ${r} 0 0 1 ${r * Math.cos(a1)} ${r * Math.sin(a1)} Z`;
}
/** Two short lines ("Bookshelf &" / "sideboard") so neighbouring labels never collide. */
const twoLines = (name: string) => (name.includes(" & ") ? [name.split(" & ")[0] + " &", name.split(" & ")[1]] : [name, ""]);

export function RoomMap(props: Props) {
  return IS_ATELIER ? <AtelierMap {...props} /> : <HouseMap {...props} />;
}

function useTone(picked: number[], result: Props["result"]) {
  return (z: number) => {
    const k = result?.zones.indexOf(z) ?? -1;
    if (k >= 0) return result!.counts[k] > 0 ? "warm" : "cold";
    return picked.includes(z) ? "picked" : "";
  };
}

function Label({ name, x, y, count, gap }: { name: string; x: number; y: number; count: number | null; gap: number }) {
  const [a1, a2] = twoLines(name);
  const top = count !== null ? gap * 0.45 : a2 ? -gap * 0.22 : gap * 0.15;
  return (
    <g className="map-label" transform={`translate(${x} ${y})`} pointerEvents="none">
      {count !== null && <text className="map-count" y={-gap * 0.95}>{count > 0 ? `${count} hiding` : "empty"}</text>}
      <text y={top}>{a1}</text>
      {a2 && <text y={top + gap}>{a2}</text>}
    </g>
  );
}

function Me({ me, s }: { me: Props["me"]; s: number }) {
  if (!me) return null;
  return (
    <g transform={`translate(${me.x} ${me.z}) rotate(${(-me.yaw * 180) / Math.PI}) scale(${s})`} className="map-me">
      <path d="M0 -0.42 L0.28 0.26 L0 0.12 L-0.28 0.26 Z" />
    </g>
  );
}

function AtelierMap({ picked, result, notes, me, onZone }: Props) {
  const tone = useTone(picked, result);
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
          <rect key={i} className="map-prop" x={p.center[0] - p.size[0] / 2} y={p.center[2] - p.size[2] / 2} width={p.size[0]} height={p.size[2]} rx="0.06" style={{ fill: p.color }} />
        ))}
      </g>
      {/* walls: window at the back (blue), door at the front */}
      <rect className="map-wall" x={-R} y={-R} width={2 * R} height={2 * R} rx="0.25" />
      <line className="map-window" x1={0.3} x2={2.9} y1={R} y2={R} />
      <line className="map-door" x1={-3.4} x2={-2.2} y1={R} y2={R} />
      {ZONE_NAMES.map((name, z) => {
        const a = deg(60 * z);
        const k = result?.zones.indexOf(z) ?? -1;
        return <Label key={name} name={name} x={3.1 * Math.cos(a)} y={3.1 * Math.sin(a)} count={k >= 0 ? result!.counts[k] : null} gap={0.45} />;
      })}
      <Notes notes={notes} s={1} />
      <Me me={me} s={1} />
    </svg>
  );
}

function Notes({ notes, s }: { notes: MapNote[]; s: number }) {
  return (
    <>
      {notes.map((n, i) => {
        const c = PATCHES[n.patch].center;
        return (
          <text key={i} className={`map-note ${n.kind}`} x={c[0] + ((i % 3) - 1) * 0.18 * s} y={c[2] + 0.15 * s}>
            {n.kind === "rustle" ? "?" : "×"}
          </text>
        );
      })}
    </>
  );
}

const FLOOR_MATS = new Set(["wood-floor", "tile-floor", "carpet", "concrete", "deck"]);
const WALL_MATS = new Set(["plaster", "siding", "planks", "glass"]);

function HouseMap({ picked, result, notes, me, onZone }: Props) {
  const tone = useTone(picked, result);
  const b = LEVEL.bounds;
  const pad = 0.6;
  const floors = LEVEL.walls.filter((w) => FLOOR_MATS.has(w.mat ?? ""));
  const walls = LEVEL.walls.filter((w) => WALL_MATS.has(w.mat ?? "") && w.size[1] > 0.9 && w.center[1] < 3);
  const props = PROPS.filter((p) => p.size[0] > 0.3 && p.size[2] > 0.3 && p.center[1] < 2.5);
  return (
    <svg className="room-map house" viewBox={`${b.x0 - pad} ${b.z0 - pad} ${b.x1 - b.x0 + 2 * pad} ${b.z1 - b.z0 + 2 * pad}`} role="img" aria-label="Map of the house and garden seen from above">
      <rect className="map-ground" x={b.x0 - pad} y={b.z0 - pad} width={b.x1 - b.x0 + 2 * pad} height={b.z1 - b.z0 + 2 * pad} />
      {floors.map((f, i) => (
        <rect key={i} className="map-floor" x={f.center[0] - f.size[0] / 2} y={f.center[2] - f.size[2] / 2} width={f.size[0]} height={f.size[2]} />
      ))}
      {props.map((p, i) => (
        <rect key={i} className="map-prop" x={p.center[0] - p.size[0] / 2} y={p.center[2] - p.size[2] / 2} width={p.size[0]} height={p.size[2]} rx="0.08" style={{ fill: p.color }} />
      ))}
      {walls.map((w, i) => (
        <rect key={i} className={`map-solid ${w.mat === "glass" ? "glass" : ""}`} x={w.center[0] - w.size[0] / 2} y={w.center[2] - w.size[2] / 2} width={w.size[0]} height={w.size[2]} />
      ))}
      {LEVEL.zones.map((zn, z) =>
        zn.rects.map(([x0, z0, x1, z1], i) => (
          <rect key={`${z}-${i}`} className={`map-zone ${tone(z)} ${onZone ? "live" : ""}`} x={x0} y={z0} width={x1 - x0} height={z1 - z0} onClick={() => onZone?.(z)} />
        )),
      )}
      {LEVEL.zones.map((zn, z) => {
        const [x0, z0, x1, z1] = zn.rects[0];
        const k = result?.zones.indexOf(z) ?? -1;
        return <Label key={zn.name} name={zn.name} x={(x0 + x1) / 2} y={(z0 + z1) / 2} count={k >= 0 ? result!.counts[k] : null} gap={1.7} />;
      })}
      <Notes notes={notes} s={3} />
      <Me me={me} s={3.2} />
    </svg>
  );
}
