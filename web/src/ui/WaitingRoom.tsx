// The waiting room: about 20 seconds before you enter the map, while the map is built, the models load and every
// shader is compiled, so the game does not stall when you get there.
import { useEffect, useState } from "react";
import { Icon } from "./icons.tsx";

export const WAIT_SECONDS = 20;
const BOTS = ["Mossy", "Pip", "Fern", "Clover", "Pebble", "Dune", "Petal", "Sprig", "Juniper", "Rook"];
const DOTS = ["#ffc93c", "#ff8fa3", "#7ee0c8", "#a99bff", "#ffb36b", "#8fd16a", "#6cc6ff", "#f08ad8", "#c9b27a", "#9aa3ff"];
const TIPS = [
  "Hold Space at a wall to climb it. Let go and you hang right there.",
  "Paint each part against what is behind it: legs match the surface, the rest matches the backdrop.",
  "Seekers scan areas in secret. Not even the chain knows which ones.",
  "Small and slim: squeeze behind furniture where nobody looks.",
  "Your spot and your paint are encrypted onchain. Only a hit reveals you.",
];

export function WaitingRoom(props: { load: { k: number; step: string }; title: string; practice: boolean; onEnter: () => void }) {
  const [start] = useState(() => Date.now());
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, []);
  const elapsed = (now - start) / 1000;
  const left = Math.max(0, Math.ceil(WAIT_SECONDS - elapsed));
  const loaded = props.load.k >= 1;
  useEffect(() => {
    if (loaded && left === 0) props.onEnter();
  }, [loaded, left]);
  // practice bots drop in one by one
  const joined = props.practice ? BOTS.slice(0, Math.min(BOTS.length, 1 + Math.floor(elapsed / 1.7))) : [];
  const tip = TIPS[Math.floor(elapsed / 6) % TIPS.length];
  const ring = 2 * Math.PI * 52;
  return (
    <section className="waiting" aria-live="polite">
      <div className="w-card">
        <h1 className="w-logo">Blendlings</h1>
        <p className="w-sub">Waiting room · {props.title}</p>
        <div className="w-main">
          <div className="w-clock">
            <svg viewBox="0 0 120 120" width="132" height="132" aria-hidden>
              <circle cx="60" cy="60" r="52" className="w-track" />
              <circle cx="60" cy="60" r="52" className="w-fill" strokeDasharray={ring} strokeDashoffset={ring * Math.min(1, elapsed / WAIT_SECONDS)} />
            </svg>
            <div className="w-num">
              {left > 0 ? left : loaded ? <Icon name="check" size={40} /> : "…"}
              <span>{left > 0 ? "seconds" : loaded ? "go" : "loading"}</span>
            </div>
          </div>
          <img className="w-body" src={`${import.meta.env.BASE_URL}img/blendling.png`} alt="" />
        </div>
        <div className="w-load">
          <div className="w-bar">
            <i style={{ width: `${Math.round(props.load.k * 100)}%` }} />
          </div>
          <span>{loaded ? "Map ready" : `${props.load.step}…`}</span>
        </div>
        {props.practice && (
          <div className="w-players">
            <span className="w-p me">
              <i style={{ background: "#20b2a2" }} /> You
            </span>
            {joined.map((b, i) => (
              <span className="w-p" key={b}>
                <i style={{ background: DOTS[i] }} /> {b}
              </span>
            ))}
          </div>
        )}
        <div className="w-keys">
          <span><b>WASD</b> walk</span>
          <span><b>Shift</b> run</span>
          <span><b>Space</b> jump · hold at a wall to climb</span>
          <span><b>E</b> stick to a surface</span>
          <span><b>M</b> map</span>
          <span><b>V</b> view</span>
        </div>
        <p className="w-tip">{tip}</p>
        {loaded && left > 0 && (
          <button className="link-btn w-skip" onClick={props.onEnter}>
            Enter now
          </button>
        )}
      </div>
    </section>
  );
}
