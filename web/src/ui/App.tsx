import { useCallback, useEffect, useRef, useState } from "react";
import { HIDE_SECONDS, HIDE_STAKE, SCAN_COST, SEEK_COST, SEEK_SECONDS, SHOTS, type Hider, type SeekResult, type Shot } from "../game/engine.ts";
import { HUES, PATCHES, PATTERNS, SCAN_ZONES, SHADES, ZONE_NAMES, ZONE_OF, isBlocked, paintHsl, paintOf } from "../game/room.ts";
import { CONTRACT, walletAvailable } from "../chain/browser.ts";
import { Room, VARIANTS, VARIANT_NAMES, variantOf, type Pick } from "../three/scene.ts";
import { grade, useGame, type Mode, type View } from "./useGame.ts";
import { isMuted, setMuted, sfx } from "./sfx.ts";

type Note = { patch: number; cell: number; kind: "miss" | "rustle"; at: number };
type Screen = "lobby" | "hide" | "seek" | "results";
type ScanResult = { zones: number[]; counts: number[] };

const NOTES_MAX = 24;
const touch = typeof window !== "undefined" && matchMedia("(pointer: coarse)").matches;
const TINT_PICK = 0xffd166;
const TINT_WARM = 0xff7a3d;
const TINT_COLD = 0x5a7fbf;

const css = (c: number) => {
  const [h, s, l] = paintHsl(c);
  return `hsl(${h} ${s * 100}% ${l * 100}%)`;
};
const where = (p: number) => PATCHES[p].name.toLowerCase();
const portrait = (v: number) => `${import.meta.env.BASE_URL}img/blendling-${VARIANTS[v % VARIANTS.length]}.png`;

function Avatar({ v, size = 26 }: { v: number; size?: number }) {
  return <img className="avatar" src={portrait(v)} width={size} height={size} alt="" />;
}

function Steps({ items, at }: { items: string[]; at: number }) {
  return (
    <ol className="steps">
      {items.map((s, i) => (
        <li key={s} className={i < at ? "done" : i === at ? "now" : ""}>
          <span>{i < at ? "✓" : i + 1}</span>
          {s}
        </li>
      ))}
    </ol>
  );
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

  // hide
  const [spot, setSpot] = useState<Pick | null>(null);
  const [paint, setPaint] = useState({ hue: 0, shade: 4, pattern: 0 });
  // seek
  const [seekStep, setSeekStep] = useState<"scan" | "aim">("scan");
  const [scanPick, setScanPick] = useState<number[]>([]);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [shots, setShots] = useState<Shot[]>([]);
  const [result, setResult] = useState<{ shots: Shot[]; r: SeekResult } | null>(null);
  // timer (pauses while the chain is working)
  const [deadline, setDeadline] = useState(0);
  const [now, setNow] = useState(Date.now());
  const busySince = useRef<number | null>(null);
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
  // waiting on the chain does not eat the player's 120 seconds
  useEffect(() => {
    if (busy && busySince.current == null) busySince.current = Date.now();
    if (!busy && busySince.current != null) {
      const paused = Date.now() - busySince.current;
      busySince.current = null;
      setDeadline((d) => (d ? d + paused : d));
    }
  }, [busy]);
  const left = Math.max(0, Math.ceil((deadline - (busySince.current ?? now)) / 1000));
  const lastTick = useRef(0);
  useEffect(() => {
    if ((screen === "hide" || screen === "seek") && left > 0 && left <= 10 && lastTick.current !== left) {
      lastTick.current = left;
      sfx.tick();
    }
  }, [left, screen]);

  const color = paintOf(paint.hue, paint.shade);

  // ---- scene sync
  useEffect(() => {
    const r = room.current;
    if (!r) return;
    r.setCipher(cipher && screen === "lobby");
    r.hoverEnabled = screen === "hide" || screen === "seek";
    r.setNotes(screen === "lobby" || screen === "seek" ? notes : []);
    const tints: Record<number, number | null> = {};
    if (screen === "seek") {
      if (seekStep === "scan") for (const z of scanPick) tints[z] = TINT_PICK;
      if (scanResult) scanResult.zones.forEach((z, k) => (tints[z] = scanResult.counts[k] > 0 ? TINT_WARM : TINT_COLD));
    }
    r.setZones(tints);
    r.clearMarkers();
    r.clearActors();
    if (screen === "lobby") {
      if (view.mine) r.addActor(view.mine.paint, view.mine.pattern, view.mine.patch, view.mine.cell, { glow: true, variant: myVariant });
      for (const x of xray) r.addActor(x.paint, x.pattern, x.patch, x.cell, { variant: variantOf(x.owner) });
    }
    if (screen === "hide" && spot) r.addActor(color, paint.pattern, spot.patch, spot.cell, { variant: myVariant });
    if (screen === "seek") shots.forEach((s, i) => r.addTarget(s.patch, s.cell, i + 1));
  }, [screen, spot, color, paint.pattern, shots, view.mine, cipher, xray.length, notes, assets, myVariant, seekStep, scanPick, scanResult]);

  const onPick = useCallback(
    (p: Pick) => {
      if (screen === "hide") {
        setSpot(p);
        sfx.click();
      }
      if (screen === "seek" && seekStep === "scan") {
        const z = ZONE_OF[p.patch];
        setScanPick((zs) => (zs.includes(z) ? zs.filter((x) => x !== z) : [...zs, z].slice(-SCAN_ZONES)));
        sfx.mark();
      }
      if (screen === "seek" && seekStep === "aim")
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
    [screen, seekStep],
  );
  useEffect(() => {
    if (room.current) room.current.onPick = onPick;
  }, [onPick]);

  // ---- flows
  const startHide = () => {
    setSpot(null);
    setPaint({ hue: Math.floor(Math.random() * HUES), shade: 4, pattern: 0 });
    setDeadline(Date.now() + HIDE_SECONDS * 1000);
    setScreen("hide");
    room.current?.stopIdle();
  };
  const startSeek = () => {
    setShots([]);
    setScanPick([]);
    setScanResult(null);
    setSeekStep("scan");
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

  const doScan = async () => {
    if (!scanPick.length) return;
    try {
      const counts = await actions.scan(scanPick);
      setScanResult({ zones: scanPick, counts });
      if (counts.some((c) => c > 0)) sfx.rustle();
      else sfx.miss();
      setSeekStep("aim");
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
      rm.setZones({});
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

  // time is up: hide where you are / fire what you have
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
  const playing = screen === "hide" || screen === "seek";

  const stageHint =
    screen === "hide"
      ? spot
        ? `On the ${where(spot.patch)}. Paint yourself to match.`
        : "Tap any surface to hide there"
      : screen === "seek"
        ? seekStep === "scan"
          ? "Tap the room to pick up to two areas to scan"
          : `Tap where they hide · ${SHOTS - shots.length} shots left`
        : null;

  return (
    <div className="app">
      <div className="stage" ref={stage}>
        {playing && (
          <div className={`timer ${left <= 15 ? "hurry" : ""} ${busy ? "paused" : ""}`}>
            <b>{left}</b>s{busy && <small> paused</small>}
          </div>
        )}
        {stageHint && <div className="hint-top">{stageHint}</div>}
        {playing && !touch && (
          <button className="walk-btn" onClick={() => room.current?.setWalk(!walk.on)} title={walk.on ? "" : "WASD to move, mouse to look"}>
            {walk.on ? "🛰 Orbit" : "🚶 Walk"}
          </button>
        )}
        {walk.on && walk.locked && <div className="crosshair" />}
        {cipher && screen === "lobby" && (
          <div className="cipher-note">What the chain sees: an empty room. Every spot, paint job, scan and shot is ciphertext.</div>
        )}
      </div>

      <aside className="panel">
        <header className="top">
          <div className="brand">
            <span className="logo">🦎</span>
            <h1>Blendlings</h1>
          </div>
          <div className="top-actions">
            <button className={`pill ${mode === "sepolia" ? "live" : ""}`} onClick={() => (setMode(mode === "practice" ? "sepolia" : "practice"), backToLobby())}>
              {mode === "practice" ? "Practice" : "Sepolia"}
            </button>
            <button className="icon" onClick={() => setHelp(true)} aria-label="How to play">
              ?
            </button>
            <button
              className="icon"
              onClick={() => {
                setMuted(!muted);
                setMutedState(!muted);
              }}
              aria-label={muted ? "Unmute" : "Mute"}
            >
              {muted ? "🔇" : "🔊"}
            </button>
          </div>
        </header>

        {needsWallet ? (
          <Connect onConnect={actions.connect} busy={!!busy} />
        ) : mode === "sepolia" && !view.joined ? (
          <div className="card">
            <h3>Welcome</h3>
            <p className="muted">Claim starter seeds. They are game points with no value.</p>
            <button className="primary wide" disabled={!!busy} onClick={() => actions.join().catch(() => {})}>
              Claim 300 seeds
            </button>
          </div>
        ) : screen === "hide" ? (
          <HidePanel
            spot={spot}
            paint={paint}
            setPaint={setPaint}
            color={color}
            busy={!!busy}
            onLock={lockIn}
            onCancel={backToLobby}
            seeds={view.seeds}
            variant={myVariant}
            setVariant={setMyVariant}
          />
        ) : screen === "seek" ? (
          <SeekPanel
            step={seekStep}
            setStep={setSeekStep}
            scanPick={scanPick}
            setScanPick={setScanPick}
            scanResult={scanResult}
            onScan={doScan}
            shots={shots}
            setShots={setShots}
            busy={!!busy}
            onFire={fire}
            onCancel={backToLobby}
            others={view.othersHiding}
            seeds={view.seeds}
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
          Zama Protocol (FHEVM) · Developer Program Season 5
          {CONTRACT && (
            <>
              {" · "}
              <a href={`https://sepolia.etherscan.io/address/${CONTRACT}`} target="_blank" rel="noreferrer">
                contract
              </a>
            </>
          )}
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
              {alert.by} found you on the {where(alert.hider.patch)} and took {alert.bounty} seeds.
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

// ------------------------------------------------------------------ lobby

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
      <div className="chips">
        <span title="seeds">🌱 {view.seeds}</span>
        <span title="catches">🎯 {view.catches}</span>
        <span title="escapes">🏃 {view.escapes}</span>
        {view.canRefill && (
          <button className="link" disabled={busy} onClick={props.onRefill}>
            refill
          </button>
        )}
      </div>

      {m ? (
        <div className="card mine">
          <div className="row">
            <Avatar v={props.myVariant} size={48} />
            <div>
              <b>You're hiding on the {where(m.patch)}</b>
              <p className={`grade ${g!.tone}`}>
                {g!.label} camouflage · bounty <b>{m.bounty}</b>
              </p>
            </div>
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
              A shot is being settled.{" "}
              <button className="link" disabled={busy} onClick={props.onResolve}>
                Settle now
              </button>
            </p>
          )}
        </div>
      ) : (
        <button className="big-btn hide" disabled={busy || view.roomFull || view.seeds < HIDE_STAKE} onClick={props.onHide}>
          <span>🎨 Hide</span>
          <small>{view.roomFull ? "The room is full" : `Paint yourself into the room · ${HIDE_STAKE} seeds`}</small>
        </button>
      )}
      <button className="big-btn seek" disabled={busy || view.othersHiding === 0 || view.seeds < SEEK_COST} onClick={props.onSeek}>
        <span>🎯 Seek</span>
        <small>{view.othersHiding === 0 ? "Nobody else is hiding" : `${view.othersHiding} hiding · scan, then 5 paint shots`}</small>
      </button>

      <details className="card more">
        <summary>Room activity</summary>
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
        {view.leaders.some((l) => l.catches || l.escapes) && (
          <table className="leaders">
            <tbody>
              {view.leaders.slice(0, 5).map((l, i) => (
                <tr key={i} className={l.me ? "me" : ""}>
                  <td>
                    {["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`} {l.name}
                  </td>
                  <td>🎯 {l.catches}</td>
                  <td>🏃 {l.escapes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <ul className="news">
          {view.feed.slice(0, 8).map((f) => (
            <li key={f.id} className={f.kind}>
              {f.text}
            </li>
          ))}
        </ul>
        <label className="toggle">
          <input type="checkbox" checked={props.cipher} onChange={(e) => props.setCipher(e.target.checked)} /> Show what the chain sees
        </label>
      </details>
    </>
  );
}

// ------------------------------------------------------------------ hide

function HidePanel(props: {
  spot: Pick | null;
  paint: { hue: number; shade: number; pattern: number };
  setPaint: (p: { hue: number; shade: number; pattern: number }) => void;
  color: number;
  busy: boolean;
  onLock: () => void;
  onCancel: () => void;
  seeds: number;
  variant: number;
  setVariant: (v: number) => void;
}) {
  const { paint, setPaint, spot } = props;
  const hueTrack = `linear-gradient(90deg, ${[...Array(HUES + 1).keys()].map((h) => css(paintOf(h % HUES, paint.shade))).join(",")})`;
  const shadeTrack = `linear-gradient(90deg, ${[...Array(SHADES).keys()].map((s) => css(paintOf(paint.hue, s))).join(",")})`;
  return (
    <div className="card flow">
      <Steps items={["Spot", "Paint", "Hide"]} at={spot ? 1 : 0} />
      {!spot ? (
        <>
          <p className="lead">Tap any surface in the room.</p>
          <div className="variants">
            {VARIANTS.map((v, i) => (
              <button key={v} className={props.variant === i ? "on" : ""} onClick={() => (props.setVariant(i), sfx.click())}>
                <Avatar v={i} size={52} />
                <span>{VARIANT_NAMES[v]}</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <p className="lead">
            Match the <b>{where(spot.patch)}</b> by eye.
          </p>
          {isBlocked(spot.patch, spot.cell) && <p className="warn-box">Under furniture: any shot on this surface finds you.</p>}
          <label className="slider">
            <span>Colour</span>
            <input
              type="range"
              min={0}
              max={HUES - 1}
              value={paint.hue}
              style={{ background: hueTrack }}
              onChange={(e) => setPaint({ ...paint, hue: Number(e.target.value) })}
              onPointerUp={() => sfx.paint()}
            />
          </label>
          <label className="slider">
            <span>Light</span>
            <input
              type="range"
              min={0}
              max={SHADES - 1}
              value={paint.shade}
              style={{ background: shadeTrack }}
              onChange={(e) => setPaint({ ...paint, shade: Number(e.target.value) })}
              onPointerUp={() => sfx.paint()}
            />
          </label>
          <div className="patterns">
            {PATTERNS.map((p, i) => (
              <button key={p} className={paint.pattern === i ? "on" : ""} onClick={() => (setPaint({ ...paint, pattern: i }), sfx.paint())}>
                <i className={`pat pat-${i}`} style={{ background: css(props.color) }} />
                {p}
              </button>
            ))}
          </div>
          <button className="primary wide" disabled={props.busy || props.seeds < HIDE_STAKE} onClick={props.onLock}>
            Hide here · {HIDE_STAKE} seeds
          </button>
        </>
      )}
      <button className="link center" onClick={props.onCancel}>
        Cancel
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ seek

function SeekPanel(props: {
  step: "scan" | "aim";
  setStep: (s: "scan" | "aim") => void;
  scanPick: number[];
  setScanPick: (z: number[]) => void;
  scanResult: ScanResult | null;
  onScan: () => void;
  shots: Shot[];
  setShots: (s: Shot[]) => void;
  busy: boolean;
  onFire: () => void;
  onCancel: () => void;
  others: number;
  seeds: number;
  notes: number;
  onClearNotes: () => void;
}) {
  const { step, scanPick, scanResult } = props;
  const toggle = (z: number) =>
    props.setScanPick(scanPick.includes(z) ? scanPick.filter((x) => x !== z) : [...scanPick, z].slice(-SCAN_ZONES));
  return (
    <div className="card flow">
      <Steps items={["Scan", "Aim", "Fire"]} at={step === "scan" ? 0 : props.shots.length ? 2 : 1} />
      {step === "scan" ? (
        <>
          <p className="lead">
            Pick up to two areas. The chain counts who hides there, and <b>only you</b> see the number.
          </p>
          <div className="zones">
            {ZONE_NAMES.map((n, z) => (
              <button key={n} className={scanPick.includes(z) ? "on" : ""} onClick={() => toggle(z)}>
                {n}
              </button>
            ))}
          </div>
          <button className="primary wide" disabled={props.busy || !scanPick.length || props.seeds < SCAN_COST + SEEK_COST} onClick={props.onScan}>
            Scan · {SCAN_COST} seeds
          </button>
          <button className="link center" onClick={() => props.setStep("aim")}>
            Skip the scan
          </button>
        </>
      ) : (
        <>
          {scanResult && (
            <ul className="scan-result">
              {scanResult.zones.map((z, k) => (
                <li key={z} className={scanResult.counts[k] ? "warm" : "cold"}>
                  <span>{ZONE_NAMES[z]}</span>
                  <b>{scanResult.counts[k] ? `${scanResult.counts[k]} hiding` : "empty"}</b>
                </li>
              ))}
            </ul>
          )}
          <p className="lead">Tap up to {SHOTS} spots, then fire.</p>
          <div className="ammo">
            {[...Array(SHOTS).keys()].map((i) => (
              <span key={i} className={i < props.shots.length ? "on" : ""} />
            ))}
            {props.shots.length > 0 && (
              <button className="link" onClick={() => props.setShots([])}>
                clear
              </button>
            )}
          </div>
          <button className="primary wide fire" disabled={props.busy || !props.shots.length} onClick={props.onFire}>
            🎯 Fire · {SEEK_COST} seeds
          </button>
          {props.notes > 0 && (
            <p className="muted small">
              ? and × mark your earlier rustles and misses (only you see them).{" "}
              <button className="link" onClick={props.onClearNotes}>
                Forget
              </button>
            </p>
          )}
        </>
      )}
      <button className="link center" onClick={props.onCancel}>
        Cancel
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ results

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
            Caught {r.caught.length}! +{total}
          </h2>
          <ul className="caught">
            {r.caught.map((c, i) => (
              <li key={i}>
                <Avatar v={variantOf(c.owner)} size={34} />
                <span className="swatch" style={{ background: css(c.paint) }} /> {c.name} · {where(c.patch)}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <div className="big">🍃</div>
          <h2>All missed</h2>
          <p className="muted">Your fee went to the hiders. Nobody saw where you aimed.</p>
        </>
      )}
      {rustled.length > 0 && <p className="rustle">✨ {rustled.length} shot{rustled.length > 1 ? "s" : ""} landed on a surface where someone hides. Aim closer next time.</p>}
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
          <p className="muted">Connect a wallet on Ethereum Sepolia. You'll sign once to read your own spot, paint and scans.</p>
          <button className="primary wide" disabled={busy} onClick={() => onConnect().catch(() => {})}>
            Connect wallet
          </button>
        </>
      ) : !CONTRACT ? (
        <p className="muted">This build has no contract address yet. Practice works offline.</p>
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
              <Avatar key={v} v={i} size={84} />
            ))}
          </div>
        )}
        <ul className="how">
          <li>
            <b>🎨 Hide</b> Stick to any surface and paint yourself to match it, by eye.
          </li>
          <li>
            <b>🔍 Scan</b> Seekers ask the chain how many hide in two areas. Only they see the answer.
          </li>
          <li>
            <b>🎯 Shoot</b> Five paint shots. Good camouflage means they must land very close.
          </li>
        </ul>
        <p className="muted small">
          Spots, paint, scans and shots are all encrypted. The contract compares ciphertexts, so nobody, not even the game, knows where
          anyone is. Only a catch is revealed.
        </p>
        <button className="primary wide" onClick={onClose}>
          {first ? "Play" : "Got it"}
        </button>
      </div>
    </div>
  );
}
