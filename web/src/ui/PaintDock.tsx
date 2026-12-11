// The paint dock: shown once you settle to hide. Pick a part (on the diagram or on your 3D body), mix its colour
// and light by eye, pick its pattern, strike a pose, hide.
import { useState } from "react";
import { GRID, HUES, PARTS, PATTERNS, POSES, SHADES, paintHsl, paintOf, type Look, type Patch } from "../game/room.ts";
import { Icon } from "./icons.tsx";

export const css = (c: number) => {
  const [h, s, l] = paintHsl(c);
  return `hsl(${h} ${s * 100}% ${l * 100}%)`;
};
const img = (f: string) => `${import.meta.env.BASE_URL}img/${f}`;

/** Flat mannequin diagram; each part is a button, filled with its paint and pattern. */
export function BodyDiagram({ look, part, onPart, size = 96 }: { look: Look; part?: number; onPart?: (k: number) => void; size?: number }) {
  const shapes: { k: number; d: JSX.Element[] }[] = [
    { k: 3, d: [<rect key="l" x="34" y="94" width="14" height="38" rx="7" />, <rect key="r" x="52" y="94" width="14" height="38" rx="7" />] },
    { k: 2, d: [<rect key="l" x="13" y="50" width="13" height="40" rx="6.5" transform="rotate(14 19 50)" />, <rect key="r" x="74" y="50" width="13" height="40" rx="6.5" transform="rotate(-14 81 50)" />] },
    { k: 1, d: [<ellipse key="t" cx="50" cy="72" rx="23" ry="28" />] },
    { k: 0, d: [<circle key="h" cx="50" cy="24" r="19" />] },
  ];
  return (
    <svg className="body-diagram" width={size} height={(size * 140) / 100} viewBox="0 0 100 140" role="group" aria-label="Body parts">
      <defs>
        <pattern id="bd-stripes" width="8" height="8" patternUnits="userSpaceOnUse">
          <rect width="3.5" height="8" fill="rgba(0,0,0,.22)" />
        </pattern>
        <pattern id="bd-dots" width="9" height="9" patternUnits="userSpaceOnUse">
          <circle cx="4.5" cy="4.5" r="2.1" fill="rgba(0,0,0,.24)" />
        </pattern>
      </defs>
      {shapes.map(({ k, d }) => (
        <g
          key={k}
          className={`bd-part ${part === k ? "on" : ""} ${onPart ? "live" : ""}`}
          onClick={() => onPart?.(k)}
          role={onPart ? "button" : undefined}
          aria-label={PARTS[k]}
          aria-pressed={onPart ? part === k : undefined}
        >
          <g style={{ fill: css(look.paints[k]) }}>{d}</g>
          {look.patterns[k] > 0 && <g fill={`url(#bd-${look.patterns[k] === 1 ? "stripes" : "dots"})`}>{d}</g>}
          <g className="bd-outline">{d}</g>
        </g>
      ))}
    </svg>
  );
}

export type Tool = "coat" | "brush";
type DockProps = {
  patch: Patch;
  /** Your catch box half-size in grid steps (1, 2 or 3). */
  radius: number;
  look: Look;
  part: number;
  setPart: (k: number) => void;
  setLook: (l: Look) => void;
  setPose: (p: number) => void;
  busy: boolean;
  cost: number;
  seeds: number;
  onHide: () => void;
  onStepOff: () => void;
  onPaint: () => void;
  /** The eyedropper is on: the next click on the scene takes that colour (for the part, or for the brush). */
  dropping: boolean;
  onDropper: () => void;
  /** Base coat: one colour and pattern per part, the paint the contract judges. Brush: free-hand paint on top. */
  tool: Tool;
  setTool: (t: Tool) => void;
  /** False until the character model has loaded (the stand-in cannot carry brush paint). */
  canBrush: boolean;
  brushPaint: number;
  setBrushPaint: (c: number) => void;
  /** 0 fine, 1 medium, 2 broad. */
  brushSize: number;
  setBrushSize: (k: number) => void;
  erasing: boolean;
  setErasing: (on: boolean) => void;
  /** Brush paint on you right now (0: none) and undo steps left. */
  painted: number;
  undo: number;
  onUndo: () => void;
  onClear: () => void;
  mini: boolean;
  setMini: (on: boolean) => void;
  /** Turn on the spot: 1 left, -1 right. */
  onTurn: (dir: number) => void;
};

/** All poses at once: tap one to strike it. */
export function PosePicker({ pose, onPick, onClose }: { pose: number; onPick: (k: number) => void; onClose: () => void }) {
  return (
    <div className="pose-pop" role="dialog" aria-label="Pick a pose">
      <span className="eyebrow">Pose</span>
      <div className="pose-grid">
        {POSES.map((name, k) => (
          <button
            key={name}
            className={`pose-card ${pose === k ? "on" : ""}`}
            onClick={() => {
              onPick(k);
              onClose();
            }}
            aria-pressed={pose === k}
          >
            <img src={img(`pose-${name.toLowerCase()}.png`)} alt="" />
            <span>{name}</span>
          </button>
        ))}
      </div>
      <p className="muted small">Just for show: poses never change your score.</p>
    </div>
  );
}

const GRADES: Record<number, { label: string; tone: string; level: number }> = { 1: { label: "Perfect", tone: "good", level: 3 }, 2: { label: "Good", tone: "ok", level: 2 } };
const SIZE_NAMES = ["Fine", "Medium", "Broad"];

export function PaintDock(p: DockProps) {
  const { look, part, patch } = p;
  const [posing, setPosing] = useState(false);
  const grade = GRADES[p.radius] ?? { label: "Sloppy", tone: "warn", level: 1 };
  const reach = ((p.radius + 0.5) * GRID).toFixed(1);
  const brushing = p.tool === "brush";
  const c = brushing ? p.brushPaint : look.paints[part];
  const hue = c >> 3;
  const shade = c & 7;
  const twoTone = patch.backName !== patch.name;
  const set = (paint: number, pattern = look.patterns[part]) => {
    if (brushing) {
      p.setBrushPaint(paint);
      if (p.erasing) p.setErasing(false);
      return;
    }
    const l = { paints: [...look.paints], patterns: [...look.patterns], pose: look.pose };
    l.paints[part] = paint;
    l.patterns[part] = pattern;
    p.setLook(l);
  };
  const hueTrack = `linear-gradient(90deg, ${[...Array(HUES + 1).keys()].map((h) => css(paintOf(h % HUES, shade))).join(",")})`;
  const shadeTrack = `linear-gradient(90deg, ${[...Array(SHADES).keys()].map((s) => css(paintOf(hue, s))).join(",")})`;
  const surface = patch.name.toLowerCase();
  const backdrop = patch.backName.toLowerCase();
  return (
    <div className="dock" role="region" aria-label="Paint yourself">
      <div className="dock-body">
        <BodyDiagram look={look} part={brushing ? undefined : part} onPart={brushing ? undefined : p.setPart} />
        <div className="dock-part">
          {brushing ? "Brush" : PARTS[part]}
          <small>{brushing ? "Drag on your body" : "Click a part"}</small>
        </div>
      </div>

      <div className="dock-mix">
        <div className="dock-head">
          <div className="pat-seg tool-seg" role="radiogroup" aria-label="Paint tool">
            <button className={`chip-btn ${!brushing ? "on" : ""}`} role="radio" aria-checked={!brushing} onClick={() => p.setTool("coat")} title="One colour and pattern per body part">
              <Icon name="all" size={16} /> Base coat
            </button>
            <button
              className={`chip-btn ${brushing ? "on" : ""}`}
              role="radio"
              aria-checked={brushing}
              disabled={!p.canBrush}
              onClick={() => p.setTool("brush")}
              title={p.canBrush ? "Paint free-hand on your body, over the base coat" : "The brush is still loading"}
            >
              <Icon name="brush" size={16} /> Brush
            </button>
          </div>
          <div className={`catch-line ${grade.tone}`} title="Seekers see you as you look now. A ball that lands this close still splashes you: the better your base coat matches, the closer it has to land.">
            <span className="meter" aria-hidden="true">
              {[1, 2, 3].map((k) => (
                <i key={k} className={k <= grade.level ? "on" : ""} />
              ))}
            </span>
            <b>{grade.label}</b> a ball within {reach} m splashes you
          </div>
        </div>
        <div className="targets">
          {brushing ? (
            <span className="on">
              <b>Free-hand</b> · copy what is behind you: edges, shadows, stripes
            </span>
          ) : (
            <>
              <span className="eyebrow">Match</span>
              {twoTone ? (
                <>
                  <span className={part === 3 ? "on" : ""}>
                    <b>Legs</b> · the {surface}
                  </span>
                  <span className={part !== 3 ? "on" : ""}>
                    <b>Head, torso, arms</b> · the {backdrop}
                  </span>
                </>
              ) : (
                <span className="on">
                  <b>Every part</b> · the {surface}
                </span>
              )}
            </>
          )}
        </div>
        <label className="bar">
          <span>Colour</span>
          <input type="range" min={0} max={HUES - 1} value={hue} style={{ background: hueTrack, ["--thumb" as string]: css(c) }} onChange={(e) => set(paintOf(Number(e.target.value), shade))} onPointerUp={p.onPaint} />
        </label>
        <label className="bar">
          <span>Light</span>
          <input type="range" min={0} max={SHADES - 1} value={shade} style={{ background: shadeTrack, ["--thumb" as string]: css(c) }} onChange={(e) => set(paintOf(hue, Number(e.target.value)))} onPointerUp={p.onPaint} />
        </label>
        <div className="dock-row">
          <button
            className={`chip-btn dropper ${p.dropping ? "on" : ""}`}
            onClick={p.onDropper}
            title={`Eyedropper: click the floor, a wall, anything, and your ${brushing ? "brush takes" : `${PARTS[part].toLowerCase()} take`} its colour as you see it`}
            aria-pressed={p.dropping}
            aria-label="Eyedropper"
          >
            <Icon name="dropper" size={16} /> <span>Pick</span>
          </button>
          <span className="sep" />
          {brushing ? (
            <>
              <div className="pat-seg sizes" role="radiogroup" aria-label="Brush size">
                {SIZE_NAMES.map((name, i) => (
                  <button key={name} className={`chip-btn ${!p.erasing && p.brushSize === i ? "on" : ""}`} role="radio" aria-checked={p.brushSize === i} aria-label={`${name} brush`} title={`${name} brush`} onClick={() => (p.setBrushSize(i), p.setErasing(false))}>
                    <i className={`size-dot s${i}`} style={{ background: css(c) }} />
                    <span className="pat-name">{name}</span>
                  </button>
                ))}
              </div>
              <button className={`chip-btn ghost ${p.erasing ? "on" : ""}`} aria-pressed={p.erasing} onClick={() => p.setErasing(!p.erasing)} title="Rub brush paint off, back to the base coat">
                Eraser
              </button>
              <span className="sep" />
              <button className="chip-btn ghost" disabled={!p.undo} onClick={p.onUndo} title="Take back the last stroke" aria-label="Undo the last stroke">
                <Icon name="undo" size={16} />
                <span className="wide"> Undo</span>
              </button>
              <button className="chip-btn ghost" disabled={!p.painted} onClick={p.onClear} title="Wipe all brush paint">
                Wipe
              </button>
            </>
          ) : (
            <>
              <div className="pat-seg" role="radiogroup" aria-label="Pattern">
                {PATTERNS.map((name, i) => (
                  <button key={name} className={`chip-btn ${look.patterns[part] === i ? "on" : ""}`} role="radio" aria-checked={look.patterns[part] === i} aria-label={name} title={name} onClick={() => (set(c, i), p.onPaint())}>
                    <i className={`pat pat-${i}`} style={{ background: css(c) }} />
                    <span className="pat-name">{name}</span>
                  </button>
                ))}
              </div>
              <span className="sep" />
              <button
                className="chip-btn ghost"
                title={`Paint every part like the ${PARTS[part].toLowerCase()}`}
                onClick={() => {
                  p.setLook({ ...look, paints: look.paints.map(() => c), patterns: look.patterns.map(() => look.patterns[part]) });
                  p.onPaint();
                }}
              >
                <Icon name="all" size={16} /> All<span className="wide"> parts</span>
              </button>
            </>
          )}
        </div>
      </div>

      <div className="dock-go">
        <button className={`pose-cycle ${posing ? "on" : ""}`} onClick={() => setPosing(!posing)} title="Pick a pose (just for show)" aria-label={`Pose: ${POSES[look.pose]}. Pick a pose`} aria-expanded={posing}>
          <img src={img(`pose-${POSES[look.pose].toLowerCase()}.png`)} alt="" />
          <span>
            <span className="eyebrow">Pose</span>
            {POSES[look.pose]}
          </span>
          <Icon name="chevron" size={16} />
        </button>
        {posing && <PosePicker pose={look.pose} onPick={p.setPose} onClose={() => setPosing(false)} />}
        <div className="dock-tools">
          <button className="chip-btn ghost turn" onClick={() => p.onTurn(1)} title="Turn left (A)" aria-label="Turn left">
            <Icon name="undo" size={16} />
          </button>
          <button className="chip-btn ghost turn flip" onClick={() => p.onTurn(-1)} title="Turn right (D)" aria-label="Turn right">
            <Icon name="undo" size={16} />
          </button>
          <button className={`chip-btn ghost ${p.mini ? "on" : ""}`} aria-pressed={p.mini} onClick={() => p.setMini(!p.mini)} title="Shrink: smaller to spot, same splash zone">
            Mini
          </button>
        </div>
        <button className="btn big go" disabled={p.busy || p.seeds < p.cost} onClick={p.onHide}>
          <Icon name="lock" size={20} /> Hide here
          <span className="cost">
            <Icon name="seed" size={15} /> {p.cost}
          </span>
        </button>
        <button className="link-btn" onClick={p.onStepOff}>
          <Icon name="down" size={15} /> Step off
        </button>
      </div>
    </div>
  );
}
