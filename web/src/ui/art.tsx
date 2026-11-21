// Original vector art: garden tiles and Blendling sprites.
import { TERRAINS, type Terrain } from "../game/rules.ts";

const hash = (n: number) => {
  let x = (n + 1) * 2654435761;
  x ^= x >>> 13;
  x = Math.imul(x, 0x5bd1e995);
  return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
};

/** Decorations for one tile, drawn in a 100x100 box. */
export function TileArt({ terrain, seed }: { terrain: Terrain; seed: number }) {
  const t = TERRAINS[terrain];
  const r = (k: number) => hash(seed * 31 + k);
  const items = [];
  if (terrain === 0) {
    for (let k = 0; k < 4; k++) {
      const x = 15 + r(k) * 70;
      const y = 15 + r(k + 9) * 70;
      const a = r(k + 20) * 360;
      items.push(
        <g key={k} transform={`translate(${x} ${y}) rotate(${a})`}>
          <path d="M0 -14 C 9 -8 9 8 0 14 C -9 8 -9 -8 0 -14 Z" fill={t.dark} opacity={0.55} />
          <path d="M0 -12 L0 12" stroke="#2f6b35" strokeWidth={1.4} opacity={0.5} />
        </g>,
      );
    }
  } else if (terrain === 1) {
    for (let k = 0; k < 3; k++) {
      const x = 20 + r(k) * 60;
      const y = 20 + r(k + 9) * 60;
      const s = 0.7 + r(k + 4) * 0.5;
      items.push(
        <g key={k} transform={`translate(${x} ${y}) scale(${s})`}>
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse key={a} cx={0} cy={-8} rx={5.5} ry={8} fill={k % 2 ? "#fff0f6" : t.dark} opacity={0.75} transform={`rotate(${a})`} />
          ))}
          <circle r={4} fill="#ffd166" />
        </g>,
      );
    }
  } else if (terrain === 2) {
    for (let k = 0; k < 5; k++) {
      const x = 14 + r(k) * 72;
      const y = 14 + r(k + 9) * 72;
      items.push(<ellipse key={k} cx={x} cy={y} rx={6 + r(k + 3) * 9} ry={4 + r(k + 5) * 6} fill={k % 2 ? t.dark : "#d7dce4"} opacity={0.7} />);
    }
  } else {
    for (let k = 0; k < 3; k++) {
      const y = 22 + k * 26 + r(k) * 8;
      items.push(<path key={k} d={`M8 ${y} Q 30 ${y - 7} 50 ${y} T 92 ${y}`} stroke={t.dark} strokeWidth={2.2} fill="none" opacity={0.45} />);
    }
    for (let k = 0; k < 6; k++) items.push(<circle key={`d${k}`} cx={10 + r(k + 40) * 80} cy={10 + r(k + 50) * 80} r={1.6} fill={t.dark} opacity={0.6} />);
  }
  return (
    <g>
      <rect width={100} height={100} fill={t.tile} />
      {items}
    </g>
  );
}

/** A Blendling: a round little chameleon with a curled tail. Drawn in a 100x100 box. */
export function BlendlingArt({ skin, mood = "calm", ghost = false }: { skin: number; mood?: "calm" | "caught" | "proud"; ghost?: boolean }) {
  const t = TERRAINS[skin] ?? TERRAINS[0];
  const body = ghost ? "url(#ghost)" : t.skin;
  return (
    <g opacity={ghost ? 0.65 : 1}>
      <ellipse cx={50} cy={84} rx={28} ry={5} fill="#000" opacity={0.15} />
      {/* tail */}
      <path d="M24 64 C 6 64 6 40 20 40 C 30 40 30 54 21 54 C 15 54 16 46 20 46" stroke={body} strokeWidth={8} fill="none" strokeLinecap="round" />
      {/* legs */}
      <rect x={34} y={66} width={8} height={14} rx={4} fill={t.dark} />
      <rect x={56} y={66} width={8} height={14} rx={4} fill={t.dark} />
      {/* body */}
      <ellipse cx={50} cy={58} rx={27} ry={18} fill={body} />
      <path d="M30 52 Q 50 40 72 52" stroke={t.dark} strokeWidth={3} fill="none" opacity={0.5} />
      {/* head */}
      <circle cx={74} cy={46} r={16} fill={body} />
      <path d="M62 34 L 66 26 L 70 34 L 74 25 L 78 33" fill={t.dark} />
      {/* eye turret */}
      <circle cx={78} cy={44} r={8} fill={t.dark} />
      <circle cx={79} cy={44} r={5.5} fill="#fff" />
      <circle cx={mood === "caught" ? 80 : 81} cy={mood === "caught" ? 42 : 44} r={2.6} fill="#1d1d1f" />
      {/* mouth */}
      {mood === "caught" ? (
        <circle cx={86} cy={54} r={2.5} fill="#1d1d1f" />
      ) : (
        <path d="M82 54 Q 86 57 89 52" stroke="#1d1d1f" strokeWidth={1.8} fill="none" strokeLinecap="round" />
      )}
      {mood === "proud" && <path d="M66 18 l3 -6 l3 6 l6 -3 l-3 6" stroke="#ffd166" strokeWidth={2} fill="none" />}
    </g>
  );
}

export function SvgDefs() {
  return (
    <defs>
      <linearGradient id="ghost" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#7cc46b" />
        <stop offset="33%" stopColor="#f3a6c6" />
        <stop offset="66%" stopColor="#b9c0cc" />
        <stop offset="100%" stopColor="#f1d58a" />
      </linearGradient>
      <radialGradient id="fog" cx="50%" cy="50%" r="70%">
        <stop offset="60%" stopColor="#0b1a12" stopOpacity="0" />
        <stop offset="100%" stopColor="#0b1a12" stopOpacity="0.55" />
      </radialGradient>
    </defs>
  );
}

export function Egg({ size = 80 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden>
      <SvgDefs />
      <ellipse cx={50} cy={88} rx={24} ry={5} fill="#000" opacity={0.2} />
      <path d="M50 10 C 76 10 82 50 80 64 C 78 80 66 88 50 88 C 34 88 22 80 20 64 C 18 50 24 10 50 10 Z" fill="url(#ghost)" />
      <circle cx={38} cy={42} r={5} fill="#fff" opacity={0.6} />
      <circle cx={60} cy={60} r={7} fill="#fff" opacity={0.35} />
      <text x={50} y={60} textAnchor="middle" fontSize={22} fill="#1d1d1f" opacity={0.55}>?</text>
    </svg>
  );
}

export function Sprite({ skin, size = 64, mood, ghost }: { skin: number; size?: number; mood?: "calm" | "caught" | "proud"; ghost?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden>
      <SvgDefs />
      <BlendlingArt skin={skin} mood={mood} ghost={ghost} />
    </svg>
  );
}
