// The title screen: the way into Online, the welcome, and the two choices (hide, seek).
import { useEffect, useState } from "react";
import { HIDE_STAKE, SEEK_COST } from "../game/engine.ts";
import { POSES } from "../game/room.ts";
import { CONTRACT, SOLO, hasContract } from "../chain/browser.ts";
import { type Peek } from "../chain/peek.ts";
import { relayerHealth, type Health } from "../chain/status.ts";
import { type Wallet } from "../chain/wallets.ts";
import { grade, type Mode, type View } from "./useGame.ts";
import { Icon } from "./icons.tsx";
import { BodyDiagram } from "./PaintDock.tsx";
import { L, tr } from "../i18n.ts";
import { where } from "./bits.tsx";
import { GasNote, WalletPicker } from "./Wallets.tsx";

/** Online only: how the Zama relayer is doing, asked when the lobby opens and once a minute while it is in front. */
function useRelayer(on: boolean): Health | null {
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => {
    if (!on) return;
    let here = true;
    const ask = () => !document.hidden && relayerHealth().then((h) => here && setHealth(h));
    ask();
    const t = setInterval(ask, 60_000);
    return () => {
      here = false;
      clearInterval(t);
    };
  }, [on]);
  return on ? health : null;
}

/** The most Blendlings the house hides at once (BlendlingsSolo's MAX_HOUSE). */
const MAX_HOUSE = 3;

export function Title(props: {
  mode: Mode;
  setMode: (m: Mode) => void;
  view: View;
  busy: boolean;
  needsWallet: boolean;
  onConnect: (w: Wallet) => void;
  onJoin: () => void;
  onHide: () => void;
  onSeek: () => void;
  /** Solo: ask the house to hide a Blendling. */
  onHouseHide: () => void;
  onSlip: () => void;
  onResolve: () => void;
  onShowMine: () => void;
  onRoom: () => void;
  /** Sepolia before a wallet is connected: who hides in the room, read without a wallet (null: not read yet). */
  peek: Peek | null;
  onInvite: () => void;
  /** Your first seek is still ahead (the first-round steps have not been done): point the way in. */
  firstSeek?: boolean;
}) {
  const { view, busy } = props;
  const m = view.mine;
  // on Sepolia a hider must stay hidden a couple of minutes before slipping away counts
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    if (!m?.escapeAt) return;
    const t = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(t);
  }, [m?.escapeAt]);
  const wait = m?.escapeAt ? Math.max(0, Math.ceil(m.escapeAt + 3 - now)) : 0;
  const g = m ? grade(m.radius) : null;
  const solo = props.mode === "sepolia" && SOLO;
  const relayer = useRelayer(props.mode === "sepolia" && hasContract());
  // before a wallet is connected the room is read from a public node, so the count is real from the first second
  const early = props.needsWallet && props.peek ? props.peek : null;
  const hiding = early ? early.length : view.slots.filter(Boolean).length;
  const dots = early ? [...Array(Math.max(6, early.length)).keys()].map((i) => (i < early.length ? "on" : "")) : view.slots.map((s) => (s ? (s.mine ? "me" : "on") : ""));
  return (
    <>
      <section className="title">
        <span className="eyebrow">
          <Icon name={props.mode === "practice" ? "users" : "lock"} size={13} />{" "}
          {props.mode === "practice" ? L("Bot match · practice, no chain", "봇전 · 체인 없이 연습") : solo ? L("Solo · the contract hides, you seek", "혼자 · 컨트랙트가 숨고, 내가 찾기") : L("Hide-and-seek, encrypted onchain", "온체인 암호화 숨바꼭질")}
        </span>
        <h1 className="logo">
          {"Blendlings".split("").map((ch, i) => (
            <span key={i} style={{ animationDelay: `${i * 60}ms` }}>
              {ch}
            </span>
          ))}
        </h1>
        <p className="tagline">
          {props.mode === "practice"
            ? L("Paint yourself. Vanish. The bots come looking.", "몸을 칠하고, 사라지세요. 봇들이 찾으러 와요.")
            : solo
              ? L("The house hides where onchain randomness says. Nobody knows where. Not even us.", "체인 위 난수가 정한 곳에 집이 숨어요. 어디인지 아무도 몰라요. 만든 우리도요.")
              : L("Paint yourself. Vanish. Even the chain can't see you.", "몸을 칠하고, 사라지세요. 체인조차 당신을 못 봐요.")}
        </p>

        {props.needsWallet ? (
          <div className="sheet">
            <h3>
              <Icon name="wallet" /> {L("Play on Sepolia", "Sepolia에서 플레이")}
            </h3>
            {!hasContract() ? (
              <p className="muted">
                {L(
                  <>
                    No contract yet. <a href={`${import.meta.env.BASE_URL}deploy.html${SOLO ? "?solo" : ""}`}>Deploy one with your wallet</a> or play the bot match.
                  </>,
                  <>
                    아직 컨트랙트가 없어요. <a href={`${import.meta.env.BASE_URL}deploy.html${SOLO ? "?solo" : ""}`}>내 지갑으로 배포</a>하거나 봇전으로 플레이하세요.
                  </>,
                )}
              </p>
            ) : (
              <WalletPicker busy={busy} onPick={props.onConnect} />
            )}
          </div>
        ) : props.mode === "sepolia" && !view.joined ? (
          <div className="sheet">
            <h3>{L("Welcome", "환영해요")}</h3>
            <p className="muted">{L("Starter seeds are game points with no value.", "시작 씨앗은 가치가 없는 게임 점수예요.")}</p>
            <GasNote gas={view.gas} account={view.account} />
            <button className="btn big" disabled={busy || view.gas === "none"} onClick={props.onJoin}>
              <Icon name="seed" /> {L("Claim 300 seeds", "씨앗 300개 받기")}
            </button>
          </div>
        ) : (
          <div className="choices">
            <GasNote gas={view.gas} account={view.account} />
            {m ? (
              <div className="sheet mine">
                <div className="mine-top">
                  <BodyDiagram look={m} size={44} />
                  <div>
                    <b>{L(`Hiding on the ${where(m.region)}`, `${where(m.region)} 위에 숨는 중`)}</b>
                    <span className={`badge ${g!.tone}`}>{L(`${g!.label} camouflage`, `위장 ${g!.label}`)}</span>
                    <span className="bounty">
                      <Icon name="seed" size={15} /> {m.bounty} {L("bounty", "현상금")} · {tr(POSES[m.pose] ?? "")}
                    </span>
                  </div>
                </div>
                <div className="two">
                  <button className="btn ghost" onClick={props.onShowMine}>
                    <Icon name="eye" size={18} /> {L("Show me", "내 위치 보기")}
                  </button>
                  <button className="btn" disabled={busy || view.pendingSeeks > 0 || wait > 0} onClick={props.onSlip}>
                    <Icon name="exit" size={18} /> {wait > 0 ? L(`Slip away in ${Math.floor(wait / 60)}:${String(wait % 60).padStart(2, "0")}`, `${Math.floor(wait / 60)}:${String(wait % 60).padStart(2, "0")} 뒤 빠져나가기`) : L(`Slip away +${m.bounty}`, `빠져나가기 +${m.bounty}`)}
                  </button>
                </div>
                {view.pendingSeeks > 0 && (
                  <button className="link-btn" disabled={busy} onClick={props.onResolve}>
                    {L("A shot is being settled · settle now", "판정 중인 볼이 있어요 · 지금 정산")}
                  </button>
                )}
              </div>
            ) : solo ? (
              <button className="choice hide house" disabled={busy || view.roomFull || view.house >= MAX_HOUSE} onClick={props.onHouseHide}>
                <Icon name="dice" size={26} />
                <span className="c-title">{L("The house hides", "집이 숨기")}</span>
                <span className="c-sub">
                  {view.house >= MAX_HOUSE
                    ? L(`The house hides ${MAX_HOUSE} already. Find them`, `집이 이미 ${MAX_HOUSE}명 숨겼어요. 찾아보세요`)
                    : L("The contract draws a spot with onchain randomness and paints itself to match", "컨트랙트가 체인 위 난수로 자리를 뽑고, 그 자리에 맞게 몸을 칠해요")}
                </span>
                <span className="cost">{L("free", "무료")}</span>
                <span className="go-arrow">
                  <Icon name="arrow" size={20} />
                </span>
              </button>
            ) : (
              <button className="choice hide" disabled={busy || view.roomFull || view.seeds < HIDE_STAKE} onClick={props.onHide}>
                <Icon name="brush" size={26} />
                <span className="c-title">{L("Hide", "숨기")}</span>
                <span className="c-sub">{view.roomFull ? L("The room is full", "방이 꽉 찼어요") : L("Paint yourself to vanish", "몸을 칠해서 사라지기")}</span>
                <span className="cost">
                  <Icon name="seed" size={15} /> {HIDE_STAKE}
                </span>
                <span className="go-arrow">
                  <Icon name="arrow" size={20} />
                </span>
              </button>
            )}
            {props.firstSeek && !m && view.othersHiding > 0 && view.joined && (
              <p className="start-hint" role="note">
                <Icon name="arrow" size={16} />{" "}
                {props.mode === "sepolia"
                  ? L(`Start here: ${view.othersHiding} hiding in this house right now. One wallet is enough to seek. Press Seek, walk in, point at a room and press E.`, `여기서 시작하세요: 지금 이 집에 ${view.othersHiding}명이 숨어 있어요. 찾기는 지갑 하나로 돼요. 찾기를 누르고, 들어가서, 방을 겨냥해 E를 누르세요.`)
                  : L(`Start here: ${view.othersHiding} bots are hiding. Press Seek, walk in, point at a room and press E.`, `여기서 시작하세요: 봇 ${view.othersHiding}명이 숨어 있어요. 찾기를 누르고, 들어가서, 방을 겨냥해 E를 누르세요.`)}
              </p>
            )}
            <button className={`choice seek ${props.firstSeek && !m && view.othersHiding > 0 && view.joined ? "first" : ""}`} disabled={busy || view.othersHiding === 0 || (!view.ticket && view.seeds < SEEK_COST)} onClick={props.onSeek}>
              <Icon name="target" size={26} />
              <span className="c-title">{L("Seek", "찾기")}</span>
              <span className="c-sub">{view.othersHiding === 0 ? L("Nobody is hiding", "숨은 사람이 없어요") : L(`${view.othersHiding} hidden somewhere. Look room by room, spot them, shoot`, `${view.othersHiding}명이 숨어 있어요. 방을 열고, 찾아서, 쏘세요`)}</span>
              <span className="cost">
                <Icon name="seed" size={15} /> {SEEK_COST} {L("a look", "/ 한 번")}
              </span>
              <span className="go-arrow">
                <Icon name="arrow" size={20} />
              </span>
            </button>
            {solo && view.othersHiding === 0 && (
              <p className="solo-hint">{L("Nobody is hiding. Press The house hides first, then Seek.", "아무도 숨어 있지 않아요. 먼저 집이 숨기를 누르고, 찾기를 누르세요.")}</p>
            )}
            {props.mode === "sepolia" && !solo && view.othersHiding === 0 && (
              // You can't find yourself, so a lone player needs a second wallet (or the bots) to play a round.
              <p className="solo-hint">
                {L("You can't seek yourself. Hide here, then seek from a second wallet in another browser, or", "자기 자신은 찾을 수 없어요. 여기서 숨은 뒤 다른 브라우저의 두 번째 지갑으로 찾거나,")}{" "}
                <button className="link-btn" onClick={() => props.setMode("practice")}>
                  {L("play the bot match", "봇전으로 플레이하세요")}
                </button>
              </p>
            )}
          </div>
        )}
        {relayer && (
          <p className={`net-status ${relayer}`} role="status">
            <i />
            {relayer === "ok"
              ? L("Zama relayer: answering", "Zama relayer: 정상")
              : relayer === "slow"
                ? L("Zama relayer: slow right now. Encrypting and decrypting may take longer.", "Zama relayer: 지금 느려요. 암호화와 복호화가 평소보다 오래 걸릴 수 있어요.")
                : L("Zama relayer: not answering. Hiding and seeking wait until it is back, so try again in a few minutes.", "Zama relayer: 응답이 없어요. 돌아올 때까지 숨기와 찾기가 진행되지 않으니 몇 분 뒤에 다시 해 보세요.")}
          </p>
        )}
      </section>

      <button className="room-widget" onClick={props.onRoom} aria-label={L("Room activity", "방 소식")}>
        <span className="slots">
          {dots.map((c, i) => (
            <i key={i} className={c} />
          ))}
        </span>
        <span>
          <b>{hiding}</b> {L("hiding now", "명 숨는 중")}
        </span>
        <Icon name="users" size={18} />
      </button>

      {props.mode === "sepolia" && hasContract() && (
        <button className="room-widget invite" onClick={props.onInvite} title={L("Copy the link to this room and send it to a friend", "이 방의 링크를 복사해서 친구에게 보내세요")}>
          <Icon name="chain" size={17} /> {L("Invite a friend", "친구 초대")}
        </button>
      )}

      <footer className="foot">
        <p>
          {L("Built on the Zama Protocol (FHEVM) · Not audited, endorsed or operated by Zama. Use at your own risk.", "Zama Protocol(FHEVM) 기반 · Zama가 감사, 보증, 운영하지 않아요. 사용에 따른 책임은 본인에게 있어요.")}
          {CONTRACT && (
            <>
              {" "}
              <a href={`https://sepolia.etherscan.io/address/${CONTRACT}`} target="_blank" rel="noreferrer">
                {L("Contract", "컨트랙트")}
              </a>
            </>
          )}
        </p>
      </footer>
    </>
  );
}
