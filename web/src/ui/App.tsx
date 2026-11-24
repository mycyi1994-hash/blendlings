import { useCallback, useEffect, useRef, useState } from "react";
import { HIDE_SECONDS, HIDE_STAKE, SEEK_COST, SEEK_SECONDS, SHOTS, type Hider, type SeekResult, type Shot } from "../game/engine.ts";
import { HUES, PATCHES, PATTERNS, SHADES, isBlocked, paintHsl } from "../game/room.ts";
import { CONTRACT, walletAvailable } from "../chain/browser.ts";
import { Room, VARIANTS, VARIANT_NAMES, variantOf, type Pick } from "../three/scene.ts";
import { grade, useGame, type Mode, type View } from "./useGame.ts";
import { isMuted, setMuted, sfx } from "./sfx.ts";

type Note = { patch: number; cell: number; kind: "miss" | "rustle"; at: number };
const NOTES_MAX = 24;
const touch = typeof window !== "undefined" && matchMedia("(pointer: coarse)").matches;

type Screen = "lobby" | "hide" | "seek" | "results";

const css = (c: number) => {
  const [h, s, l] = paintHsl(c);
  return `hsl(${h} ${s * 100}% ${l * 100}%)`;
};
const where = (p: number) => PATCHES[p].name;
const portrait = (v: number) => `${import.meta.env.BASE_URL}img/blendling-${VARIANTS[v % VARIANTS.length]}.png`;

function Avatar({ v, size = 26 }: { v: number; size?: number }) {
  return <img className="avatar" src={portrait(v)} width={size} height={size} alt="" />;
}

export default function App() {
  const [mode, setMode] = useState<Mode>("practice");
  const [screen, setScreen] = useState<Screen>("lobby");
  const [intro, setIntro] = useState(true);
  const [help, setHelp] = useState(false);
  const [cipher, setCipher] = useState(false);
  const { view, actions, busy, error, setError, alert, setAlert, xray } = useGame(mode);
  const room = useRef<Room | null>(null);
  const stage = useRef<HTMLDivElement>(null);

  // hide state
  const [spot, setSpot] = useState<Pick | null>(null);
  const [paint, setPaint] = useState({ hue: 0, shade: 2, pattern: 0 });
  // seek state
  const [shots, setShots] = useState<Shot[]>([]);
  const [result, setResult] = useState<{ shots: Shot[]; r: SeekResult } | null>(null);
  const [deadline, setDeadline] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [muted, setMutedState] = useState(isMuted());
  const [walk, setWalk] = useState<{ on: boolean; locked: boolean }>({ on: false, locked: false });
  const [assets, setAssets] = useState(false);
  const [myVariant, setMyVariantState] = useState(() => {
    try {
      return Number(localStorage.getItem("blendlings:variant") ?? 0) % VARIANTS.length;
    } catch {
      return 0;
    }
  });
  const setMyVariant = (v: number) => {
    setMyVariantState(v);
    try {
      localStorage.setItem("blendlings:variant", String(v));
    } catch {
      /* ignore */
    }
  };

  // The seeker's private memory of earlier shots: kept in this browser only.
  const notesKey = `blendlings:notes:${mode}:${CONTRACT}:${view.account ?? "practice"}`;
  const [notes, setNotes] = useState<Note[]>([]);
  useEffect(() => {
    try {
      setNotes(mode === "practice" ? [] : JSON.parse(localStorage.getItem(notesKey) ?? "[]"));
    } catch {
      setNotes([]);
    }
  }, [notesKey, mode]);
  const saveNotes = (n: Note[]) => {
    setNotes(n);
    try {
      if (mode !== "practice") localStorage.setItem(notesKey, JSON.stringify(n));
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    if (!stage.current) return;
    const r = new Room(stage.current);
    room.current = r;
    r.onWalkChange = (on, locked) => setWalk({ on, locked });
    r.loadAssets(new URL(import.meta.env.BASE_URL, window.location.href).href).then(() => setAssets(true));
    (window as any).__room = r;
    return () => r.dispose();
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.ceil((deadline - now) / 1000));
  const lastTick = useRef(0);
  useEffect(() => {
    if ((screen === "hide" || screen === "seek") && left > 0 && left <= 10 && lastTick.current !== left) {
      lastTick.current = left;
      sfx.tick();
    }
  }, [left, screen]);

  const color = paint.hue * 4 + paint.shade;

  // ---- scene sync
  useEffect(() => {
    const r = room.current;
    if (!r) return;
    r.setCipher(cipher && screen === "lobby");
    r.hoverEnabled = screen === "hide" || screen === "seek";
    r.setNotes(screen === "lobby" || screen === "seek" ? notes : []);
    if (screen === "lobby") {
      r.clearMarkers();
      r.clearActors();
      if (view.mine) r.addActor(view.mine.paint, view.mine.pattern, view.mine.patch, view.mine.cell, { glow: true, variant: myVariant });
      for (const x of xray) r.addActor(x.paint, x.pattern, x.patch, x.cell, { variant: variantOf(x.owner) });
    }
    if (screen === "hide") {
      r.clearMarkers();
      r.clearActors();
      if (spot) r.addActor(color, paint.pattern, spot.patch, spot.cell, { variant: myVariant });
    }
    if (screen === "seek") {
      r.clearMarkers();
      r.clearActors();
      shots.forEach((s, i) => r.addTarget(s.patch, s.cell, i + 1));
    }
  }, [screen, spot, color, paint.pattern, shots, view.mine?.patch, view.mine?.cell, view.mine?.paint, cipher, view.mine, xray.length, notes, assets, myVariant]);

  const onPick = useCallback(
    (p: Pick) => {
      if (screen === "hide") {
        setSpot(p);
        sfx.click();
      }
      if (screen === "seek")
        setShots((xs) => {
          const i = xs.findIndex((s) => s.patch === p.patch && s.cell === p.cell);
          if (i >= 0) {
            sfx.unmark();
            return xs.filter((_, k) => k !== i);
          }
          if (xs.length >= SHOTS) return xs;
          sfx.mark();
          return [...xs, p];
        });
    },
    [screen],
  );
  useEffect(() => {
    if (room.current) room.current.onPick = onPick;
  }, [onPick]);

  // ---- flows
  const startHide = () => {
    setSpot(null);
    setPaint({ hue: Math.floor(Math.random() * HUES), shade: 2, pattern: 0 });
    setDeadline(Date.now() + HIDE_SECONDS * 1000);
    setScreen("hide");
    room.current?.stopIdle();
  };
  const startSeek = () => {
    setShots([]);
    setDeadline(Date.now() + SEEK_SECONDS * 1000);
    setScreen("seek");
    room.current?.stopIdle();
  };
  const backToLobby = () => {
    room.current?.setWalk(false);
    setScreen("lobby");
    setResult(null);
    room.current?.overview();
  };

  const lockIn = async () => {
    if (!spot) return;
    const h: Hider = { patch: spot.patch, cell: spot.cell, paint: color, pattern: paint.pattern };
    try {
      await actions.hide(h);
      sfx.lock();
      backToLobby();
    } catch {
      /* shown */
    }
  };

  const fire = async () => {
    if (!shots.length) return;
    const fired = shots;
    sfx.fire();
    try {
      const r = await actions.seek(fired);
      room.current?.setWalk(false);
      setResult({ shots: fired, r });
      setScreen("results");
      const rm = room.current!;
      rm.clearMarkers();
      rm.clearActors();
      const kinds = fired.map((s, k) => (r.caught.some((c) => c.patch === s.patch) ? "hit" : r.rustles & (1 << k) ? "rustle" : "miss") as "hit" | "rustle" | "miss");
      fired.forEach((s, k) => {
        rm.splat(s.patch, s.cell, kinds[k], k * 350);
        sfx.splat(k * 0.35 + 0.45);
        if (kinds[k] === "rustle") sfx.rustle(k * 0.35 + 0.6);
      });
      const end = (fired.length * 350 + 500) / 1000;
      if (r.caught.length) sfx.catch(end);
      else setTimeout(() => sfx.miss(), end * 1000);
      // remember misses and rustles privately; forget surfaces where we just caught someone
      const caughtPatches = new Set(r.caught.map((c) => c.patch));
      const fresh: Note[] = fired
        .map((s, k) => ({ ...s, kind: kinds[k], at: Date.now() }))
        .filter((n): n is Note => n.kind !== "hit" && !caughtPatches.has(n.patch));
      saveNotes([...fresh, ...notes.filter((n) => !caughtPatches.has(n.patch))].slice(0, NOTES_MAX));
      setTimeout(() => {
        r.caught.forEach((c) => rm.addActor(c.paint, c.pattern, c.patch, c.cell, { pop: true, glow: true, variant: variantOf(c.owner) }));
        if (r.caught[0]) rm.focus(r.caught[0].patch, r.caught[0].cell);
      }, fired.length * 350 + 500);
    } catch {
      /* shown */
    }
  };

  // timers
  useEffect(() => {
    if (left > 0 || busy) return;
    if (screen === "hide") {
      if (spot) lockIn();
      else backToLobby();
    }
    if (screen === "seek") {
      if (shots.length) fire();
      else backToLobby();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left]);

  useEffect(() => {
    if (!alert || !room.current) return;
    sfx.caught();
    const r = room.current;
    r.clearActors();
    r.addActor(alert.hider.paint, alert.hider.pattern, alert.hider.patch, alert.hider.cell, { variant: myVariant });
    r.splat(alert.hider.patch, alert.hider.cell, "hit", 200);
    r.focus(alert.hider.patch, alert.hider.cell);
  }, [alert]);

  (window as any).__xray = xray;
  const needsWallet = mode === "sepolia" && !view.ready;

  return (
    <div className="app">
      <div className="stage" ref={stage}>
        {screen !== "lobby" && screen !== "results" && (
          <div className={`timer ${left <= 15 ? "hurry" : ""}`}>
            <b>{left}</b>s
          </div>
        )}
        {screen === "hide" && <div className="hint-top">{spot ? `On the ${where(spot.patch).toLowerCase()}. Paint yourself to match.` : "Click any surface to hide there"}</div>}
        {screen === "seek" && (
          <div className="hint-top">
            Click where you think they hide · <b>{SHOTS - shots.length}</b> shots left
          </div>
        )}
        {(screen === "hide" || screen === "seek") && (
          <div className="controls-hint">
            {walk.on
              ? walk.locked
                ? "Mouse to look · WASD walk · Shift run · Q/E crouch/stand · Click to select · Esc frees the mouse"
                : "Click the view to look around"
              : "Drag to look · Scroll to zoom · WASD to move · Q/E down/up"}
          </div>
        )}
        {(screen === "hide" || screen === "seek") && !touch && (
          <button className="walk-btn" onClick={() => room.current?.setWalk(!walk.on)}>
            {walk.on ? "🛰 Orbit view" : "🚶 Walk in first person"}
          </button>
        )}
        {walk.on && walk.locked && <div className="crosshair" />}
        {cipher && screen === "lobby" && (
          <div className="cipher-note">
            What the chain sees: an empty room. Every spot, paint job and shot is a ciphertext handle like 0x7f3a…c41e.
          </div>
        )}
      </div>

      <aside className="panel">
        <header className="brand">
          <div className="logo">🦎</div>
          <div>
            <h1>Blendlings</h1>
            <p>Paint yourself. Vanish. Even the chain can't see you.</p>
          </div>
        </header>

        <div className="seg" role="tablist">
          <button className={mode === "practice" ? "on" : ""} onClick={() => (setMode("practice"), backToLobby())}>
            Practice
          </button>
          <button className={mode === "sepolia" ? "on" : ""} onClick={() => (setMode("sepolia"), backToLobby())}>
            Sepolia (live)
          </button>
          <button className="help-btn" onClick={() => setHelp(true)} aria-label="How to play">
            ?
          </button>
          <button
            className="help-btn"
            onClick={() => {
              setMuted(!muted);
              setMutedState(!muted);
            }}
            aria-label={muted ? "Unmute" : "Mute"}
          >
            {muted ? "🔇" : "🔊"}
          </button>
        </div>

        {needsWallet ? (
          <Connect onConnect={actions.connect} busy={!!busy} />
        ) : mode === "sepolia" && !view.joined ? (
          <div className="card">
            <h3>Welcome to the Atelier</h3>
            <p className="muted">Claim starter seeds to play. Seeds are game points with no value.</p>
            <button className="primary wide" disabled={!!busy} onClick={() => actions.join().catch(() => {})}>
              Claim 300 seeds
            </button>
          </div>
        ) : screen === "hide" ? (
          <HidePanel
            spot={spot}
            paint={paint}
            setPaint={setPaint}
            busy={!!busy}
            onLock={lockIn}
            onCancel={backToLobby}
            seeds={view.seeds}
            variant={myVariant}
            setVariant={setMyVariant}
          />
        ) : screen === "seek" ? (
          <SeekPanel
            shots={shots}
            setShots={setShots}
            busy={!!busy}
            onFire={fire}
            onCancel={backToLobby}
            others={view.othersHiding}
            notes={notes.length}
            onClearNotes={() => saveNotes([])}
          />
        ) : screen === "results" && result ? (
          <Results res={result} onDone={backToLobby} />
        ) : (
          <Lobby
            myVariant={myVariant}
            view={view}
            busy={!!busy}
            onHide={startHide}
            onSeek={startSeek}
            onSlip={() =>
              actions
                .slipAway()
                .then(() => sfx.escape())
                .catch(() => {})
            }
            onResolve={() => actions.resolvePending().catch(() => {})}
            onRefill={() => actions.refill().catch(() => {})}
            onFocusMine={() => view.mine && room.current?.focus(view.mine.patch, view.mine.cell)}
            cipher={cipher}
            setCipher={setCipher}
          />
        )}

        <footer className="foot">
          <p>
            Built on the Zama Protocol (FHEVM) for the Zama Developer Program Season 5.
            {CONTRACT && (
              <>
                {" "}
                <a href={`https://sepolia.etherscan.io/address/${CONTRACT}`} target="_blank" rel="noreferrer">
                  Contract
                </a>
              </>
            )}
          </p>
          <p className="disclaimer">This project is not audited, endorsed or operated by Zama. Use at your own risk.</p>
        </footer>
      </aside>

      {busy && (
        <div className="busy" role="status">
          <div className="spinner" />
          <span>{busy.label}</span>
        </div>
      )}
      {error && (
        <div className="toast" onClick={() => setError(null)}>
          {error} <small>(tap to close)</small>
        </div>
      )}
      {alert && (
        <div className="modal" onClick={() => setAlert(null)}>
          <div className="modal-card shake">
            <div className="big">🎯</div>
            <h2>You got splattered!</h2>
            <p>
              {alert.by} found you on the {where(alert.hider.patch).toLowerCase()} and took {alert.bounty} seeds. Your spot and
              paint are now public.
            </p>
            <button className="primary">OK</button>
          </div>
        </div>
      )}
      {(intro || help) && (
        <Intro
          first={intro}
          onClose={() => {
            setIntro(false);
            setHelp(false);
          }}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ panels

function Lobby(props: {
  myVariant: number;
  view: View;
  busy: boolean;
  onHide: () => void;
  onSeek: () => void;
  onSlip: () => void;
  onResolve: () => void;
  onRefill: () => void;
  onFocusMine: () => void;
  cipher: boolean;
  setCipher: (b: boolean) => void;
}) {
  const { view, busy } = props;
  const m = view.mine;
  const g = m ? grade(m.radius) : null;
  return (
    <>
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
      </div>
      {view.canRefill && (
        <button className="ghost wide" disabled={busy} onClick={props.onRefill}>
          Out of seeds? Refill
        </button>
      )}

      {m ? (
        <div className="card mine">
          <div className="row">
            <span className="swatch big" style={{ background: css(m.paint) }} />
            <div>
              <b>Hiding on the {where(m.patch).toLowerCase()}</b>
              <p className={`grade ${g!.tone}`}>
                Camouflage: {g!.label} · {PATTERNS[m.pattern]}
              </p>
            </div>
          </div>
          <p className="muted small">
            Only you can see this. A seeker must land within {m.radius} cell{m.radius > 1 ? "s" : ""} of you on this surface.
          </p>
          <div className="bounty">
            Bounty <b>{m.bounty}</b>
          </div>
          <div className="two">
            <button className="ghost" onClick={props.onFocusMine}>
              Show me
            </button>
            <button className="primary" disabled={busy || view.pendingSeeks > 0} onClick={props.onSlip}>
              Slip away +{m.bounty}
            </button>
          </div>
          {view.pendingSeeks > 0 && (
            <p className="muted small">
              A seek is being settled. You can leave right after.{" "}
              <button className="link" disabled={busy} onClick={props.onResolve}>
                Settle now
              </button>
            </p>
          )}
        </div>
      ) : (
        <button className="big-btn hide" disabled={busy || view.roomFull || view.seeds < HIDE_STAKE} onClick={props.onHide}>
          <span>🎨 Hide</span>
          <small>{view.roomFull ? "Room is full" : `120 s to pick a spot and paint yourself · stake ${HIDE_STAKE}`}</small>
        </button>
      )}
      <button className="big-btn seek" disabled={busy || view.othersHiding === 0 || view.seeds < SEEK_COST} onClick={props.onSeek}>
        <span>🎯 Seek</span>
        <small>
          {view.othersHiding === 0 ? "Nobody else is hiding" : `${view.othersHiding} hiding · 120 s · ${SHOTS} paint shots · ${SEEK_COST} seeds`}
        </small>
      </button>

      <div className="card">
        <h3>In the room</h3>
        <ul className="slots">
          {view.slots.map((s, i) => (
            <li key={i} className={s ? (s.mine ? "me" : "") : "empty"}>
              <span className="who">
                {s && <Avatar v={s.mine ? props.myVariant : variantOf(s.label)} />}
                {s ? (s.mine ? "You" : s.label) : "empty"}
              </span>
              {s && <b>{s.bounty}</b>}
            </li>
          ))}
        </ul>
        <p className="muted small">Bounties are public. Spots and paint are not. Every seek pays all hiders; a catch takes it all.</p>
      </div>

      {view.leaders.some((l) => l.catches || l.escapes) && (
        <div className="card">
          <h3>Leaderboard</h3>
          <table className="leaders">
            <thead>
              <tr>
                <th />
                <th>🎯 catches</th>
                <th>🏃 escapes</th>
              </tr>
            </thead>
            <tbody>
              {view.leaders.map((l, i) => (
                <tr key={i} className={l.me ? "me" : ""}>
                  <td>
                    {["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`} {l.name}
                  </td>
                  <td>{l.catches}</td>
                  <td>{l.escapes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="card feed">
        <h3>Room news</h3>
        <ul>
          {view.feed.slice(0, 10).map((f) => (
            <li key={f.id} className={f.kind}>
              {f.text}
            </li>
          ))}
          {!view.feed.length && <li>Quiet for now…</li>}
        </ul>
      </div>
      <label className="toggle">
        <input type="checkbox" checked={props.cipher} onChange={(e) => props.setCipher(e.target.checked)} /> Show what the chain sees
      </label>
    </>
  );
}

function HidePanel(props: {
  spot: Pick | null;
  paint: { hue: number; shade: number; pattern: number };
  setPaint: (p: { hue: number; shade: number; pattern: number }) => void;
  busy: boolean;
  onLock: () => void;
  onCancel: () => void;
  seeds: number;
  variant: number;
  setVariant: (v: number) => void;
}) {
  const { paint, setPaint } = props;
  return (
    <div className="card">
      <h3>Pick your Blendling</h3>
      <div className="variants">
        {VARIANTS.map((v, i) => (
          <button key={v} className={props.variant === i ? "on" : ""} onClick={() => (props.setVariant(i), sfx.click())}>
            <Avatar v={i} size={58} />
            <span>{VARIANT_NAMES[v]}</span>
          </button>
        ))}
      </div>
      <p className="muted small">Just looks. Every shape hides by the same rules.</p>
      <h3 style={{ marginTop: 12 }}>Paint yourself</h3>
      <p className="muted small">Match the surface under you: colour, brightness and pattern. Nobody, not even the game server, will see the result.</p>
      <label className="lbl">Colour</label>
      <div className="hues">
        {[...Array(HUES).keys()].map((h) => (
          <button
            key={h}
            className={`sw ${paint.hue === h ? "on" : ""}`}
            style={{ background: css(h * 4 + paint.shade) }}
            onClick={() => (setPaint({ ...paint, hue: h }), sfx.paint())}
            aria-label={`hue ${h}`}
          />
        ))}
      </div>
      <label className="lbl">Brightness</label>
      <div className="shades">
        {[...Array(SHADES).keys()].map((s) => (
          <button
            key={s}
            className={`sw ${paint.shade === s ? "on" : ""}`}
            style={{ background: css(paint.hue * 4 + s) }}
            onClick={() => (setPaint({ ...paint, shade: s }), sfx.paint())}
            aria-label={`shade ${s}`}
          />
        ))}
      </div>
      <label className="lbl">Pattern</label>
      <div className="patterns">
        {PATTERNS.map((p, i) => (
          <button key={p} className={paint.pattern === i ? "on" : ""} onClick={() => (setPaint({ ...paint, pattern: i }), sfx.paint())}>
            {p}
          </button>
        ))}
      </div>
      {props.spot && isBlocked(props.spot.patch, props.spot.cell) && (
        <p className="warn-box">This spot is under furniture. Any shot on this surface will catch you. Pick a visible spot.</p>
      )}
      <button className="primary wide" disabled={props.busy || !props.spot || props.seeds < HIDE_STAKE} onClick={props.onLock}>
        {props.spot ? `Lock in and hide (stake ${HIDE_STAKE})` : "Click a surface first"}
      </button>
      <button className="link center" onClick={props.onCancel}>
        Cancel
      </button>
    </div>
  );
}

function SeekPanel(props: {
  shots: Shot[];
  setShots: (s: Shot[]) => void;
  busy: boolean;
  onFire: () => void;
  onCancel: () => void;
  others: number;
  notes: number;
  onClearNotes: () => void;
}) {
  return (
    <div className="card">
      <h3>Hunt</h3>
      <p className="muted small">
        {props.others} Blendling{props.others === 1 ? " is" : "s are"} hiding somewhere, painted to match. Mark up to {SHOTS} spots, then fire. Your
        targets are encrypted: nobody learns where you looked.
      </p>
      <ol className="shots">
        {[...Array(SHOTS).keys()].map((i) => {
          const s = props.shots[i];
          return (
            <li key={i} className={s ? "" : "empty"}>
              <span className="n">{i + 1}</span>
              {s ? (
                <>
                  <span>{where(s.patch)}</span>
                  <button className="x" onClick={() => props.setShots(props.shots.filter((_, k) => k !== i))} aria-label="remove">
                    ✕
                  </button>
                </>
              ) : (
                <span className="muted">click the room</span>
              )}
            </li>
          );
        })}
      </ol>
      {props.notes > 0 && (
        <p className="muted small">
          <span className="note-key">?</span> rustles and <span className="note-key grey">×</span> misses from your earlier hunts are marked in the
          room. Only you see them.{" "}
          <button className="link" onClick={props.onClearNotes}>
            Clear
          </button>
        </p>
      )}
      <button className="primary wide fire" disabled={props.busy || !props.shots.length} onClick={props.onFire}>
        🎯 Fire {props.shots.length || ""} shot{props.shots.length === 1 ? "" : "s"} ({SEEK_COST} seeds)
      </button>
      <button className="link center" onClick={props.onCancel}>
        Cancel
      </button>
    </div>
  );
}

function Results({ res, onDone }: { res: { shots: Shot[]; r: SeekResult }; onDone: () => void }) {
  const { r, shots } = res;
  const total = r.caught.reduce((a, c) => a + c.bounty, 0);
  const rustled = shots.map((s, k) => ({ s, k })).filter(({ k }) => r.rustles & (1 << k));
  return (
    <div className="card result">
      {r.caught.length ? (
        <>
          <div className="big">🎉</div>
          <h2>
            Splat! You caught {r.caught.length} Blendling{r.caught.length > 1 ? "s" : ""}
          </h2>
          <p className="muted">+{total} seeds. Their spot and paint job are now revealed to everyone.</p>
          <ul className="caught">
            {r.caught.map((c, i) => (
              <li key={i}>
                <Avatar v={variantOf(c.owner)} size={34} />
                <span className="swatch" style={{ background: css(c.paint) }} /> {c.name} on the {where(c.patch).toLowerCase()} · {c.bounty}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <div className="big">🍃</div>
          <h2>All shots missed</h2>
          <p className="muted">Your fee went to the hiders. Nobody else learned where you aimed.</p>
        </>
      )}
      {rustled.length > 0 && (
        <p className="rustle">
          ✨ Shot{rustled.length > 1 ? "s" : ""} {rustled.map((x) => `#${x.k + 1}`).join(", ")} landed on a surface where someone is hiding. Only you
          know this. Come back and aim closer.
        </p>
      )}
      <button className="primary wide" onClick={onDone}>
        Back to the room
      </button>
    </div>
  );
}

function Connect({ onConnect, busy }: { onConnect: () => Promise<void>; busy: boolean }) {
  return (
    <div className="card">
      <h3>Play on Sepolia</h3>
      {walletAvailable() ? (
        <>
          <p className="muted">Connect a wallet on Ethereum Sepolia. You will sign one message so you can read your own spot, paint and rustles.</p>
          <button className="primary wide" disabled={busy} onClick={() => onConnect().catch(() => {})}>
            Connect wallet
          </button>
        </>
      ) : !CONTRACT ? (
        <p className="muted">This build has no contract address yet. Practice mode works offline.</p>
      ) : (
        <p className="muted">No browser wallet found. Install MetaMask or Rabby, or play Practice.</p>
      )}
    </div>
  );
}

function Intro({ first, onClose }: { first: boolean; onClose: () => void }) {
  return (
    <div className="modal intro" onClick={onClose}>
      <div className="modal-card help" onClick={(e) => e.stopPropagation()}>
        {first && <div className="title">Blendlings</div>}
        {first && (
          <div className="cast">
            {VARIANTS.map((v, i) => (
              <Avatar key={v} v={i} size={92} />
            ))}
          </div>
        )}
        <h2>{first ? "Paint yourself. Vanish." : "How to play"}</h2>
        <ol>
          <li>
            <b>Hide, 120 seconds.</b> Walk the 3D Atelier, stick to any surface, and paint your body to match it: colour, brightness
            and pattern. Your spot and paint are encrypted in your browser before they touch the chain.
          </li>
          <li>
            <b>Earn.</b> Every seeker pays a fee to everyone hiding. Slip away whenever you like. If you were never caught, your spot is
            never revealed.
          </li>
          <li>
            <b>Seek, 120 seconds, 5 paint shots.</b> Mark where you think Blendlings hide and fire. The contract checks your encrypted
            shots against every encrypted hider. Bad paint jobs are caught from further away; a perfect one needs a shot within one
            cell.
          </li>
          <li>
            <b>Rustles.</b> A shot that lands on a surface where someone hides gives you a private rustle. Only you see it.
          </li>
        </ol>
        <p className="muted small">
          Why FHE: hide-and-seek on a public chain is over the moment someone opens a block explorer. Here the contract compares
          ciphertexts, so nobody, not the server, not the deployer and not other players, knows where anyone is.
        </p>
        <button className="primary wide" onClick={onClose}>
          {first ? "Enter the Atelier" : "Got it"}
        </button>
      </div>
    </div>
  );
}
