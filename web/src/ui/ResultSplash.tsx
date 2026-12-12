// What a round of paint balls found.
import { SEEK_COST, type CaughtInfo, type SeekResult } from "../game/engine.ts";
import { Icon } from "./icons.tsx";
import { BodyDiagram } from "./PaintDock.tsx";
import { L } from "../i18n.ts";
import { where, type Kind } from "./bits.tsx";

export function ResultSplash({ res, onDone, onAgain, onReplay, onShare }: { res: { kinds: Kind[]; r: SeekResult; gone: string[]; looks: number }; onDone: () => void; onAgain?: () => void; onReplay?: () => void; onShare?: () => void }) {
  const { r, kinds } = res;
  const total = r.caught.reduce((a, c) => a + c.bounty, 0);
  const rustled = kinds.filter((k) => k === "rustle").length;
  const hit = r.caught.length > 0;
  // this round only: the bounties you took minus the fees of the rooms you looked into (scans were paid when you
  // made them)
  const net = total - SEEK_COST * res.looks;
  return (
    <div className={`sheet splash ${hit ? "good" : "bad"}`} role="status">
      <div className="splash-medal">
        <Icon name={hit ? "target" : "close"} size={30} />
      </div>
      <div className="splash-word">{hit ? L("Caught!", "잡았다!") : L("Missed", "놓쳤어요")}</div>
      <p className="splash-sub">{hit ? L(`You splattered ${r.caught.length === 1 ? "a hidden Blendling" : `${r.caught.length} hidden Blendlings`}.`, `숨은 블렌들링 ${r.caught.length}명을 맞혔어요.`) : L("No ball landed on anyone. Your fee went to the hiders, and nobody saw where you aimed.", "아무도 맞지 않았어요. 낸 요금은 숨은 사람들에게 갔고, 어디를 겨냥했는지는 아무도 못 봤어요.")}</p>
      <div className="splash-stats">
        <div>
          <b>{kinds.length}</b>
          <span>{L("Balls", "볼")}</span>
        </div>
        <div>
          <b>{r.caught.length}</b>
          <span>{L("Found", "찾음")}</span>
        </div>
        <div>
          <b className={net >= 0 ? "plus" : "minus"}>
            {net >= 0 ? "+" : "−"}
            {Math.abs(net)}
          </b>
          <span>{L("Seeds", "씨앗")}</span>
        </div>
      </div>
      {hit && (
        <ul className="caught">
          {r.caught.map((c: CaughtInfo, i) => (
            <li key={i}>
              <BodyDiagram look={c} size={30} />
              <span>
                <b>{c.name}</b> {L(`on the ${where(c.region)}`, `· ${where(c.region)}`)}
              </span>
              <span className="cost">
                <Icon name="seed" size={13} /> +{c.bounty}
              </span>
            </li>
          ))}
        </ul>
      )}
      {hit && (onReplay || onShare) && (
        <div className="two splash-extra">
          {onReplay && (
            <button className="btn ghost" onClick={onReplay}>
              <Icon name="replay" size={18} /> {L("Watch again", "다시 보기")}
            </button>
          )}
          {onShare && (
            <button className="btn ghost" onClick={onShare}>
              <Icon name="share" size={18} /> {L("Share on X", "X에 공유")}
            </button>
          )}
        </div>
      )}
      {res.gone.length > 0 && (
        <p className="rustle">
          <b>{res.gone.join(L(" and ", ", "))}</b> {L("got away: gone, or caught by someone else, before your balls reached the contract. Its verdict is the one that counts.", "놓쳤어요: 내 볼이 컨트랙트에 닿기 전에 떠났거나 다른 사람에게 잡혔어요. 컨트랙트의 판정이 최종이에요.")}
        </p>
      )}
      {rustled > 0 && (
        <p className="rustle">
          {L(
            <>
              <b>{rustled}</b> ball{rustled > 1 ? "s" : ""} landed in an 8 m square where someone hides. Marked <b>?</b> on your map.
            </>,
            <>
              볼 <b>{rustled}</b>개가 누군가 숨어 있는 8 m 칸 안에 떨어졌어요. 지도에 <b>?</b>로 표시돼요.
            </>,
          )}
        </p>
      )}
      {onAgain ? (
        <div className="two splash-go">
          <button className="btn big ghost" onClick={onDone}>
            {L("Back to the room", "방으로 돌아가기")}
          </button>
          <button className="btn big again" onClick={onAgain}>
            <Icon name="target" size={20} /> {L("Seek again", "한 판 더")}
          </button>
        </div>
      ) : (
        <button className="btn big" onClick={onDone}>
          {L("Back to the room", "방으로 돌아가기")}
        </button>
      )}
    </div>
  );
}
