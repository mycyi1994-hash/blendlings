import { useEffect, useState } from "react";
import { HIDE_STAKE, PEEK_COST, POUNCE_COST, SIZE, TERRAINS, TILES, isBlended, terrainAt, tileName, tilesOf } from "../game/rules.ts";
import type { ProbeResult } from "../game/engine.ts";
import { CONTRACT, LiveGame } from "../chain/live.ts";
import { BlendlingArt, Egg, Sprite, SvgDefs, TileArt } from "./art.tsx";
import { useGame, type Mode, type View } from "./useGame.ts";

type Tab = "hide" | "seek";

export default function App() {
  const [mode, setMode] = useState<Mode>("practice");
  const [tab, setTab] = useState<Tab>("seek");
  const [selected, setSelected] = useState<number | null>(null);
  const [pounce, setPounce] = useState(false);
  const [result, setResult] = useState<{ tile: number; pounce: boolean; r: ProbeResult } | null>(null);
  const [showHelp, setShowHelp] = useState(() => {
    try {
      return !localStorage.getItem("blendlings:seen-help");
    } catch {
      return true;
    }
  });
  const [chainView, setChainView] = useState(false);
  const { view, actions, busy, error, setError, alert, setAlert } = useGame(mode);

  useEffect(() => setSelected(null), [tab, mode]);

  const closeHelp = () => {
    setShowHelp(false);
    try {
      localStorage.setItem("blendlings:seen-help", "1");
    } catch {
      /* ignore */
    }
  };

  const doProbe = async () => {
    if (selected === null) return;
    try {
      const r = await actions.probe(selected, pounce);
      setResult({ tile: selected, pounce, r });
      if (r.caught.length) setPounce(false);
      else if (r.rustle) setPounce(true);
    } catch {
      /* error shown */
    }
  };

  const doHide = async () => {
    if (selected === null) return;
    try {
      await actions.hide(selected);
      setSelected(null);
    } catch {
      /* shown */
    }
  };

  const needsWallet = mode === "sepolia" && !view.ready;

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <Sprite skin={0} size={44} mood="proud" />
          <div>
            <h1>Blendlings</h1>
            <p>Hide in plain sight. Even the chain can't see you.</p>
          </div>
        </div>
        <div className="top-right">
          <div className="seg" role="tablist" aria-label="Network">
            <button className={mode === "practice" ? "on" : ""} onClick={() => setMode("practice")}>
              Practice garden
            </button>
            <button className={mode === "sepolia" ? "on" : ""} onClick={() => setMode("sepolia")}>
              Sepolia (live)
            </button>
          </div>
          <button className="ghost" onClick={() => setShowHelp(true)}>
            How to play
          </button>
        </div>
      </header>

      {mode === "practice" && (
        <div className="banner">
          Practice garden: same rules, played against bots in your browser. No wallet needed. Switch to <b>Sepolia</b> to play
          the real encrypted game.
        </div>
      )}

      {needsWallet ? (
        <ConnectCard onConnect={actions.connect} busy={!!busy} />
      ) : mode === "sepolia" && !view.joined ? (
        <div className="card center">
          <h2>Welcome to the garden</h2>
          <p>Claim your starter seeds to play. Seeds are game points with no value.</p>
          <button className="primary" disabled={!!busy} onClick={() => actions.join().catch(() => {})}>
            Claim 300 seeds
          </button>
        </div>
      ) : (
        <main className="layout">
          <section className="board-wrap">
            <Garden
              view={view}
              tab={tab}
              selected={selected}
              onSelect={(t) => setSelected(t === selected ? null : t)}
              chainView={chainView}
            />
            <Legend />
          </section>

          <aside className="side">
            <Stats view={view} onRefill={() => actions.refill().catch(() => {})} busy={!!busy} />

            <div className="tabs">
              <button className={tab === "seek" ? "on" : ""} onClick={() => setTab("seek")}>
                🔍 Seek
              </button>
              <button className={tab === "hide" ? "on" : ""} onClick={() => setTab("hide")}>
                🌿 Hide
              </button>
            </div>

            {tab === "seek" ? (
              <SeekPanel
                view={view}
                selected={selected}
                pounce={pounce}
                setPounce={setPounce}
                onProbe={doProbe}
                busy={!!busy}
              />
            ) : (
              <HidePanel
                view={view}
                selected={selected}
                busy={!!busy}
                onHatch={() => actions.hatch().catch(() => {})}
                onHide={doHide}
                onSlip={() => actions.slipAway().catch(() => {})}
                onResolve={() => actions.resolvePending().catch(() => {})}
              />
            )}

            <Hiders view={view} />
            <Feed view={view} />
            <label className="toggle">
              <input type="checkbox" checked={chainView} onChange={(e) => setChainView(e.target.checked)} />
              Show what the chain sees
            </label>
          </aside>
        </main>
      )}

      {busy && (
        <div className="busy" role="status">
          <div className="spinner" />
          <span>{busy.label}</span>
        </div>
      )}
      {error && (
        <div className="toast error" onClick={() => setError(null)}>
          {error} <small>(tap to close)</small>
        </div>
      )}
      {result && <ResultModal res={result} onClose={() => setResult(null)} />}
      {alert && (
        <div className="modal" onClick={() => setAlert(null)}>
          <div className="modal-card shake">
            <Sprite skin={view.mine?.skin ?? 0} size={110} mood="caught" />
            <h2>You were found!</h2>
            <p>
              {alert.by} caught your Blendling and took {alert.bounty} seeds. Hatch a new one and pick a smarter spot.
            </p>
            <button className="primary">OK</button>
          </div>
        </div>
      )}
      {showHelp && <Help onClose={closeHelp} />}

      <footer className="foot">
        <p>
          Built on the Zama Protocol (FHEVM) for the Zama Developer Program Season 5, Confidential Gaming.
          {CONTRACT && (
            <>
              {" "}
              Contract:{" "}
              <a href={`https://sepolia.etherscan.io/address/${CONTRACT}`} target="_blank" rel="noreferrer">
                {CONTRACT.slice(0, 10)}…
              </a>
            </>
          )}
        </p>
        <p className="disclaimer">This project is not audited, endorsed or operated by Zama. Use at your own risk.</p>
      </footer>
    </div>
  );
}

// ------------------------------------------------------------------ garden

function Garden({
  view,
  tab,
  selected,
  onSelect,
  chainView,
}: {
  view: View;
  tab: Tab;
  selected: number | null;
  onSelect: (t: number) => void;
  chainView: boolean;
}) {
  const cell = 100;
  const placing = tab === "hide" && view.egg !== null && !view.mine;
  const reveals = new Map(view.reveals.map((r) => [r.tile, r]));
  return (
    <div className={`garden ${chainView ? "cipher" : ""}`}>
      <svg viewBox={`-30 -30 ${SIZE * cell + 40} ${SIZE * cell + 40}`} role="grid" aria-label="Garden">
        <SvgDefs />
        {[...Array(SIZE).keys()].map((c) => (
          <text key={`c${c}`} x={c * cell + cell / 2} y={-10} className="axis" textAnchor="middle">
            {"ABCDEFG"[c]}
          </text>
        ))}
        {[...Array(SIZE).keys()].map((r) => (
          <text key={`r${r}`} x={-16} y={r * cell + cell / 2 + 6} className="axis" textAnchor="middle">
            {r + 1}
          </text>
        ))}
        {[...Array(TILES).keys()].map((t) => {
          const x = (t % SIZE) * cell;
          const y = Math.floor(t / SIZE) * cell;
          const note = view.notes[t];
          const isSel = selected === t;
          const mineHere = view.mine?.tile === t;
          const reveal = reveals.get(t);
          const blendHint = placing && view.egg !== null ? isBlended(t, view.egg) : null;
          return (
            <g
              key={t}
              transform={`translate(${x} ${y})`}
              className={`tile ${isSel ? "sel" : ""} ${blendHint === false ? "dim" : ""}`}
              onClick={() => onSelect(t)}
              role="gridcell"
              aria-label={`${tileName(t)} ${TERRAINS[terrainAt(t)].name}`}
              tabIndex={0}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onSelect(t)}
            >
              <TileArt terrain={terrainAt(t)} seed={t} />
              <rect width={cell} height={cell} fill="none" stroke="#0003" strokeWidth={1} />
              {chainView && (
                <text x={50} y={56} textAnchor="middle" className="cipher-text">
                  0x{((t * 2654435761) >>> 0).toString(16).slice(0, 4)}…
                </text>
              )}
              {note === "miss" && !chainView && <path d="M38 38 L62 62 M62 38 L38 62" stroke="#1d1d1f" strokeWidth={5} opacity={0.35} strokeLinecap="round" />}
              {note === "rustle" && !chainView && (
                <g className="rustle">
                  <circle cx={50} cy={50} r={30} fill="none" stroke="#fff" strokeWidth={4} strokeDasharray="6 8" />
                  <text x={50} y={60} textAnchor="middle" fontSize={30}>
                    ✨
                  </text>
                </g>
              )}
              {reveal && !chainView && (
                <g className="reveal">
                  <BlendlingArt skin={reveal.skin} mood="caught" />
                </g>
              )}
              {mineHere && !chainView && (
                <g className="mine">
                  <BlendlingArt skin={view.mine!.skin} mood="proud" />
                  <rect x={4} y={4} width={92} height={92} rx={10} fill="none" stroke="#fff" strokeWidth={4} strokeDasharray="10 6" />
                </g>
              )}
              {isSel && <rect x={3} y={3} width={94} height={94} rx={8} fill="none" stroke="#ffd166" strokeWidth={7} className="pulse" />}
            </g>
          );
        })}
        <rect x={0} y={0} width={SIZE * cell} height={SIZE * cell} fill="url(#fog)" pointerEvents="none" />
      </svg>
      {chainView && (
        <div className="cipher-note">
          This is all an observer gets: a public garden, ciphertext handles, and who sent a transaction. Spots, skins and probe
          targets are encrypted.
        </div>
      )}
    </div>
  );
}

function Legend() {
  return (
    <div className="legend">
      {TERRAINS.map((t, i) => (
        <span key={t.name}>
          <i style={{ background: t.tile }} /> {t.name} <small>({tilesOf(i as 0).length})</small>
        </span>
      ))}
      <span>✨ rustle (only you see it)</span>
      <span>✕ searched, empty</span>
    </div>
  );
}

// ------------------------------------------------------------------ panels

function Stats({ view, onRefill, busy }: { view: View; onRefill: () => void; busy: boolean }) {
  return (
    <div className="stats">
      <div>
        <b>{view.seeds}</b>
        <span>seeds</span>
      </div>
      <div>
        <b>{view.catches}</b>
        <span>catches</span>
      </div>
      <div>
        <b>{view.escapes}</b>
        <span>escapes</span>
      </div>
      <div>
        <b>{view.best}</b>
        <span>best escape</span>
      </div>
      {view.canRefill && (
        <button className="small" disabled={busy} onClick={onRefill}>
          Refill seeds
        </button>
      )}
    </div>
  );
}

function SeekPanel({
  view,
  selected,
  pounce,
  setPounce,
  onProbe,
  busy,
}: {
  view: View;
  selected: number | null;
  pounce: boolean;
  setPounce: (b: boolean) => void;
  onProbe: () => void;
  busy: boolean;
}) {
  const others = view.slots.filter((s) => s && !s.mine).length;
  const cost = pounce ? POUNCE_COST : PEEK_COST;
  return (
    <div className="card">
      <p className="hint">
        {others} Blendling{others === 1 ? "" : "s"} hiding. Pick a tile, then choose how to search. Where you search is
        encrypted, so nobody learns what you found except a catch.
      </p>
      <div className="choice">
        <button className={!pounce ? "on" : ""} onClick={() => setPounce(false)}>
          <b>Peek · {PEEK_COST}</b>
          <small>Catches exposed Blendlings. A camouflaged one only rustles, privately.</small>
        </button>
        <button className={pounce ? "on" : ""} onClick={() => setPounce(true)}>
          <b>Pounce · {POUNCE_COST}</b>
          <small>Catches anything on the tile, camouflaged or not.</small>
        </button>
      </div>
      <button className="primary wide" disabled={busy || selected === null || others === 0 || view.seeds < cost} onClick={onProbe}>
        {selected === null ? "Select a tile" : `${pounce ? "Pounce on" : "Peek at"} ${tileName(selected)} (${cost} seeds)`}
      </button>
      <p className="fine">Every search pays its fee to all hiders. Missing costs you, and feeds them.</p>
    </div>
  );
}

function HidePanel({
  view,
  selected,
  busy,
  onHatch,
  onHide,
  onSlip,
  onResolve,
}: {
  view: View;
  selected: number | null;
  busy: boolean;
  onHatch: () => void;
  onHide: () => void;
  onSlip: () => void;
  onResolve: () => void;
}) {
  if (view.mine) {
    const m = view.mine;
    return (
      <div className="card">
        <div className="row">
          <Sprite skin={m.skin} size={72} mood="proud" />
          <div>
            <b>
              Hiding at {tileName(m.tile)} as a {TERRAINS[m.skin].name} Blendling
            </b>
            <p className={m.blended ? "good" : "warn"}>
              {m.blended ? "Camouflaged: a peek only makes it rustle." : "Exposed: a single peek here catches you."}
            </p>
            <p className="fine">Only you can see this. The chain stores ciphertext.</p>
          </div>
        </div>
        <div className="bounty">
          Bounty <b>{m.bounty}</b> seeds
        </div>
        <button className="primary wide" disabled={busy || view.pendingProbes > 0} onClick={onSlip}>
          Slip away with {m.bounty} seeds
        </button>
        {view.pendingProbes > 0 && (
          <p className="fine">
            {view.pendingProbes} search{view.pendingProbes > 1 ? "es are" : " is"} being settled. You can leave once settled.{" "}
            <button className="link" onClick={onResolve} disabled={busy}>
              Settle now
            </button>
          </p>
        )}
        <p className="fine">Stay longer to earn more, but every search might be the one that finds you.</p>
      </div>
    );
  }
  if (view.egg === null) {
    const free = view.slots.filter((s) => !s).length;
    return (
      <div className="card center">
        <Egg size={96} />
        <p className="hint">Hatch an egg to get a random skin colour. Nobody can predict or see it, not even the game.</p>
        <button className="primary wide" disabled={busy || free === 0} onClick={onHatch}>
          {free === 0 ? "Garden is full" : "Hatch an egg"}
        </button>
      </div>
    );
  }
  const egg = view.egg;
  const blend = selected !== null ? isBlended(selected, egg) : null;
  return (
    <div className="card">
      <div className="row">
        <Sprite skin={egg} size={72} />
        <div>
          <b>You hatched a {TERRAINS[egg].name} Blendling!</b>
          <p className="fine">
            It blends in on {TERRAINS[egg].name} tiles ({tilesOf(egg as 0).length} of them). Faded tiles would leave you exposed.
          </p>
        </div>
      </div>
      {selected !== null && (
        <p className={blend ? "good" : "warn"}>
          {tileName(selected)} · {TERRAINS[terrainAt(selected)].name}:{" "}
          {blend ? "camouflaged. A peek will only rustle." : "exposed. A peek here catches you, but seekers may not look here."}
        </p>
      )}
      <button className="primary wide" disabled={busy || selected === null || view.seeds < HIDE_STAKE} onClick={onHide}>
        {selected === null ? "Pick a tile to hide on" : `Hide on ${tileName(selected)} (stake ${HIDE_STAKE})`}
      </button>
    </div>
  );
}

function Hiders({ view }: { view: View }) {
  return (
    <div className="card">
      <h3>Hiding places</h3>
      <ul className="slots">
        {view.slots.map((s, i) => (
          <li key={i} className={s ? (s.mine ? "mine" : "") : "empty"}>
            {s ? (
              <>
                <span className="who">{s.mine ? "🦎 You" : `🦎 ${s.label}`}</span>
                <span className="b">{s.bounty}</span>
              </>
            ) : (
              <span className="who">empty</span>
            )}
          </li>
        ))}
      </ul>
      <p className="fine">Bounties are public. Spots are not. A catch takes the whole bounty.</p>
    </div>
  );
}

function Feed({ view }: { view: View }) {
  return (
    <div className="card feed">
      <h3>Garden news</h3>
      <ul>
        {view.feed.slice(0, 12).map((f) => (
          <li key={f.id} className={f.kind}>
            {f.text}
          </li>
        ))}
        {view.feed.length === 0 && <li>Quiet for now…</li>}
      </ul>
    </div>
  );
}

function ResultModal({ res, onClose }: { res: { tile: number; pounce: boolean; r: ProbeResult }; onClose: () => void }) {
  const { r, tile } = res;
  const caught = r.caught.length > 0;
  const total = r.caught.reduce((a, c) => a + c.bounty, 0);
  return (
    <div className="modal" onClick={onClose}>
      <div className={`modal-card ${caught ? "pop" : ""}`}>
        {caught ? (
          <>
            <div className="sprites">
              {r.caught.map((c, i) => (
                <Sprite key={i} skin={c.skin >= 0 ? c.skin : terrainAt(tile)} size={110} mood="caught" />
              ))}
            </div>
            <h2>Caught {r.caught.length > 1 ? `${r.caught.length} Blendlings` : "one"}!</h2>
            <p>
              You found {r.caught.length > 1 ? "them" : "it"} at {tileName(tile)} and took <b>{total} seeds</b>.
            </p>
          </>
        ) : r.rustle ? (
          <>
            <div className="big">✨</div>
            <h2>Something rustled at {tileName(tile)}…</h2>
            <p>
              A camouflaged Blendling is here. <b>Only you know.</b> Pounce on it before it slips away.
            </p>
          </>
        ) : (
          <>
            <div className="big">🍃</div>
            <h2>Nothing at {tileName(tile)}</h2>
            <p>Your fee went to the hiders. Nobody else learned where you looked.</p>
          </>
        )}
        <button className="primary">Continue</button>
      </div>
    </div>
  );
}

function ConnectCard({ onConnect, busy }: { onConnect: () => Promise<void>; busy: boolean }) {
  const ok = LiveGame.available();
  return (
    <div className="card center">
      <h2>Play on Sepolia</h2>
      {ok ? (
        <>
          <p>Connect a wallet on Ethereum Sepolia. You will sign one message to read your private skin, spot and rustles.</p>
          <button className="primary" disabled={busy} onClick={() => onConnect().catch(() => {})}>
            Connect wallet
          </button>
        </>
      ) : !CONTRACT ? (
        <p>This build has no contract address. Set VITE_CONTRACT_ADDRESS and rebuild. The practice garden still works.</p>
      ) : (
        <p>No browser wallet found. Install MetaMask or Rabby, or play the practice garden.</p>
      )}
    </div>
  );
}

function Help({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-card help" onClick={(e) => e.stopPropagation()}>
        <h2>How to play</h2>
        <ol>
          <li>
            <b>Hatch.</b> Your egg gets a random skin colour, drawn encrypted onchain. Only you can see it.
          </li>
          <li>
            <b>Hide.</b> Pick a tile. On a tile of your colour you are <i>camouflaged</i>. Elsewhere you are <i>exposed</i>, but
            seekers may not expect you there. Your spot is encrypted.
          </li>
          <li>
            <b>Earn.</b> Every search anyone makes pays a fee to all hiders. Slip away any time with your bounty. Your spot is
            never revealed.
          </li>
          <li>
            <b>Seek.</b> <i>Peek</i> is cheap and catches exposed Blendlings. On a camouflaged one it only <i>rustles</i>, and
            only you see that. <i>Pounce</i> costs more and catches anything on the tile.
          </li>
        </ol>
        <p className="fine">
          Why it needs FHE: the contract checks your search against every hidden Blendling while everything stays encrypted.
          No server, no admin and no block explorer knows where anyone is. A catch is proven with a decryption proof.
        </p>
        <button className="primary" onClick={onClose}>
          Let's play
        </button>
      </div>
    </div>
  );
}
