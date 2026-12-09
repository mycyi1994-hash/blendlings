import { useCallback, useEffect, useRef, useState } from "react";
import { HIDE_SECONDS, HIDE_STAKE, SCAN_COST, SEEK_COST, SEEK_SECONDS, SHOTS, type CaughtInfo, type SeekResult, type Shot } from "../game/engine.ts";
import { HUES, PARTS, PATCHES, PATTERNS, POSES, SCAN_ZONES, SHADES, ZONE_NAMES, isBlocked, paintHsl, paintOf, type Look } from "../game/room.ts";
import { CONTRACT, walletAvailable } from "../chain/browser.ts";
import { REACH, Room, type PlayPick, type PlayStatus } from "../three/scene.ts";
import { NEUTRAL_LOOK, SEEKER_LOOK } from "../three/avatar.ts";
import { grade, useGame, type Mode, type View } from "./useGame.ts";
import { isMuted, setMuted, sfx } from "./sfx.ts";

type Note = { patch: number; cell: number; kind: "miss" | "rustle"; at: number };
type Screen = "lobby" | "hide" | "seek" | "results";
type ScanResult = { zones: number[]; counts: number[] };
type Spot = { patch: number; cell: number };

const NOTES_MAX = 24;
/** ?relaxed gives five times the time (for slow machines, tests and demos). */
const TIME_SCALE = typeof location !== "undefined" && new URLSearchParams(location.search).has("relaxed") ? 5 : 1;
const touch = typeof window !== "undefined" && matchMedia("(pointer: coarse)").matches;
const TINT_PICK = 0xffd166;
const TINT_WARM = 0xff7a3d;
const TINT_COLD = 0x5a7fbf;

const css = (c: number) => {
  const [h, s, l] = paintHsl(c);
  return `hsl(${h} ${s * 100}% ${l * 100}%)`;
};
const where = (p: number) => PATCHES[p].name.toLowerCase();
const img = (f: string) => `${import.meta.env.BASE_URL}img/${f}`;
const copyLook = (l: Look): Look => ({ paints: [...l.paints], patterns: [...l.patterns], pose: l.pose });

function Portrait({ size = 26 }: { size?: number }) {
  return <img className="avatar" src={img("blendling.png")} width={size} height={size} alt="" />;
}

function Swatches({ look }: { look: Look }) {
  return (
    <span className="swatches" title={PARTS.join(" · ")}>
      {PARTS.map((p, k) => (
        <i key={p} className={`pat pat-${look.patterns[k]}`} style={{ background: css(look.paints[k]) }} />
      ))}
    </span>
  );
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

function randomLook(): Look {
  const c = paintOf(Math.floor(Math.random() * HUES), 4);
  return { ...copyLook(NEUTRAL_LOOK), paints: [c, c, c, c] };
}

export default function App() {
  // ?live opens straight in Sepolia mode (the deploy page links here)
  const [mode, setMode] = useState<Mode>(() => (typeof location !== "undefined" && new URLSearchParams(location.search).has("live") ? "sepolia" : "practice"));
  const [screen, setScreen] = useState<Screen>("lobby");
  const [intro, setIntro] = useState(true);
  const [help, setHelp] = useState(false);
  const [cipher, setCipher] = useState(false);
  const { view, actions, busy, error, setError, alert, setAlert, xray } = useGame(mode);
  const room = useRef<Room | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [hint, setHint] = useState<string | null>(null);
  const hintTimer = useRef(0);
  const flash = (h: string) => {
    setHint(h);
    clearTimeout(hintTimer.current);
    hintTimer.current = window.setTimeout(() => setHint(null), 2200);
  };

  // playing
  const [status, setStatus] = useState<PlayStatus | null>(null);
  // hide
  const [spot, setSpot] = useState<Spot | null>(null);
  const [look, setLook] = useState<Look>(randomLook);
  const [part, setPart] = useState(1);
  // seek
  const [scanPick, setScanPick] = useState<number[]>([]);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [shots, setShots] = useState<Shot[]>([]);
  const [result, setResult] = useState<{ shots: Shot[]; r: SeekResult } | null>(null);
  // timer (pauses while the chain is working)
  const [deadline, setDeadline] = useState(0);
  const [now, setNow] = useState(Date.now());
  const busySince = useRef<number | null>(null);
  const [muted, setMutedState] = useState(isMuted());
  const [assets, setAssets] = useState(false);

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
    r.onPlayStatus = (s) => {
      setStatus(s);
      if (!s.perched && !s.hopping) setSpot(null);
    };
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

  // ---- scene sync
  useEffect(() => {
    const r = room.current;
    if (!r) return;
    r.setCipher(cipher && screen === "lobby");
    r.setNotes(screen === "lobby" || screen === "seek" ? notes : []);
    const tints: Record<number, number | null> = {};
    if (screen === "seek") {
      for (const z of scanPick) tints[z] = TINT_PICK;
      if (scanResult) scanResult.zones.forEach((z, k) => (tints[z] = scanResult.counts[k] > 0 ? TINT_WARM : TINT_COLD));
    }
    r.setZones(tints);
    if (screen === "lobby") {
      r.clearMarkers();
      r.clearActors();
      if (view.mine) r.addActor(view.mine, view.mine.patch, view.mine.cell, { glow: true });
      for (const x of xray) r.addActor(x, x.patch, x.cell);
    }
    if (screen === "hide") r.clearActors();
  }, [screen, view.mine, cipher, xray.length, notes, assets, scanPick, scanResult]);

  useEffect(() => {
    if (screen === "hide") room.current?.setPlayLook(look);
  }, [look, screen]);

  const onPlayPick = useCallback(
    (p: PlayPick | null) => {
      const r = room.current!;
      if (screen === "hide") {
        if (!p) return flash("Not a hiding surface. Try the floor, walls or furniture.");
        if (p.dist > REACH) return flash("Too far to hop. Walk closer.");
        r.perchAt(p, look.pose);
        setSpot({ patch: p.patch, cell: p.cell });
        sfx.click();
      }
      if (screen === "seek") {
        if (busy) return;
        if (!p) return flash("Nobody can hide there.");
        if (shots.length >= SHOTS) return flash("Out of paint. Fire!");
        r.throwAt(p, shots.length + 1);
        sfx.mark();
        sfx.splat(0.35);
        const next = [...shots, { patch: p.patch, cell: p.cell }];
        setShots(next);
        if (next.length >= SHOTS) {
          r.releaseMouse();
          flash("Five shots ready. Fire!");
        }
      }
    },
    [screen, look.pose, shots, busy],
  );
  useEffect(() => {
    if (room.current) room.current.onPlayPick = onPlayPick;
  }, [onPlayPick]);

  // ---- flows
  const startHide = () => {
    setSpot(null);
    const l = randomLook();
    setLook(l);
    setPart(1);
    setDeadline(Date.now() + HIDE_SECONDS * 1000 * TIME_SCALE);
    setScreen("hide");
    room.current?.clearMarkers();
    room.current?.startPlay("hide", l, "first");
  };
  const startSeek = () => {
    setShots([]);
    setScanPick([]);
    setScanResult(null);
    setDeadline(Date.now() + SEEK_SECONDS * 1000 * TIME_SCALE);
    setScreen("seek");
    room.current?.clearMarkers();
    room.current?.clearActors();
    room.current?.startPlay("seek", SEEKER_LOOK, "first");
  };
  /** Back to the room view; with a spot, the camera flies to it (e.g. to show where you just hid). */
  const backToLobby = (show?: Spot) => {
    room.current?.endPlay();
    setStatus(null);
    setScreen("lobby");
    setResult(null);
    if (show) room.current?.focus(show.patch, show.cell, 1.8);
    else room.current?.overview();
  };

  const lockIn = async () => {
    if (!spot) return;
    try {
      await actions.hide({ ...spot, ...look });
      sfx.lock();
      backToLobby(spot);
    } catch {
      /* shown */
    }
  };

  const doScan = async () => {
    if (!scanPick.length) return;
    try {
      const counts = await actions.scan(scanPick);
      setScanResult({ zones: scanPick, counts });
      setScanPick([]);
      if (counts.some((c) => c > 0)) sfx.rustle();
      else sfx.miss();
    } catch {
      /* shown */
    }
  };

  const fire = async () => {
    if (!shots.length || busy) return;
    const fired = shots;
    sfx.fire();
    room.current?.releaseMouse();
    try {
      const r = await actions.seek(fired);
      const rm = room.current!;
      const kinds = fired.map((s, k) => (r.caught.some((c) => c.patch === s.patch) ? "hit" : r.rustles & (1 << k) ? "rustle" : "miss") as "hit" | "rustle" | "miss");
      rm.setZones({});
      rm.settleShots(fired, kinds);
      fired.forEach((_, k) => kinds[k] === "rustle" && sfx.rustle(k * 0.35 + 0.2));
      const end = fired.length * 350 + 300;
      if (r.caught.length) sfx.catch(end / 1000);
      else setTimeout(() => sfx.miss(), end);
      const caughtPatches = new Set(r.caught.map((c) => c.patch));
      const fresh: Note[] = fired
        .map((s, k) => ({ ...s, kind: kinds[k], at: Date.now() }))
        .filter((n): n is Note => n.kind !== "hit" && !caughtPatches.has(n.patch));
      saveNotes([...fresh, ...notes.filter((n) => !caughtPatches.has(n.patch))].slice(0, NOTES_MAX));
      setTimeout(() => {
        r.caught.forEach((c) => rm.addActor(c, c.patch, c.cell, { pop: true, glow: true, wave: true }));
      }, end);
      setTimeout(() => {
        rm.endPlay();
        setStatus(null);
        setResult({ shots: fired, r });
        setScreen("results");
        if (r.caught[0]) rm.focus(r.caught[0].patch, r.caught[0].cell, 1.8);
      }, end + 900);
    } catch {
      /* shown */
    }
  };

  // keyboard: Enter fires, Esc is the browser's (frees the mouse)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && screen === "seek" && shots.length) fire();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // time is up: hide where you are / fire what you have
  useEffect(() => {
    if (left > 0 || busy) return;
    if (screen === "hide") {
      if (spot) lockIn();
      else {
        flash("Time's up!");
        backToLobby();
      }
    }
    if (screen === "seek") {
      if (shots.length) fire();
      else backToLobby();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left]);

  // Caught while hiding: a banner if you are busy playing (it fades by itself), the full reveal once you are back
  // in the room.
  const [bannerGone, setBannerGone] = useState(false);
  useEffect(() => {
    if (!alert) return;
    sfx.caught();
    setBannerGone(false);
    const t = setTimeout(() => setBannerGone(true), 6000);
    return () => clearTimeout(t);
  }, [alert]);
  useEffect(() => {
    if (!alert || screen !== "lobby" || !room.current) return;
    const r = room.current;
    r.clearActors();
    r.addActor(alert.hider, alert.hider.patch, alert.hider.cell, { wave: true });
    r.splat(alert.hider.patch, alert.hider.cell, "hit", 200);
    r.focus(alert.hider.patch, alert.hider.cell, 1.8);
  }, [alert, screen]);

  (window as any).__xray = xray;
  const needsWallet = mode === "sepolia" && !view.ready;
  const playing = (screen === "hide" || screen === "seek") && !!status;
  const perched = !!status?.perched;
  const aim = status?.aim ?? null;
  const showCross = playing && !(perched && status?.view === "third");
  const aimText = !playing || !showCross
    ? null
    : aim
      ? screen === "hide"
        ? aim.dist <= REACH
          ? `${PATCHES[aim.patch].name} · ${touch ? "tap" : "click"} to stick here`
          : `${PATCHES[aim.patch].name} · too far`
        : PATCHES[aim.patch].name
      : null;

  return (
    <div className="app">
      <div className="stage" ref={stage}>
        {playing && (
          <div className={`timer ${left <= 15 ? "hurry" : ""} ${busy ? "paused" : ""}`}>
            <b>{left}</b>s{busy && <small> paused</small>}
          </div>
        )}
        {hint && <div className="hint-top">{hint}</div>}
        {showCross && <div className={`crosshair ${screen === "seek" ? "seek" : ""}`} />}
        {aimText && <div className="aim-label">{aimText}</div>}
        {playing && (
          <div className="hud-right">
            <button className="hud-btn" onClick={() => room.current?.setView(status!.view === "first" ? "third" : "first")} title="V">
              {status!.view === "first" ? "👁 1st person" : "🎥 3rd person"}
            </button>
          </div>
        )}
        {playing && screen === "seek" && (
          <div className="hud-ammo">
            {[...Array(SHOTS).keys()].map((i) => (
              <span key={i} className={i < SHOTS - shots.length ? "on" : ""} />
            ))}
          </div>
        )}
        {playing && !touch && (
          <div className="keys">
            {perched ? (
              <>
                <b>Drag</b> look around yourself · <b>Space</b> climb down · <b>V</b> view
              </>
            ) : status?.locked ? (
              <>
                <b>WASD</b> move · <b>Space</b> jump{screen === "seek" ? <> · <b>E</b> hop up</> : null} · <b>V</b> view · <b>Click</b>{" "}
                {screen === "hide" ? "stick to a surface" : "throw paint"} · <b>Esc</b> mouse
              </>
            ) : (
              <>
                <b>Click the room</b> to look around
              </>
            )}
          </div>
        )}
        {playing && touch && !perched && <Stick onMove={(x, y) => room.current?.setStick(x, y)} />}
        {playing && touch && (
          <button className="hud-jump" onClick={() => room.current?.jump()}>
            {perched ? "⤓" : "⤒"}
          </button>
        )}
        {cipher && screen === "lobby" && (
          <div className="cipher-note">What the chain sees: an empty room. Every spot, paint job, pose, scan and shot is ciphertext.</div>
        )}
      </div>

      <aside className="panel">
        <header className="top">
          <div className="brand">
            <img className="logo-img" src={img("blendling.png")} alt="" />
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
            spot={perched ? spot : null}
            look={look}
            setLook={(l) => setLook(l)}
            part={part}
            setPart={(k) => {
              setPart(k);
              room.current?.highlightPart(k);
            }}
            setPose={(p) => {
              setLook({ ...look, pose: p });
              room.current?.setPlayPose(p);
              sfx.click();
            }}
            busy={!!busy}
            onLock={lockIn}
            onLeave={() => room.current?.leavePerch()}
            onCancel={() => backToLobby()}
            seeds={view.seeds}
          />
        ) : screen === "seek" ? (
          <SeekPanel
            scanPick={scanPick}
            setScanPick={setScanPick}
            scanResult={scanResult}
            onScan={doScan}
            shots={shots}
            onUndo={() => {
              room.current?.dropLastThrow();
              setShots(shots.slice(0, -1));
              sfx.unmark();
            }}
            busy={!!busy}
            onFire={fire}
            onCancel={() => backToLobby()}
            seeds={view.seeds}
            notes={notes.length}
            onClearNotes={() => saveNotes([])}
          />
        ) : screen === "results" && result ? (
          <Results res={result} onDone={() => backToLobby()} />
        ) : (
          <Lobby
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
            onFocusMine={() => view.mine && room.current?.focus(view.mine.patch, view.mine.cell, 1.8)}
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
      {alert && screen !== "lobby" && !bannerGone && (
        <div className="alert-banner" onClick={() => setBannerGone(true)}>
          🎯 {alert.by} found your Blendling on the {where(alert.hider.patch)} (−{alert.bounty})
        </div>
      )}
      {alert && screen === "lobby" && (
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

// ------------------------------------------------------------------ touch joystick

function Stick({ onMove }: { onMove: (x: number, y: number) => void }) {
  const [knob, setKnob] = useState<{ x: number; y: number } | null>(null);
  const base = useRef<HTMLDivElement>(null);
  const move = (e: React.PointerEvent) => {
    const r = base.current!.getBoundingClientRect();
    const R = r.width / 2;
    let x = (e.clientX - r.left - R) / R;
    let y = (e.clientY - r.top - R) / R;
    const l = Math.hypot(x, y);
    if (l > 1) {
      x /= l;
      y /= l;
    }
    setKnob({ x, y });
    onMove(x, -y);
  };
  const end = () => {
    setKnob(null);
    onMove(0, 0);
  };
  return (
    <div
      ref={base}
      className="stick"
      onPointerDown={(e) => {
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={(e) => knob && move(e)}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <span style={knob ? { transform: `translate(${knob.x * 34}px, ${knob.y * 34}px)` } : undefined} />
    </div>
  );
}

// ------------------------------------------------------------------ lobby

function Lobby(props: {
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
            <Portrait size={48} />
            <div>
              <b>You're hiding on the {where(m.patch)}</b>
              <p className={`grade ${g!.tone}`}>
                {g!.label} camouflage · bounty <b>{m.bounty}</b>
              </p>
              <p className="muted small">
                <Swatches look={m} /> {POSES[m.pose] ?? ""}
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
          <small>{view.roomFull ? "The room is full" : `Walk in, stick to a surface, paint yourself · ${HIDE_STAKE} seeds`}</small>
        </button>
      )}
      <button className="big-btn seek" disabled={busy || view.othersHiding === 0 || view.seeds < SEEK_COST} onClick={props.onSeek}>
        <span>🎯 Seek</span>
        <small>{view.othersHiding === 0 ? "Nobody else is hiding" : `${view.othersHiding} hiding · scan, then throw 5 paint balls`}</small>
      </button>

      <details className="card more">
        <summary>Room activity</summary>
        <ul className="slots">
          {view.slots.map((s, i) => (
            <li key={i} className={s ? (s.mine ? "me" : "") : "empty"}>
              <span className="who">
                {s && <Portrait />}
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
  spot: Spot | null;
  look: Look;
  setLook: (l: Look) => void;
  part: number;
  setPart: (k: number) => void;
  setPose: (p: number) => void;
  busy: boolean;
  onLock: () => void;
  onLeave: () => void;
  onCancel: () => void;
  seeds: number;
}) {
  const { look, part, spot } = props;
  const c = look.paints[part];
  const hue = c >> 3;
  const shade = c & 7;
  const setPart = (paint: number, pattern = look.patterns[part]) => {
    const l = copyLook(look);
    l.paints[part] = paint;
    l.patterns[part] = pattern;
    props.setLook(l);
  };
  const hueTrack = `linear-gradient(90deg, ${[...Array(HUES + 1).keys()].map((h) => css(paintOf(h % HUES, shade))).join(",")})`;
  const shadeTrack = `linear-gradient(90deg, ${[...Array(SHADES).keys()].map((s) => css(paintOf(hue, s))).join(",")})`;
  const patch = spot ? PATCHES[spot.patch] : null;
  const twoTone = patch && patch.backName !== patch.name;
  return (
    <div className="card flow">
      <Steps items={["Find a spot", "Paint & pose", "Hide"]} at={spot ? 1 : 0} />
      {!spot || !patch ? (
        <>
          <p className="lead">Walk to a hiding spot and {touch ? "tap" : "click"} any surface to stick to it.</p>
          <ul className="tips">
            <li>Floors, walls and furniture all work. Jump onto low furniture, hop onto the rest.</li>
            {touch ? (
              <li>Joystick to walk, ⤒ to jump, 👁 to switch first / third person, drag to look.</li>
            ) : (
              <li>
                Press <b>V</b> (or the 👁 button) to switch first / third person.
              </li>
            )}
          </ul>
        </>
      ) : (
        <>
          <p className="lead">
            On the <b>{where(patch.id)}</b>.{" "}
            {twoTone ? (
              <>
                Legs match the {where(patch.id)}; head, torso and arms match the <b>{patch.backName.toLowerCase()}</b> behind you.
              </>
            ) : (
              <>Match it by eye, every part.</>
            )}
          </p>
          {isBlocked(patch.id, spot.cell) && <p className="warn-box">Inside furniture: any shot on this surface finds you.</p>}
          <div className="parts">
            {PARTS.map((name, k) => (
              <button key={name} className={part === k ? "on" : ""} onClick={() => props.setPart(k)}>
                <i className={`pat pat-${look.patterns[k]}`} style={{ background: css(look.paints[k]) }} />
                {name}
              </button>
            ))}
          </div>
          <label className="slider">
            <span>Colour</span>
            <input
              type="range"
              min={0}
              max={HUES - 1}
              value={hue}
              style={{ background: hueTrack }}
              onChange={(e) => setPart(paintOf(Number(e.target.value), shade))}
              onPointerUp={() => sfx.paint()}
            />
          </label>
          <label className="slider">
            <span>Light</span>
            <input
              type="range"
              min={0}
              max={SHADES - 1}
              value={shade}
              style={{ background: shadeTrack }}
              onChange={(e) => setPart(paintOf(hue, Number(e.target.value)))}
              onPointerUp={() => sfx.paint()}
            />
          </label>
          <div className="patterns">
            {PATTERNS.map((p, i) => (
              <button key={p} className={look.patterns[part] === i ? "on" : ""} onClick={() => (setPart(c, i), sfx.paint())}>
                <i className={`pat pat-${i}`} style={{ background: css(c) }} />
                {p}
              </button>
            ))}
          </div>
          <button
            className="link"
            onClick={() => {
              props.setLook({ ...look, paints: look.paints.map(() => c), patterns: look.patterns.map(() => look.patterns[part]) });
              sfx.paint();
            }}
          >
            Copy {PARTS[part].toLowerCase()} to every part
          </button>
          <div className="poses">
            {POSES.map((p, i) => (
              <button key={p} className={look.pose === i ? "on" : ""} onClick={() => props.setPose(i)} title={p}>
                <img src={img(`pose-${p.toLowerCase()}.png`)} alt="" onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />
                <span>{p}</span>
              </button>
            ))}
          </div>
          <p className="muted small">Poses are just for show. Only your paint decides how well you hide.</p>
          <button className="primary wide" disabled={props.busy || props.seeds < HIDE_STAKE} onClick={props.onLock}>
            Hide here · {HIDE_STAKE} seeds
          </button>
          <button className="link center" onClick={props.onLeave}>
            Climb down and look elsewhere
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
  scanPick: number[];
  setScanPick: (z: number[]) => void;
  scanResult: ScanResult | null;
  onScan: () => void;
  shots: Shot[];
  onUndo: () => void;
  busy: boolean;
  onFire: () => void;
  onCancel: () => void;
  seeds: number;
  notes: number;
  onClearNotes: () => void;
}) {
  const { scanPick, scanResult, shots } = props;
  const toggle = (z: number) =>
    props.setScanPick(scanPick.includes(z) ? scanPick.filter((x) => x !== z) : [...scanPick, z].slice(-SCAN_ZONES));
  return (
    <div className="card flow">
      <Steps items={["Scan", "Throw", "Fire"]} at={shots.length ? 2 : scanResult ? 1 : 0} />
      {scanResult ? (
        <ul className="scan-result">
          {scanResult.zones.map((z, k) => (
            <li key={z} className={scanResult.counts[k] ? "warm" : "cold"}>
              <span>{ZONE_NAMES[z]}</span>
              <b>{scanResult.counts[k] ? `${scanResult.counts[k]} hiding` : "empty"}</b>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <p className="lead">
            Scan up to two areas. The chain counts who hides there, and <b>only you</b> see the number.
          </p>
          <div className="zones">
            {ZONE_NAMES.map((n, z) => (
              <button key={n} className={scanPick.includes(z) ? "on" : ""} onClick={() => toggle(z)}>
                {n}
              </button>
            ))}
          </div>
          <button className="ghost wide" disabled={props.busy || !scanPick.length || props.seeds < SCAN_COST + SEEK_COST} onClick={props.onScan}>
            Scan · {SCAN_COST} seeds
          </button>
        </>
      )}
      <p className="lead">
        Walk around and {touch ? "tap" : "click"} surfaces to throw paint. {SHOTS - shots.length} of {SHOTS} left.
      </p>
      <div className="ammo" title="paint balls left">
        {[...Array(SHOTS).keys()].map((i) => (
          <span key={i} className={i < SHOTS - shots.length ? "on" : ""} />
        ))}
        {shots.length > 0 && (
          <button className="link" onClick={props.onUndo}>
            undo
          </button>
        )}
      </div>
      <button className="primary wide fire" disabled={props.busy || !shots.length} onClick={props.onFire}>
        🎯 Fire {shots.length || ""} · {SEEK_COST} seeds {!touch && <small>(Enter)</small>}
      </button>
      {props.notes > 0 && (
        <p className="muted small">
          ? and × mark your earlier rustles and misses (only you see them).{" "}
          <button className="link" onClick={props.onClearNotes}>
            Forget
          </button>
        </p>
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
  const caughtOn = new Set(r.caught.map((c) => c.patch));
  const rustled = shots.map((s, k) => ({ s, k })).filter(({ s, k }) => r.rustles & (1 << k) && !caughtOn.has(s.patch));
  return (
    <div className="card result">
      {r.caught.length ? (
        <>
          <div className="big">🎉</div>
          <h2>
            Caught {r.caught.length}! +{total}
          </h2>
          <ul className="caught">
            {r.caught.map((c: CaughtInfo, i) => (
              <li key={i}>
                <Portrait size={34} />
                <Swatches look={c} /> {c.name} · {where(c.patch)}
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
        <p className="muted">
          No contract yet. <a href={`${import.meta.env.BASE_URL}deploy.html`}>Deploy one with your wallet</a>, or play Practice offline.
        </p>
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
            {POSES.slice(0, 4).map((p) => (
              <img key={p} src={img(`pose-${p.toLowerCase()}.png`)} width={84} height={84} alt="" onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />
            ))}
          </div>
        )}
        <ul className="how">
          <li>
            <b>🚶 Walk in</b> as a smooth, faceless little mannequin, in first or third person.
          </li>
          <li>
            <b>🎨 Hide</b> Stick to any surface and paint head, torso, arms and legs by eye. Legs match what you stand on, the rest
            what's behind you.
          </li>
          <li>
            <b>🎯 Seek</b> Scan two areas, then throw five paint balls. Good camouflage means they must land very close.
          </li>
        </ul>
        <p className="muted small">
          Spots, paint, poses, scans and shots are all encrypted. The contract compares ciphertexts, so nobody, not even the game, knows
          where anyone is. Only a catch is revealed.
        </p>
        <button className="primary wide" onClick={onClose}>
          {first ? "Play" : "Got it"}
        </button>
      </div>
    </div>
  );
}
