// The waiting room: about 20 seconds before you enter the map, while the map is built, the models load and every
// shader is compiled, so the game does not stall when you get there.
import { useEffect, useState } from "react";
import { Icon } from "./icons.tsx";
import { L, msg } from "../i18n.ts";

export const WAIT_SECONDS = 20;
const BOTS = ["Mossy", "Pip", "Fern", "Clover", "Pebble", "Dune", "Petal", "Sprig", "Juniper", "Rook"];
const DOTS = ["#ffc93c", "#ff8fa3", "#7ee0c8", "#a99bff", "#ffb36b", "#8fd16a", "#6cc6ff", "#f08ad8", "#c9b27a", "#9aa3ff"];
const TIPS = [
  L("Hold Space at a wall to climb it. Let go and you hang right there.", "벽 앞에서 Space를 누르고 있으면 벽을 타요. 떼면 그 자리에 매달려요."),
  L("Paint each part against what is behind it: legs match the surface, the rest matches the backdrop.", "부위마다 뒤에 보이는 것에 맞춰 칠하세요. 다리는 바닥, 나머지는 뒷배경이에요."),
  L("The bucket fills a whole patch, the spray leaves specks, the line draws the gaps between boards.", "페인트통은 한 면을 통째로, 스프레이는 점점이, 직선은 널빤지 사이 틈을 그릴 때 좋아요."),
  L("Seekers look into rooms in secret. Not even the chain knows which ones.", "술래는 몰래 방을 들여다봐요. 어느 방인지는 체인도 몰라요."),
  L("Small and slim: squeeze behind furniture where nobody looks.", "작고 날씬하니까, 아무도 안 보는 가구 뒤에 끼어 보세요."),
  L("Your spot and your paint are encrypted onchain. Only a hit reveals you.", "숨은 자리와 색칠은 온체인에서 암호화돼요. 맞아야만 공개돼요."),
];

/** hiders: on Sepolia, who hides in the room right now, read from the chain (null: still reading; undefined: not Sepolia). */
export function WaitingRoom(props: { load: { k: number; step: string }; title: string; practice: boolean; hiders?: string[] | null; onEnter: () => void }) {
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
        <p className="w-sub">{L("Waiting room", "대기실")} · {props.title}</p>
        <div className="w-main">
          <div className="w-clock">
            <svg viewBox="0 0 120 120" width="132" height="132" aria-hidden>
              <circle cx="60" cy="60" r="52" className="w-track" />
              <circle cx="60" cy="60" r="52" className="w-fill" strokeDasharray={ring} strokeDashoffset={ring * Math.min(1, elapsed / WAIT_SECONDS)} />
            </svg>
            <div className="w-num">
              {left > 0 ? left : loaded ? <Icon name="check" size={40} /> : "…"}
              <span>{left > 0 ? L("seconds", "초") : loaded ? L("go", "출발") : L("loading", "불러오는 중")}</span>
            </div>
          </div>
          <img className="w-body" src={`${import.meta.env.BASE_URL}img/blendling.png`} alt="" />
        </div>
        <div className="w-load">
          <div className="w-bar">
            <i style={{ width: `${Math.round(props.load.k * 100)}%` }} />
          </div>
          <span>{loaded ? L("Map ready", "지도 준비 완료") : `${msg(props.load.step)}…`}</span>
        </div>
        {props.hiders !== undefined && (
          <>
            <p className="w-who">
              {props.hiders === null
                ? L("Reading the room on Sepolia…", "Sepolia에서 방을 읽는 중…")
                : props.hiders.length
                  ? L(`${props.hiders.length} hiding in this room right now`, `지금 이 방에 ${props.hiders.length}명이 숨어 있어요`)
                  : L("Nobody hides here yet. Be the first, then invite a friend to find you", "아직 아무도 안 숨었어요. 먼저 숨고, 친구를 초대해 찾게 해 보세요")}
            </p>
            {!!props.hiders?.length && (
              <div className="w-players">
                {props.hiders.map((h, i) => (
                  <span className="w-p" key={h + i}>
                    <i style={{ background: DOTS[i % DOTS.length] }} /> {h}
                  </span>
                ))}
              </div>
            )}
          </>
        )}
        {props.practice && <p className="w-who">{L("Bot match: these players are bots", "봇전: 상대는 모두 봇이에요")}</p>}
        {props.practice && (
          <div className="w-players">
            <span className="w-p me">
              <i style={{ background: "#20b2a2" }} /> {L("You", "나")}
            </span>
            {joined.map((b, i) => (
              <span className="w-p" key={b}>
                <i style={{ background: DOTS[i] }} /> {b}
              </span>
            ))}
          </div>
        )}
        <p className="w-tip">{tip}</p>
        {loaded && left > 0 && (
          <button className="w-skip" onClick={props.onEnter}>
            {L("Enter now", "지금 들어가기")} <Icon name="arrow" size={16} />
          </button>
        )}
      </div>
    </section>
  );
}
