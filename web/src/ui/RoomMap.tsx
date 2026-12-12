// Top-down map of the level: the scan areas, furniture, your earlier rustles and misses, and where you stand.
// The Atelier is one round room split into six slices; The House is a plan of the whole map, with a second view
// for the underground areas.
import { useEffect, useState } from "react";
import { GRID_MAP, IS_ATELIER, LEVEL, PROPS, ROOM, ZONE_NAMES, worldX, worldZ } from "../game/room.ts";
import { L, tr } from "../i18n.ts";

/** A ball the seeker remembers (grid step and height where it landed). */
export type MapNote = { gx: number; gz: number; y: number; kind: "miss" | "rustle" };
const noteX = (n: MapNote) => worldX(GRID_MAP, n.gx);
const noteZ = (n: MapNote) => worldZ(GRID_MAP, n.gz);
type Props = {
  picked: number[];
  result: { zones: number[]; counts: number[] } | null;
  /** Areas the seeker already looked into this round, and how many hiders each look showed. */
  opened?: Record<number, number>;
  notes: MapNote[];
  me: { x: number; y?: number; z: number; yaw: number } | null;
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
/** Two short lines ("Bookshelf &" / "sideboard") so neighbouring labels never collide; a name too wide for its area
 * ("Wine cellar" over a narrow room) breaks at its last space. */
const twoLines = (name: string, narrow = false) => {
  if (name.includes(" & ")) return [name.split(" & ")[0] + " &", name.split(" & ")[1]];
  if (name.includes("·")) return [name.split("·")[0] + "·", name.split("·")[1]];
  const k = name.lastIndexOf(" ");
  return narrow && k > 0 ? [name.slice(0, k), name.slice(k + 1)] : [name, ""];
};

export function RoomMap(props: Props) {
  return IS_ATELIER ? <AtelierMap {...props} /> : <HouseMap {...props} />;
}

function useTone(picked: number[], result: Props["result"], opened: Props["opened"]) {
  return (z: number) => {
    if (opened?.[z] !== undefined) return "opened"; // seen with your own eyes: says more than a count
    const k = result?.zones.indexOf(z) ?? -1;
    if (k >= 0) return result!.counts[k] > 0 ? "warm" : "cold";
    return picked.includes(z) ? "picked" : "";
  };
}
/** The number on an area: what a look showed there, else what a scan counted. */
function badgeOf(z: number, result: Props["result"], opened: Props["opened"]): { count: number | null; seen: boolean } {
  if (opened?.[z] !== undefined) return { count: opened[z], seen: true };
  const k = result?.zones.indexOf(z) ?? -1;
  return { count: k >= 0 ? result!.counts[k] : null, seen: false };
}

function Label({ name, x, y, count, seen = false, gap, width = Infinity }: { name: string; x: number; y: number; count: number | null; seen?: boolean; gap: number; width?: number }) {
  // a letter is about half the line gap wide at the map's label size
  const [a1, a2] = twoLines(name, name.length * gap * 0.5 > width);
  // a name still wider than its area (a narrow bathroom) shrinks to fit, so neighbouring names never overlap
  const fit = Math.max(0.62, Math.min(1, (width * 0.92) / (Math.max(a1.length, a2.length) * gap * 0.5)));
  const top = a2 ? -gap * 0.22 : gap * 0.15;
  const scanned = count !== null;
  return (
    <g pointerEvents="none">
      {scanned && (
        // what the scan found: a round badge with how many hide there, orange if anyone, blue if empty
        <g className={`map-badge ${seen ? "seen" : count > 0 ? "warm" : "cold"}`} transform={`translate(${x} ${y - gap * 0.55})`}>
          <circle r={gap * 0.62} />
          <text style={{ fontSize: gap * 0.82 }}>{count}</text>
        </g>
      )}
      <g className="map-label" transform={`translate(${x} ${y + (scanned ? gap * 0.75 : 0)}) scale(${fit})`}>
        <text y={top}>{a1}</text>
        {a2 && <text y={top + gap}>{a2}</text>}
      </g>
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

function AtelierMap({ picked, result, opened, notes, me, onZone }: Props) {
  const tone = useTone(picked, result, opened);
  return (
    <svg className="room-map" viewBox={`${-R - 0.5} ${-R - 0.5} ${2 * R + 1} ${2 * R + 1}`} role="img" aria-label={L("Map of the room seen from above", "위에서 본 방 지도")}>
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
        return <Label key={name} name={name} x={3.1 * Math.cos(a)} y={3.1 * Math.sin(a)} {...badgeOf(z, result, opened)} gap={0.45} />;
      })}
      <Notes notes={notes} s={1} />
      <Me me={me} s={1} />
    </svg>
  );
}

function Notes({ notes, s }: { notes: MapNote[]; s: number }) {
  return (
    <>
      {notes.map((n, i) => (
        <text key={i} className={`map-note ${n.kind}`} x={noteX(n)} y={noteZ(n) + 0.15 * s}>
          {n.kind === "rustle" ? "?" : "×"}
        </text>
      ))}
    </>
  );
}

/** Which floor a box shows on: the underground view only has what lies in an underground area. */
const S = LEVEL.scale ?? 1;
const UNDER = LEVEL.zones.filter((z) => z.under).flatMap((z) => z.rects);
const isUnder = (x: number, y: number, z: number) => y < -0.3 * S && UNDER.some(([x0, z0, x1, z1]) => x >= x0 && x < x1 && z >= z0 && z < z1);
const onFloor = (b: { center: [number, number, number] }, under: boolean) =>
  isUnder(b.center[0], b.center[1], b.center[2]) === under && (under || b.center[1] > -2.5 * S);

function HouseMap({ picked, result, opened, notes, me, onZone }: Props) {
  const tone = useTone(picked, result, opened);
  const hasUnder = UNDER.length > 0;
  const meUnder = !!me && isUnder(me.x, me.y ?? 0, me.z);
  const [under, setUnder] = useState(meUnder);
  // the map follows you down the stairs and back up
  useEffect(() => setUnder(meUnder), [meUnder]);
  const b = LEVEL.bounds;
  const pad = 0.6 * S;
  const thin = (w: { size: [number, number, number] }) => Math.min(w.size[0], w.size[2]) < 0.35 * S;
  const floors = LEVEL.walls.filter((w) => w.size[1] < 0.2 * S && w.size[0] * w.size[2] > 1 && w.mat !== "grass" && onFloor(w, under));
  const walls = LEVEL.walls.filter((w) => w.size[1] > 0.9 * S && thin(w) && w.center[1] < 3 * S && onFloor(w, under));
  const props = PROPS.filter((p) => p.size[0] > 0.3 * S && p.size[2] > 0.3 * S && p.center[1] < 2.5 * S && onFloor(p, under));
  const zones = LEVEL.zones.map((zn, z) => ({ zn, z })).filter(({ zn }) => !!zn.under === under);
  const shownNotes = notes.filter((n) => isUnder(noteX(n), n.y, noteZ(n)) === under);
  return (
    <div className="map-wrap">
      {hasUnder && (
        <div className="map-floors" role="tablist">
          <button className={under ? "" : "on"} onClick={() => setUnder(false)}>
            {L("Ground", "지상")}
          </button>
          <button className={under ? "on" : ""} onClick={() => setUnder(true)}>
            {L("Underground", "지하")}
          </button>
        </div>
      )}
      <svg className={`room-map house ${under ? "under" : ""}`} viewBox={`${b.x0 - pad} ${b.z0 - pad} ${b.x1 - b.x0 + 2 * pad} ${b.z1 - b.z0 + 2 * pad}`} role="img" aria-label={under ? L("Map of the underground areas", "지하 구역 지도") : L("Map of the house, the street and the park seen from above", "위에서 본 집, 길, 공원 지도")}>
        <rect className="map-ground" x={b.x0 - pad} y={b.z0 - pad} width={b.x1 - b.x0 + 2 * pad} height={b.z1 - b.z0 + 2 * pad} />
        {floors.map((f, i) => (
          <rect key={i} className={`map-floor ${f.mat === "asphalt" ? "road" : ""}`} x={f.center[0] - f.size[0] / 2} y={f.center[2] - f.size[2] / 2} width={f.size[0]} height={f.size[2]} />
        ))}
        {props.map((p, i) => (
          <rect key={i} className="map-prop" x={p.center[0] - p.size[0] / 2} y={p.center[2] - p.size[2] / 2} width={p.size[0]} height={p.size[2]} rx={0.08 * S} style={{ fill: p.color }} />
        ))}
        {walls.map((w, i) => (
          <rect key={i} className={`map-solid ${w.mat === "glass" ? "glass" : ""}`} x={w.center[0] - w.size[0] / 2} y={w.center[2] - w.size[2] / 2} width={w.size[0]} height={w.size[2]} />
        ))}
        {zones.map(({ zn, z }) =>
          zn.rects.map(([x0, z0, x1, z1], i) => (
            <rect key={`${z}-${i}`} className={`map-zone ${tone(z)} ${onZone ? "live" : ""}`} x={x0} y={z0} width={x1 - x0} height={z1 - z0} onClick={() => onZone?.(z)} />
          )),
        )}
        {zones.map(({ zn, z }) => {
          const [x0, z0, x1, z1] = zn.rects[0];
          return <Label key={zn.name} name={tr(zn.name)} x={(x0 + x1) / 2} y={(z0 + z1) / 2} {...badgeOf(z, result, opened)} gap={1.9 * S} width={x1 - x0} />;
        })}
        <Notes notes={shownNotes} s={3 * S} />
        {meUnder === under && <Me me={me} s={3.4 * S} />}
      </svg>
    </div>
  );
}
