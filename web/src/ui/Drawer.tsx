// The room drawer: who hides, the public feed, the leaderboard, and what the chain sees.
import { type View } from "./useGame.ts";
import { type Peek } from "../chain/peek.ts";
import { Icon } from "./icons.tsx";
import { L, msg } from "../i18n.ts";

/** early: Sepolia before a wallet is connected, the room as a public node reports it (the same read as the title's count). */
export function Drawer({ view, early, cipher, setCipher, onClose }: { view: View; early?: Peek | null; cipher: boolean; setCipher: (b: boolean) => void; onClose: () => void }) {
  const slots: View["slots"] = early ? view.slots.map((_, i) => (early[i] ? { label: early[i].name, bounty: early[i].bounty, mine: false } : null)) : view.slots;
  return (
    <aside className="drawer" aria-label={L("Room activity", "방 소식")}>
      <div className="drawer-head">
        <h3>{L("The room", "방")}</h3>
        <button className="round small" onClick={onClose} aria-label={L("Close", "닫기")}>
          <Icon name="close" size={18} />
        </button>
      </div>
      <ul className="slots-list">
        {slots.map((s, i) => (
          <li key={i} className={s ? (s.mine ? "me" : "") : "empty"}>
            <span>{s ? (s.mine ? L("You", "나") : s.label) : L("Empty spot", "빈자리")}</span>
            {s && (
              <b>
                <Icon name="seed" size={14} /> {s.bounty}
              </b>
            )}
          </li>
        ))}
      </ul>
      {view.leaders.some((l) => l.catches || l.escapes) && (
        <>
          <h4>{L("Leaders", "순위")}</h4>
          <ol className="leaders">
            {view.leaders.slice(0, 5).map((l, i) => (
              <li key={i} className={l.me ? "me" : ""}>
                <span>{l.name}</span>
                <span>
                  <Icon name="target" size={14} /> {l.catches} <Icon name="exit" size={14} /> {l.escapes}
                </span>
              </li>
            ))}
          </ol>
        </>
      )}
      <h4>{L("Latest", "최근 소식")}</h4>
      <ul className="news">
        {early && view.feed.length === 0 && <li>{L("Connect a wallet to see the catches and escapes so far.", "지갑을 연결하면 지금까지 잡힌 사람과 빠져나간 사람이 보여요.")}</li>}
        {view.feed.slice(0, 8).map((f) => (
          <li key={f.id} className={f.kind}>
            {msg(f.text)}
          </li>
        ))}
      </ul>
      <label className="switch">
        <input type="checkbox" checked={cipher} onChange={(e) => setCipher(e.target.checked)} />
        <span /> {L("Show what the chain sees", "체인이 보는 화면 보기")}
      </label>
    </aside>
  );
}
