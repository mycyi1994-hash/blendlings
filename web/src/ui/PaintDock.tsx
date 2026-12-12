// The paint dock: shown once you settle to hide. Pick a part (on the diagram or on your 3D body), mix its colour
// and light by eye, pick its pattern, strike a pose, hide.
import { useState } from "react";
import { GRID, HUES, PARTS, PATTERNS, POSES, SHADES, paintHsl, paintOf, type Look, type Patch } from "../game/room.ts";
import { Icon } from "./icons.tsx";
import { L, tr } from "../i18n.ts";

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
    <svg className="body-diagram" width={size} height={(size * 140) / 100} viewBox="0 0 100 140" role="group" aria-label={L("Body parts", "몸 부위")}>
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
          aria-label={tr(PARTS[k])}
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
/** What the brush mode draws with. erase rubs brush paint off with the brush's shape. */
export type Draw = "brush" | "fill" | "spray" | "line" | "erase";
const DRAWS: { id: Draw; icon: "brush" | "bucket" | "spray" | "line" | "eraser"; name: string; tip: string }[] = [
  { id: "brush", icon: "brush", name: L("Brush", "붓"), tip: L("Brush: drag on your body to paint free-hand", "붓: 몸 위를 드래그해서 자유롭게 칠해요") },
  { id: "fill", icon: "bucket", name: L("Fill", "페인트통"), tip: L("Paint bucket: click a patch and it fills up to the next stroke", "페인트통: 한 곳을 클릭하면 다른 선에 막힐 때까지 채워요") },
  { id: "spray", icon: "spray", name: L("Spray", "스프레이"), tip: L("Spray: specks of paint, thicker the longer you stay (gravel, grass, shadows)", "스프레이: 점점이 뿌려요. 오래 머물수록 진해져요 (자갈, 풀, 그림자)") },
  { id: "line", icon: "line", name: L("Line", "직선"), tip: L("Line: drag for a straight stroke (the gaps between boards, edges)", "직선: 드래그해서 곧은 선을 그어요 (널빤지 틈, 모서리)") },
  { id: "erase", icon: "eraser", name: L("Eraser", "지우개"), tip: L("Eraser: rub brush paint off, back to the base coat", "지우개: 붓칠을 지워 밑칠로 되돌려요") },
];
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
  draw: Draw;
  setDraw: (d: Draw) => void;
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
    <div className="pose-pop" role="dialog" aria-label={L("Pick a pose", "포즈 고르기")}>
      <span className="eyebrow">{L("Pose", "포즈")}</span>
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
            <span>{tr(name)}</span>
          </button>
        ))}
      </div>
      <p className="muted small">{L("Just for show: poses never change your score.", "보기용이에요. 포즈는 점수에 영향이 없어요.")}</p>
    </div>
  );
}

const GRADES: Record<number, { label: string; tone: string; level: number }> = { 1: { label: L("Perfect", "완벽"), tone: "good", level: 3 }, 2: { label: L("Good", "좋음"), tone: "ok", level: 2 } };
const SIZE_NAMES = ["Fine", "Medium", "Broad"];
const SIZE_KO = ["가는", "중간", "굵은"];

export function PaintDock(p: DockProps) {
  const { look, part, patch } = p;
  const [posing, setPosing] = useState(false);
  /** Phones: the paint controls fold away so you can see your whole body (you can still paint with the tool in hand). */
  const [folded, setFolded] = useState(false);
  /** The basics (part, colour, light, pattern, pick, hide) are always out; brush tools, pose, turning, mini and
   *  painting every part at once fold into More. */
  const [more, setMore] = useState(false);
  const grade = GRADES[p.radius] ?? { label: L("Sloppy", "엉성"), tone: "warn", level: 1 };
  const reach = ((p.radius + 0.5) * GRID).toFixed(1);
  const brushing = p.tool === "brush";
  const toggleMore = () => {
    if (more && brushing) p.setTool("coat");
    setMore(!more);
  };
  const c = brushing ? p.brushPaint : look.paints[part];
  const hue = c >> 3;
  const shade = c & 7;
  const twoTone = patch.backName !== patch.name;
  const set = (paint: number, pattern = look.patterns[part]) => {
    if (brushing) {
      p.setBrushPaint(paint);
      if (p.draw === "erase") p.setDraw("brush");
      return;
    }
    const l = { paints: [...look.paints], patterns: [...look.patterns], pose: look.pose };
    l.paints[part] = paint;
    l.patterns[part] = pattern;
    p.setLook(l);
  };
  const hueTrack = `linear-gradient(90deg, ${[...Array(HUES + 1).keys()].map((h) => css(paintOf(h % HUES, shade))).join(",")})`;
  const shadeTrack = `linear-gradient(90deg, ${[...Array(SHADES).keys()].map((s) => css(paintOf(hue, s))).join(",")})`;
  const surface = L(patch.name.toLowerCase(), tr(patch.name));
  const backdrop = L(patch.backName.toLowerCase(), tr(patch.backName));
  const partName = L(PARTS[part].toLowerCase(), tr(PARTS[part]));
  // what the part you are painting is scored against: the legs against the floor, the rest against what is behind
  const target = part === 3 || !twoTone ? surface : backdrop;
  return (
    <div className={`dock ${folded ? "folded" : ""}`} role="region" aria-label={L("Paint yourself", "몸 칠하기")}>
      <button className="dock-fold" onClick={() => setFolded(!folded)} aria-expanded={!folded} aria-label={folded ? L("Show the paint controls", "칠하기 도구 펼치기") : L("Fold the paint controls away", "칠하기 도구 접기")}>
        <Icon name="chevron" size={18} />
      </button>
      <div className="dock-body">
        <BodyDiagram look={look} part={brushing ? undefined : part} onPart={brushing ? undefined : p.setPart} />
        <div className="dock-part">
          {brushing ? DRAWS.find((d) => d.id === p.draw)!.name : tr(PARTS[part])}
          <small>{brushing ? (p.draw === "fill" ? L("Click on your body", "몸을 클릭하세요") : L("Drag on your body", "몸 위를 드래그하세요")) : L("Click a part", "부위를 클릭하세요")}</small>
        </div>
      </div>

      <div className="dock-mix">
        <div className="dock-head">
          {/* one row of tools: the base coat (one colour and pattern per part), then what draws on top of it */}
          {more && (
            <div className="pat-seg tools" role="radiogroup" aria-label={L("Paint tool", "칠하기 도구")}>
            <button className={`chip-btn ${!brushing ? "on" : ""}`} role="radio" aria-checked={!brushing} aria-label={L("Base coat", "밑칠")} onClick={() => p.setTool("coat")} title={L("Base coat: one colour and pattern per body part. This is what the contract scores", "밑칠: 부위마다 색 하나와 무늬 하나. 컨트랙트가 점수를 매기는 건 이 밑칠이에요")}>
              <Icon name="all" size={16} />
              <span className="pat-name">{L("Base coat", "밑칠")}</span>
            </button>
            <i className="tool-sep" />
            {DRAWS.map((d) => {
              const on = brushing && p.draw === d.id;
              return (
                <button
                  key={d.id}
                  className={`chip-btn ${on ? "on" : ""}`}
                  role="radio"
                  aria-checked={on}
                  aria-label={d.name}
                  title={p.canBrush ? d.tip : L("The brush is still loading", "붓을 아직 불러오는 중이에요")}
                  disabled={!p.canBrush}
                  onClick={() => {
                    if (p.draw !== d.id) p.setDraw(d.id);
                    if (!brushing) p.setTool("brush");
                  }}
                >
                  <Icon name={d.icon} size={16} />
                  {on && <span className="pat-name">{d.name}</span>}
                </button>
              );
            })}
            </div>
          )}
          <div className={`catch-line ${grade.tone}`} title={L(`Seekers see you as you look now. A ball that lands within ${reach} m still splashes you: the better your base coat matches, the closer it has to land.`, `술래에게는 지금 보이는 모습 그대로 보여요. ${reach} m 안에 떨어진 볼에는 맞아요. 밑칠이 배경과 잘 맞을수록 더 가까이 떨어져야 해요.`)}>
            <span className="meter" aria-hidden="true">
              {[1, 2, 3].map((k) => (
                <i key={k} className={k <= grade.level ? "on" : ""} />
              ))}
            </span>
            <b>{grade.label}</b> {brushing ? L(`a ball within ${reach} m splashes you`, `${reach} m 안에 떨어진 볼에 맞아요`) : L(`${PARTS[part]}: match the ${target}`, `${tr(PARTS[part])}: ${target} 색에 맞추기`)}
          </div>
        </div>
        <label className="bar">
          <span>{L("Colour", "색")}</span>
          <input type="range" min={0} max={HUES - 1} value={hue} style={{ background: hueTrack, ["--thumb" as string]: css(c) }} onChange={(e) => set(paintOf(Number(e.target.value), shade))} onPointerUp={p.onPaint} />
        </label>
        <label className="bar">
          <span>{L("Light", "밝기")}</span>
          <input type="range" min={0} max={SHADES - 1} value={shade} style={{ background: shadeTrack, ["--thumb" as string]: css(c) }} onChange={(e) => set(paintOf(hue, Number(e.target.value)))} onPointerUp={p.onPaint} />
        </label>
        <div className="dock-row">
          <button
            className={`chip-btn dropper ${p.dropping ? "on" : ""}`}
            onClick={p.onDropper}
            title={L(`Eyedropper: click the floor, a wall, anything, and your ${brushing ? "brush takes" : `${PARTS[part].toLowerCase()} take`} its colour as you see it`, `스포이트: 바닥, 벽, 무엇이든 클릭하면 ${brushing ? "붓" : partName}에 보이는 그대로의 색을 가져와요`)}
            aria-pressed={p.dropping}
            aria-label={L("Eyedropper", "스포이트")}
          >
            <Icon name="dropper" size={16} /> <span>{L("Pick", "색 따기")}</span>
          </button>
          <span className="sep" />
          {brushing ? (
            <>
              <div className={`pat-seg sizes ${p.draw === "fill" ? "off" : ""}`} role="radiogroup" aria-label={L("Brush size", "붓 굵기")}>
                {SIZE_NAMES.map((name, i) => (
                  <button key={name} className={`chip-btn ${p.brushSize === i ? "on" : ""}`} role="radio" aria-checked={p.brushSize === i} aria-label={L(`${name} brush`, `${SIZE_KO[i]} 붓`)} title={p.draw === "fill" ? L("The bucket has no size", "페인트통은 굵기가 없어요") : L(`${name} brush`, `${SIZE_KO[i]} 붓`)} disabled={p.draw === "fill"} onClick={() => p.setBrushSize(i)}>
                    <i className={`size-dot s${i}`} style={{ background: p.draw === "erase" ? "var(--ink-2)" : css(c) }} />
                    <span className="pat-name">{L(name, SIZE_KO[i])}</span>
                  </button>
                ))}
              </div>
              <span className="sep" />
              <button className="chip-btn ghost" disabled={!p.undo} onClick={p.onUndo} title={L("Take back the last stroke", "마지막 붓질 되돌리기")} aria-label={L("Undo the last stroke", "마지막 붓질 되돌리기")}>
                <Icon name="undo" size={16} />
                <span className="wide"> {L("Undo", "되돌리기")}</span>
              </button>
              <button className="chip-btn ghost" disabled={!p.painted} onClick={p.onClear} title={L("Wipe all brush paint", "붓칠 모두 지우기")}>
                {L("Wipe", "모두 지우기")}
              </button>
            </>
          ) : (
            <>
              <div className="pat-seg" role="radiogroup" aria-label={L("Pattern", "무늬")}>
                {PATTERNS.map((name, i) => (
                  <button key={name} className={`chip-btn ${look.patterns[part] === i ? "on" : ""}`} role="radio" aria-checked={look.patterns[part] === i} aria-label={tr(name)} title={tr(name)} onClick={() => (set(c, i), p.onPaint())}>
                    <i className={`pat pat-${i}`} style={{ background: css(c) }} />
                    <span className="pat-name">{tr(name)}</span>
                  </button>
                ))}
              </div>
              {more && <span className="sep" />}
              {more && (
              <button
                className="chip-btn ghost"
                title={L(`Paint every part like the ${PARTS[part].toLowerCase()}`, `모든 부위를 ${partName}처럼 칠하기`)}
                onClick={() => {
                  p.setLook({ ...look, paints: look.paints.map(() => c), patterns: look.patterns.map(() => look.patterns[part]) });
                  p.onPaint();
                }}
              >
                <Icon name="all" size={16} /> {L("All", "전체")}<span className="wide">{L(" parts", " 부위")}</span>
              </button>
              )}
            </>
          )}
        </div>
      </div>

      <div className={`dock-go ${more ? "more" : ""}`}>
        {more && (
        <>
        <button className={`pose-cycle ${posing ? "on" : ""}`} onClick={() => setPosing(!posing)} title={L("Pick a pose (just for show)", "포즈 고르기 (보기용)")} aria-label={L(`Pose: ${POSES[look.pose]}. Pick a pose`, `포즈: ${tr(POSES[look.pose])}. 포즈 고르기`)} aria-expanded={posing}>
          <img src={img(`pose-${POSES[look.pose].toLowerCase()}.png`)} alt="" />
          <span>
            <span className="eyebrow">{L("Pose", "포즈")}</span>
            {tr(POSES[look.pose])}
          </span>
          <Icon name="chevron" size={16} />
        </button>
        {posing && <PosePicker pose={look.pose} onPick={p.setPose} onClose={() => setPosing(false)} />}
        <div className="dock-tools">
          <button className="chip-btn ghost turn" onClick={() => p.onTurn(1)} title={L("Turn left (A)", "왼쪽으로 돌기 (A)")} aria-label={L("Turn left", "왼쪽으로 돌기")}>
            <Icon name="undo" size={16} />
          </button>
          <button className="chip-btn ghost turn flip" onClick={() => p.onTurn(-1)} title={L("Turn right (D)", "오른쪽으로 돌기 (D)")} aria-label={L("Turn right", "오른쪽으로 돌기")}>
            <Icon name="undo" size={16} />
          </button>
          <button className={`chip-btn ghost ${p.mini ? "on" : ""}`} aria-pressed={p.mini} onClick={() => p.setMini(!p.mini)} title={L("Shrink: smaller to spot, same splash zone", "작아지기: 눈에 덜 띄지만 맞는 범위는 같아요")}>
            {L("Mini", "미니")}
          </button>
        </div>
        </>
        )}
        <button className={`chip-btn ghost more-btn ${more ? "on" : ""}`} aria-expanded={more} onClick={toggleMore} title={L("Brush, bucket, spray and line; pose, turn and mini", "붓·페인트통·스프레이·직선, 포즈, 돌기, 미니")}>
          <Icon name="brush" size={16} /> {more ? L("Fewer tools", "간단히") : L("More", "더 꾸미기")}
        </button>
        <button className="btn big go" disabled={p.busy || p.seeds < p.cost} onClick={p.onHide}>
          <Icon name="lock" size={20} /> {L("Hide here", "여기 숨기")}
          <span className="cost">
            <Icon name="seed" size={15} /> {p.cost}
          </span>
        </button>
        <button className="link-btn" onClick={p.onStepOff}>
          <Icon name="down" size={15} /> {L("Step off", "내려오기")}
        </button>
      </div>
    </div>
  );
}
