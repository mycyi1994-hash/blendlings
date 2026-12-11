import { useCallback, useEffect, useRef, useState } from "react";
import { HIDE_SECONDS, HIDE_STAKE, SCAN_COST, SEEK_COST, SEEK_SECONDS, SHOTS, type CaughtInfo, type SeekResult, type Shot } from "../game/engine.ts";
import { HUES, LEVEL, PATCHES, POSES, SCAN_ZONES, ZONE_NAMES, camoError, catchRadius, hideWorld, nearestPaint, paintOf, shotPosAt, tileOf, wasHit, type HidePos, type Look, type V3 } from "../game/room.ts";
import { CONTRACT, hasContract } from "../chain/browser.ts";
import { askWallets, rememberWallet, watchWallets, type Wallet } from "../chain/wallets.ts";
import { Room, type Aim, type PlayStatus } from "../three/scene.ts";
import { NEUTRAL_LOOK, SEEKER_LOOK } from "../three/avatar.ts";
import { grade, useGame, type Mode, type View } from "./useGame.ts";
import { isMuted, setMuted, sfx } from "./sfx.ts";
import { Icon } from "./icons.tsx";
import { BodyDiagram, PaintDock } from "./PaintDock.tsx";
import { RoomMap } from "./RoomMap.tsx";
import { WaitingRoom } from "./WaitingRoom.tsx";

/** A ball the seeker remembers: where it landed (grid step and height) and what it found. */
type Note = { gx: number; gz: number; y: number; kind: "miss" | "rustle"; at: number };
type Screen = "lobby" | "hide" | "seek" | "results";
type ScanResult = { zones: number[]; counts: number[] };
/** Where you settled to hide: the floor region and grid step under your feet. */
type Spot = HidePos & { y: number };
/** A paint ball: where it lands on the grid, and the point and face it hit (for the splat). */
type Throw = Shot & { at: V3; normal: V3 };
type Kind = "hit" | "rustle" | "miss";

const NOTES_MAX = 24;
/** ?relaxed gives five times the time (for slow machines, tests and demos). */
const TIME_SCALE = typeof location !== "undefined" && new URLSearchParams(location.search).has("relaxed") ? 5 : 1;
const touch = typeof window !== "undefined" && matchMedia("(pointer: coarse)").matches;
const TINT_PICK = 0xffd166;
const TINT_WARM = 0xff7a3d;
const TINT_COLD = 0x5a7fbf;

const where = (region: number) => PATCHES[region]?.name.toLowerCase() ?? "floor";
const img = (f: string) => `${import.meta.env.BASE_URL}img/${f}`;
const copyLook = (l: Look): Look => ({ paints: [...l.paints], patterns: [...l.patterns], pose: l.pose });

function randomLook(): Look {
  const c = paintOf(Math.floor(Math.random() * HUES), 4);
  return { ...copyLook(NEUTRAL_LOOK), paints: [c, c, c, c] };
}

function Key({ k }: { k: string }) {
  return <kbd className="key">{k}</kbd>;
}

export default function App() {
  // ?live opens straight in Sepolia mode (the deploy page links here)
  const [mode] = useState<Mode>(() => (typeof location !== "undefined" && new URLSearchParams(location.search).has("live") ? "sepolia" : "practice"));
  const [screen, setScreen] = useState<Screen>("lobby");
  const [help, setHelp] = useState(false);
  const [drawer, setDrawer] = useState(false);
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
  const [showKeys, setShowKeys] = useState(true);
  // hide
  const [spot, setSpot] = useState<Spot | null>(null);
  const [look, setLook] = useState<Look>(randomLook);
  const [part, setPart] = useState(1);
  const [dropping, setDropping] = useState(false);
  /** What the eyedropper does with a colour: always the current part and look (the scene keeps one callback). */
  const onSample = useRef<(rgb: [number, number, number]) => void>(() => {});
  // seek
  const [mapOpen, setMapOpen] = useState(false);
  const [scanPick, setScanPick] = useState<number[]>([]);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [rescan, setRescan] = useState(false);
  const [shots, setShots] = useState<Throw[]>([]);
  const [result, setResult] = useState<{ kinds: Kind[]; r: SeekResult } | null>(null);
  const [me, setMe] = useState<{ x: number; y: number; z: number; yaw: number } | null>(null);
  // timer (pauses while the chain is working)
  const [deadline, setDeadline] = useState(0);
  const [now, setNow] = useState(Date.now());
  const busySince = useRef<number | null>(null);
  const [muted, setMutedState] = useState(isMuted());
  const [assets, setAssets] = useState(false);
  // the waiting room: the map loads behind it (?nowait skips the countdown once the map is ready, for tests)
  const [load, setLoad] = useState({ k: 0, step: "Opening the door" });
  const [entered, setEntered] = useState(false);
  const noWait = typeof location !== "undefined" && new URLSearchParams(location.search).has("nowait");

  // The seeker's private memory of earlier shots: kept in this browser only.
  const notesKey = `blendlings:notes:${mode}:${CONTRACT}:${view.account ?? "practice"}`;
  const [notes, setNotes] = useState<Note[]>([]);
  useEffect(() => {
    try {
      const saved = mode === "practice" ? [] : JSON.parse(localStorage.getItem(notesKey) ?? "[]");
      setNotes(Array.isArray(saved) ? saved.filter((n) => typeof n?.gx === "number" && typeof n?.gz === "number") : []);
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
    r.onSample = (rgb) => onSample.current(rgb);
    r.onPartPick = (k) => {
      setPart(k);
      r.highlightPart(k);
      sfx.click();
    };
    r.prepare(new URL(import.meta.env.BASE_URL, window.location.href).href, (k, step) => setLoad({ k, step })).then(() => setAssets(true));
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
  // the map follows you while it is open
  useEffect(() => {
    if (!mapOpen) return;
    const t = setInterval(() => setMe(room.current?.playerPos() ?? null), 300);
    setMe(room.current?.playerPos() ?? null);
    return () => clearInterval(t);
  }, [mapOpen]);
  // key hints fade once you have had a look
  useEffect(() => {
    if (screen !== "hide" && screen !== "seek") return;
    setShowKeys(true);
    const t = setTimeout(() => setShowKeys(false), 7000);
    return () => clearTimeout(t);
  }, [screen]);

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
      if (view.mine) r.addActor(view.mine, hideWorld(view.mine), PATCHES[view.mine.region], { glow: true });
      for (const x of xray) r.addActor(x, hideWorld(x), PATCHES[x.region], { yaw: x.gx + x.gz });
    }
    if (screen === "hide") r.clearActors();
  }, [screen, view.mine, cipher, xray.length, notes, assets, scanPick, scanResult]);

  useEffect(() => {
    if (screen === "hide") room.current?.setPlayLook(look);
  }, [look, screen]);
  // while you paint, your catch box (only on your screen): the better the paint, the smaller it gets
  const radius = spot ? catchRadius(camoError(PATCHES[spot.region], look)) : 0;
  useEffect(() => {
    room.current?.setCatchBox(screen === "hide" && spot && status?.perched ? { ...spot, radius } : null);
  }, [screen, spot, radius, status?.perched]);

  // the dock covers the bottom of the screen (half of it on a phone): lift the picture so you stay in view above it
  useEffect(() => {
    const r = room.current;
    if (!r || screen !== "hide" || !status?.perched) return;
    const dock = document.querySelector<HTMLElement>(".dock");
    if (!dock) return;
    const fit = () => r.setInset(r.host.getBoundingClientRect().bottom - dock.getBoundingClientRect().top);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(dock);
    window.addEventListener("resize", fit);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", fit);
      r.setInset(0);
    };
  }, [screen, status?.perched]);

  /** Hide where you stand (E or the Hide button): any floor, rug, mat, lawn or path you stand on. */
  const hideHere = useCallback(() => {
    const r = room.current;
    if (!r || screen !== "hide" || busy) return;
    const h = r.hereSpot();
    if (!h) return flash(status?.climbing ? "Let go of the wall first" : "Stand on a floor to hide");
    r.settle(look.pose, PATCHES[h.region]);
    setSpot(h);
    sfx.click();
  }, [screen, look.pose, busy, status?.climbing]);

  const onPlayPick = useCallback(
    (p: Aim | null) => {
      const r = room.current!;
      if (screen !== "seek" || busy) return;
      if (!p) return flash("Nothing there to hit");
      if (shots.length >= SHOTS) return flash("Out of paint. Fire!");
      r.throwAt(p.point, p.normal, shots.length + 1);
      sfx.mark();
      sfx.splat(0.35);
      const next = [...shots, { ...shotPosAt(...p.point), at: p.point, normal: p.normal }];
      setShots(next);
      if (next.length >= SHOTS) {
        r.releaseMouse();
        flash("Five balls out. Fire!");
      }
    },
    [screen, shots, busy],
  );
  useEffect(() => {
    if (!room.current) return;
    room.current.onPlayPick = onPlayPick;
    room.current.onHideHere = hideHere;
  }, [onPlayPick, hideHere]);

  // ---- flows
  const startHide = () => {
    setSpot(null);
    const l = randomLook();
    setLook(l);
    setPart(1);
    setDeadline(Date.now() + HIDE_SECONDS * 1000 * TIME_SCALE);
    setScreen("hide");
    setDrawer(false);
    room.current?.clearMarkers();
    room.current?.startPlay("hide", l, "third");
  };
  const startSeek = () => {
    setShots([]);
    setScanPick([]);
    setScanResult(null);
    setRescan(false);
    setDeadline(Date.now() + SEEK_SECONDS * 1000 * TIME_SCALE);
    setScreen("seek");
    setDrawer(false);
    room.current?.clearMarkers();
    room.current?.clearActors();
    room.current?.startPlay("seek", SEEKER_LOOK, "third");
  };
  /** Back to the room view; with a point, the camera flies to it (e.g. to show where you just hid). */
  const backToLobby = (show?: V3) => {
    room.current?.endPlay();
    setStatus(null);
    setScreen("lobby");
    setResult(null);
    setMapOpen(false);
    if (show) room.current?.focus(show, 2.4);
    else room.current?.overview();
  };

  const lockIn = async () => {
    if (!spot) return;
    const { region, gx, gz } = spot;
    try {
      await actions.hide({ region, gx, gz, ...look });
      sfx.lock();
      backToLobby(hideWorld(spot));
    } catch {
      /* shown */
    }
  };

  const openMap = () => {
    room.current?.releaseMouse();
    setMapOpen(true);
  };
  const doScan = async () => {
    if (!scanPick.length) return;
    try {
      const counts = await actions.scan(scanPick);
      setScanResult((prev) => (prev ? { zones: [...prev.zones, ...scanPick], counts: [...prev.counts, ...counts] } : { zones: scanPick, counts }));
      setScanPick([]);
      setRescan(false);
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
    setMapOpen(false);
    room.current?.releaseMouse();
    try {
      const r = await actions.seek(fired.map(({ gx, gz }) => ({ gx, gz })));
      const rm = room.current!;
      const kinds = fired.map((s, k): Kind => (r.caught.some((c) => wasHit(c, s)) ? "hit" : r.rustles & (1 << k) ? "rustle" : "miss"));
      rm.setZones({});
      rm.settleShots(fired, kinds);
      fired.forEach((_, k) => kinds[k] === "rustle" && sfx.rustle(k * 0.35 + 0.2));
      const end = fired.length * 350 + 300;
      if (r.caught.length) sfx.catch(end / 1000);
      else setTimeout(() => sfx.miss(), end);
      // a rustle near someone you just caught was probably them: forget those squares
      const caughtTiles = new Set(r.caught.map((c) => tileOf(c.gx, c.gz)));
      const keep = (n: { gx: number; gz: number }) => !caughtTiles.has(tileOf(n.gx, n.gz));
      const fresh: Note[] = [];
      fired.forEach((s, k) => {
        const kind = kinds[k];
        if (kind !== "hit" && keep(s)) fresh.push({ gx: s.gx, gz: s.gz, y: s.at[1], kind, at: Date.now() });
      });
      saveNotes([...fresh, ...notes.filter(keep)].slice(0, NOTES_MAX));
      setTimeout(() => {
        r.caught.forEach((c) => rm.addActor(c, hideWorld(c), PATCHES[c.region], { pop: true, glow: true, wave: true }));
      }, end);
      setTimeout(() => {
        rm.endPlay();
        setStatus(null);
        setResult({ kinds, r });
        setScreen("results");
        if (r.caught[0]) rm.focus(hideWorld(r.caught[0]), 2.4);
      }, end + 900);
    } catch {
      /* shown */
    }
  };

  // keyboard: Enter fires, M opens the map while seeking, Esc is the browser's (frees the mouse)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key === "Enter" && screen === "seek" && shots.length) fire();
      if (e.key.toLowerCase() === "m" && screen === "seek" && !e.repeat) (mapOpen ? setMapOpen(false) : openMap());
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
    const at = hideWorld(alert.hider);
    r.addActor(alert.hider, at, PATCHES[alert.hider.region], { wave: true });
    r.splat(at, "hit", 200);
    r.focus(at, 2.4);
  }, [alert, screen]);

  (window as any).__xray = xray;
  const needsWallet = mode === "sepolia" && !view.ready;
  const playing = (screen === "hide" || screen === "seek") && !!status;
  const perched = !!status?.perched;
  onSample.current = (rgb) => {
    const paints = [...look.paints];
    paints[part] = nearestPaint(rgb);
    setLook({ ...look, paints });
    setDropping(false);
    sfx.paint();
  };
  // the eyedropper only lives while you paint; Esc puts it down
  const dropperOn = dropping && screen === "hide" && perched;
  useEffect(() => {
    room.current?.setDropper(dropperOn);
    if (!dropperOn) {
      if (dropping) setDropping(false);
      return;
    }
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setDropping(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [dropperOn]);
  const aim = status?.aim ?? null;
  // seekers aim with a crosshair; hiders just walk and settle where they stand
  const showCross = playing && screen === "seek" && !mapOpen;
  const here = status?.here ?? null;
  const toggleMute = () => {
    setMuted(!muted);
    setMutedState(!muted);
  };

  return (
    <div className={`app scr-${screen}`}>
      <div className="stage" ref={stage} />
      {!entered && !(noWait && load.k >= 1) && <WaitingRoom load={load} title={LEVEL.title} practice={mode === "practice"} onEnter={() => setEntered(true)} />}
      {screen === "lobby" && <div className="vignette" />}

      {/* ---------------- top bar */}
      <header className="topbar">
        {playing || screen === "results" ? (
          <div className={`phase ${screen === "seek" || screen === "results" ? "seek" : "hide"}`}>
            <b>
              <Icon name={screen === "hide" ? "brush" : "target"} size={17} />
              {screen === "hide" ? "Hide" : screen === "seek" ? "Seek" : "Result"}
            </b>
            <span>{screen === "hide" ? (perched ? "Paint every part" : "Find a spot") : screen === "seek" ? `${SHOTS - shots.length} of ${SHOTS} balls left` : ""}</span>
          </div>
        ) : screen !== "lobby" ? (
          <div className="brand">
            <img src={img("blendling.png")} alt="" />
            <span>Blendlings</span>
          </div>
        ) : null}
        {playing && (
          <div className={`timer ${left <= 15 ? "hurry" : ""} ${busy ? "paused" : ""}`} aria-label={`${left} seconds left`}>
            <Icon name="clock" size={17} />
            {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
          </div>
        )}
        <div className="top-right">
          {screen === "lobby" && (
            <div className="stats" aria-label="Your seeds">
              <span title="Seeds (game points)">
                <Icon name="seed" size={17} /> {view.seeds}
              </span>
              {view.canRefill && (
                <button className="mini" disabled={!!busy} onClick={() => actions.refill().catch(() => {})}>
                  Refill
                </button>
              )}
            </div>
          )}
          {playing && (
            <button className="round" onClick={() => room.current?.setView(status!.view === "first" ? "third" : "first")} title="Switch view (V)" aria-label="Switch first / third person">
              <Icon name={status!.view === "first" ? "eye" : "camera"} />
            </button>
          )}
          {screen === "seek" && playing && (
            <button className="round" onClick={() => (mapOpen ? setMapOpen(false) : openMap())} title="Map and scan (M)" aria-label="Map and scan">
              <Icon name="map" />
            </button>
          )}
          {!playing && (
            <>
              <button className="round" onClick={() => setHelp(true)} aria-label="How to play" title="How to play">
                <Icon name="help" />
              </button>
              <button className="round" onClick={toggleMute} aria-label={muted ? "Unmute" : "Mute"} title={muted ? "Unmute" : "Mute"}>
                <Icon name={muted ? "soundOff" : "soundOn"} />
              </button>
            </>
          )}
          {(playing || screen === "hide" || screen === "seek") && (
            <button className="round" onClick={() => backToLobby()} aria-label="Leave" title="Leave">
              <Icon name="close" />
            </button>
          )}
        </div>
      </header>

      {/* ---------------- lobby / title */}
      {screen === "lobby" && (
        <Title
          mode={mode}
          setMode={(m) => {
            // Each mode plays its own map (Sepolia: the house and garden the contract knows; Practice: the whole
            // neighbourhood), so switching reloads the page with or without ?live, keeping a shared contract link.
            if (m === mode) return;
            const q = new URLSearchParams(location.search);
            if (m === "sepolia") q.set("live", "");
            else q.delete("live");
            location.search = q.toString();
          }}
          view={view}
          busy={!!busy}
          needsWallet={needsWallet}
          onConnect={(w) => {
            rememberWallet(w.info.rdns);
            actions.connect(w.provider).catch(() => {});
          }}
          onJoin={() => actions.join().catch(() => {})}
          onHide={startHide}
          onSeek={startSeek}
          onSlip={() =>
            actions
              .slipAway()
              .then(() => sfx.escape())
              .catch(() => {})
          }
          onResolve={() => actions.resolvePending().catch(() => {})}
          onShowMine={() => view.mine && room.current?.focus(hideWorld(view.mine), 2.4)}
          onRoom={() => setDrawer(true)}
        />
      )}

      {/* ---------------- in-game HUD */}
      {hint && <div className="toast-hint">{hint}</div>}
      {showCross && (
        <>
          <div className={`crosshair ${screen} ${aim ? "live" : ""}`} />
        </>
      )}
      {dropperOn && <div className="toast-hint">{touch ? "Tap anything to take its colour" : "Click anything to take its colour · Esc to cancel"}</div>}
      {playing && !status?.locked && !touch && !perched && !mapOpen && !status?.hopping && !status?.climbing && (
        <div className="prompt">
          <Icon name="drag" size={16} /> {status?.drag ? "Drag to look around" : "Click to look around"}
        </div>
      )}
      {playing && screen === "hide" && !perched && !status?.hopping && (
        <button className={`here-chip ${here !== null ? "ok" : ""}`} disabled={here === null} onClick={hideHere}>
          {here !== null ? (
            <>
              {touch ? <Icon name="brush" size={18} /> : <Key k="E" />} Hide on the {where(here)}
            </>
          ) : status?.climbing ? (
            "Let go of the wall to hide"
          ) : (
            "Stand on a floor to hide"
          )}
        </button>
      )}
      {playing && !touch && status?.climbing && (
        <div className="keys">
          <Key k="Space" /> up <Key k="S" /> drop <Key k="A" />
          <Key k="D" /> sideways
        </div>
      )}
      {playing && !touch && showKeys && status?.locked && !perched && !status?.climbing && (
        <div className="keys">
          <Key k="W" />
          <Key k="A" />
          <Key k="S" />
          <Key k="D" /> move <Key k="Space" /> jump · climb <Key k="V" /> view
          {screen === "seek" ? (
            <>
              {" "}
              <Key k="M" /> map
            </>
          ) : (
            <>
              {" "}
              <Key k="E" /> hide
            </>
          )}
        </div>
      )}
      {playing && touch && !perched && <Stick onMove={(x, y) => room.current?.setStick(x, y)} />}
      {playing && touch && !perched && (
        <button className="hud-jump" onClick={() => room.current?.jump()} aria-label={perched ? "Step off" : "Jump"}>
          <Icon name={perched ? "down" : "up"} size={26} />
        </button>
      )}

      {screen === "hide" && perched && spot && (
        <PaintDock
          patch={PATCHES[spot.region]}
          radius={radius}
          look={look}
          part={part}
          setPart={(k) => {
            setPart(k);
            room.current?.highlightPart(k);
          }}
          setLook={setLook}
          setPose={(p) => {
            setLook({ ...look, pose: p });
            room.current?.setPlayPose(p);
            sfx.click();
          }}
          busy={!!busy}
          cost={HIDE_STAKE}
          seeds={view.seeds}
          onHide={lockIn}
          onStepOff={() => room.current?.leavePerch()}
          onPaint={() => sfx.paint()}
          dropping={dropping}
          onDropper={() => setDropping(!dropping)}
        />
      )}

      {screen === "seek" && playing && !mapOpen && (
        <div className="seekbar">
          <button className={`seek-scan ${scanResult ? "done" : ""}`} onClick={openMap} title="Map and scan (M)">
            <Icon name="radar" />
            {scanResult ? (
              <span className="scan-chips">
                {scanResult.zones.map((z, k) => (
                  <i key={z} className={scanResult.counts[k] ? "warm" : "cold"}>
                    {chipName(ZONE_NAMES[z])} {scanResult.counts[k]}
                  </i>
                ))}
              </span>
            ) : (
              <span>Scan</span>
            )}
          </button>
          <span className="sep" />
          <div className="balls" aria-label={`${SHOTS - shots.length} paint balls left`}>
            {[...Array(SHOTS).keys()].map((i) => (
              <span key={i} className={i < SHOTS - shots.length ? "full" : ""} />
            ))}
            {shots.length > 0 && (
              <button
                className="undo"
                onClick={() => {
                  room.current?.dropLastThrow();
                  setShots(shots.slice(0, -1));
                  sfx.unmark();
                }}
                aria-label="Take back the last ball"
                title="Take back the last ball"
              >
                <Icon name="undo" size={16} />
              </button>
            )}
          </div>
          <button className="btn fire" disabled={!!busy || !shots.length} onClick={fire} title={shots.length ? undefined : "Click the floor to place a ball first"}>
            <Icon name="fire" /> Fire
            <span className="cost">
              <Icon name="seed" size={15} /> {SEEK_COST}
            </span>
          </button>
        </div>
      )}

      {mapOpen && (
        <ScanSheet
          picked={scanPick}
          result={scanResult}
          notes={notes}
          me={me}
          busy={!!busy}
          seeds={view.seeds}
          rescan={rescan}
          onRescan={() => setRescan(true)}
          onZone={(z) => {
            if (scanResult && (!rescan || scanResult.zones.includes(z))) return;
            setScanPick(scanPick.includes(z) ? scanPick.filter((x) => x !== z) : [...scanPick, z].slice(-SCAN_ZONES));
            sfx.mark();
          }}
          onScan={doScan}
          onClose={() => setMapOpen(false)}
        />
      )}

      {screen === "results" && result && <ResultSplash res={result} onDone={() => backToLobby()} />}

      {screen === "lobby" && drawer && (
        <Drawer
          view={view}
          cipher={cipher}
          setCipher={setCipher}
          onClose={() => setDrawer(false)}
        />
      )}
      {cipher && screen === "lobby" && <div className="cipher-note">What the chain sees: an empty room. Positions, paint, poses, scans and shots are ciphertext.</div>}

      {/* ---------------- system layers */}
      {busy && <BusyPill label={busy.label} />}
      {error && (
        <div className="toast" onClick={() => setError(null)} role="alert">
          {error}
        </div>
      )}
      {alert && screen !== "lobby" && !bannerGone && (
        <div className="alert-banner" onClick={() => setBannerGone(true)}>
          <Icon name="target" /> {alert.by} found your Blendling on the {where(alert.hider.region)} · −{alert.bounty}
        </div>
      )}
      {alert && screen === "lobby" && (
        <div className="modal" onClick={() => setAlert(null)}>
          <div className="sheet splash bad" onClick={(e) => e.stopPropagation()}>
            <div className="splash-medal">
              <Icon name="target" size={30} />
            </div>
            <div className="splash-word">Splat!</div>
            <p className="splash-sub">
              {alert.by} found you on the {where(alert.hider.region)} and took <b>{alert.bounty}</b> seeds.
            </p>
            <button className="btn big" onClick={() => setAlert(null)}>
              OK
            </button>
          </div>
        </div>
      )}
      {help && <Help onClose={() => setHelp(false)} />}
    </div>
  );
}

// ------------------------------------------------------------------ title screen

function Title(props: {
  mode: Mode;
  setMode: (m: Mode) => void;
  view: View;
  busy: boolean;
  needsWallet: boolean;
  onConnect: (w: Wallet) => void;
  onJoin: () => void;
  onHide: () => void;
  onSeek: () => void;
  onSlip: () => void;
  onResolve: () => void;
  onShowMine: () => void;
  onRoom: () => void;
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
  const hiding = view.slots.filter(Boolean).length;
  return (
    <>
      <section className="title">
        <span className="eyebrow">
          <Icon name="lock" size={13} /> Hide-and-seek, encrypted onchain
        </span>
        <h1 className="logo">
          {"Blendlings".split("").map((ch, i) => (
            <span key={i} style={{ animationDelay: `${i * 60}ms` }}>
              {ch}
            </span>
          ))}
        </h1>
        <p className="tagline">Paint yourself. Vanish. Even the chain can't see you.</p>

        {props.needsWallet ? (
          <div className="sheet">
            <h3>
              <Icon name="wallet" /> Play on Sepolia
            </h3>
            {!hasContract() ? (
              <p className="muted">
                No contract yet. <a href={`${import.meta.env.BASE_URL}deploy.html`}>Deploy one with your wallet</a> or play Practice.
              </p>
            ) : (
              <WalletPicker busy={busy} onPick={props.onConnect} />
            )}
          </div>
        ) : props.mode === "sepolia" && !view.joined ? (
          <div className="sheet">
            <h3>Welcome</h3>
            <p className="muted">Starter seeds are game points with no value.</p>
            <button className="btn big" disabled={busy} onClick={props.onJoin}>
              <Icon name="seed" /> Claim 300 seeds
            </button>
          </div>
        ) : (
          <div className="choices">
            {m ? (
              <div className="sheet mine">
                <div className="mine-top">
                  <BodyDiagram look={m} size={44} />
                  <div>
                    <b>Hiding on the {where(m.region)}</b>
                    <span className={`badge ${g!.tone}`}>{g!.label} camouflage</span>
                    <span className="bounty">
                      <Icon name="seed" size={15} /> {m.bounty} bounty · {POSES[m.pose] ?? ""}
                    </span>
                  </div>
                </div>
                <div className="two">
                  <button className="btn ghost" onClick={props.onShowMine}>
                    <Icon name="eye" size={18} /> Show me
                  </button>
                  <button className="btn" disabled={busy || view.pendingSeeks > 0 || wait > 0} onClick={props.onSlip}>
                    <Icon name="exit" size={18} /> {wait > 0 ? `Slip away in ${Math.floor(wait / 60)}:${String(wait % 60).padStart(2, "0")}` : `Slip away +${m.bounty}`}
                  </button>
                </div>
                {view.pendingSeeks > 0 && (
                  <button className="link-btn" disabled={busy} onClick={props.onResolve}>
                    A shot is being settled · settle now
                  </button>
                )}
              </div>
            ) : (
              <button className="choice hide" disabled={busy || view.roomFull || view.seeds < HIDE_STAKE} onClick={props.onHide}>
                <Icon name="brush" size={26} />
                <span className="c-title">Hide</span>
                <span className="c-sub">{view.roomFull ? "The room is full" : "Paint yourself to vanish"}</span>
                <span className="cost">
                  <Icon name="seed" size={15} /> {HIDE_STAKE}
                </span>
                <span className="go-arrow">
                  <Icon name="arrow" size={20} />
                </span>
              </button>
            )}
            <button className="choice seek" disabled={busy || view.othersHiding === 0 || view.seeds < SEEK_COST} onClick={props.onSeek}>
              <Icon name="target" size={26} />
              <span className="c-title">Seek</span>
              <span className="c-sub">{view.othersHiding === 0 ? "Nobody is hiding" : `Find ${view.othersHiding} hidden Blendling${view.othersHiding > 1 ? "s" : ""}`}</span>
              <span className="cost">
                <Icon name="seed" size={15} /> {SEEK_COST}
              </span>
              <span className="go-arrow">
                <Icon name="arrow" size={20} />
              </span>
            </button>
            {props.mode === "sepolia" && view.othersHiding === 0 && (
              // You can't find yourself, so a lone player needs a second wallet (or the bots) to play a round.
              <p className="solo-hint">
                You can't seek yourself. Hide here, then seek from a second wallet in another browser, or{" "}
                <button className="link-btn" onClick={() => props.setMode("practice")}>
                  play Practice
                </button>
              </p>
            )}
          </div>
        )}
      </section>

      <button className="room-widget" onClick={props.onRoom} aria-label="Room activity">
        <span className="slots">
          {view.slots.map((s, i) => (
            <i key={i} className={s ? (s.mine ? "me" : "on") : ""} />
          ))}
        </span>
        <span>
          <b>{hiding}</b> hiding now
        </span>
        <Icon name="users" size={18} />
      </button>

      <footer className="foot">
        <div className="seg" role="tablist" aria-label="Mode">
          <button className={props.mode === "practice" ? "on" : ""} onClick={() => props.setMode("practice")}>
            Practice
          </button>
          <button className={props.mode === "sepolia" ? "on" : ""} onClick={() => props.setMode("sepolia")}>
            <Icon name="chain" size={14} /> Sepolia
          </button>
        </div>
        <p>
          Built on the Zama Protocol (FHEVM) · Not audited, endorsed or operated by Zama. Use at your own risk.
          {CONTRACT && (
            <>
              {" "}
              <a href={`https://sepolia.etherscan.io/address/${CONTRACT}`} target="_blank" rel="noreferrer">
                Contract
              </a>
            </>
          )}
        </p>
      </footer>
    </>
  );
}

/** One button per wallet the browser has, so players with several extensions pick theirs. The list fills in live:
 *  on this heavy page a wallet's script can load a few seconds after the game. */
function WalletPicker({ busy, onPick }: { busy: boolean; onPick: (w: Wallet) => void }) {
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const stop = watchWallets(setWallets);
    const t = setTimeout(() => setWaited(true), 1500);
    return () => {
      stop();
      clearTimeout(t);
    };
  }, []);
  if (!wallets.length)
    return <p className="muted">{waited ? "No browser wallet found. Install OKX Wallet, MetaMask or Rabby, or play Practice." : "Looking for your wallets…"}</p>;
  return (
    <div className="wallets">
      <p className="muted small">{wallets.length > 1 ? "Pick the wallet you use:" : "Wallet found:"}</p>
      {wallets.map((w) => (
        <button key={w.info.rdns || w.info.uuid} className="btn big ghost wallet" disabled={busy} onClick={() => onPick(w)}>
          {w.info.icon ? <img src={w.info.icon} alt="" /> : <Icon name="wallet" />} {w.info.name}
        </button>
      ))}
      <p className="muted small">
        Not your wallet? Unlock it, then{" "}
        <button className="linkish" onClick={askWallets}>
          look again
        </button>
        .
      </p>
    </div>
  );
}

function Drawer({ view, cipher, setCipher, onClose }: { view: View; cipher: boolean; setCipher: (b: boolean) => void; onClose: () => void }) {
  return (
    <aside className="drawer" aria-label="Room activity">
      <div className="drawer-head">
        <h3>The room</h3>
        <button className="round small" onClick={onClose} aria-label="Close">
          <Icon name="close" size={18} />
        </button>
      </div>
      <ul className="slots-list">
        {view.slots.map((s, i) => (
          <li key={i} className={s ? (s.mine ? "me" : "") : "empty"}>
            <span>{s ? (s.mine ? "You" : s.label) : "Empty spot"}</span>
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
          <h4>Leaders</h4>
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
      <h4>Latest</h4>
      <ul className="news">
        {view.feed.slice(0, 8).map((f) => (
          <li key={f.id} className={f.kind}>
            {f.text}
          </li>
        ))}
      </ul>
      <label className="switch">
        <input type="checkbox" checked={cipher} onChange={(e) => setCipher(e.target.checked)} />
        <span /> Show what the chain sees
      </label>
    </aside>
  );
}

// ------------------------------------------------------------------ seek: map and scan

/** One short word per area for the scan chips: "Street west" and "Street east" must not both read "Street". */
const CHIP_NAMES: Record<string, string> = { "Street west": "St. W", "Street east": "St. E", "Corner shop": "Shop", "Wine cellar": "Cellar", "Kids' room": "Kids", "Neighbours' house": "Next door" };
const chipName = (name: string) => CHIP_NAMES[name] ?? name.split(" ")[0];

function ScanSheet(p: {
  picked: number[];
  result: ScanResult | null;
  notes: Note[];
  me: { x: number; z: number; yaw: number } | null;
  busy: boolean;
  seeds: number;
  rescan: boolean;
  onRescan: () => void;
  onZone: (z: number) => void;
  onScan: () => void;
  onClose: () => void;
}) {
  const picking = !p.result || p.rescan;
  const short = p.seeds < SCAN_COST + SEEK_COST;
  return (
    <div className="modal soft" onClick={p.onClose}>
      <div className="sheet map-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <h3>
            <Icon name="radar" /> {picking ? (p.result ? "Scan two more areas" : "Scan two areas") : "Scan result"}
          </h3>
          <button className="round small" onClick={p.onClose} aria-label="Close map">
            <Icon name="close" size={18} />
          </button>
        </div>
        {p.result && !p.rescan ? (
          <div className="scan-sum" aria-label="What the scan found">
            {p.result.zones.map((z, k) => (
              <span key={z} className={p.result!.counts[k] ? "warm" : "cold"}>
                <i>{p.result!.counts[k]}</i> {ZONE_NAMES[z]} · {p.result!.counts[k] ? "hiding" : "empty"}
              </span>
            ))}
          </div>
        ) : (
          <p className="map-hint">Pick two areas. The chain counts who hides there without seeing where, and only you get the answer.</p>
        )}
        <RoomMap picked={p.picked} result={p.result} notes={p.notes} me={p.me} onZone={picking ? p.onZone : undefined} />
        {picking ? (
          <button className="btn big scan-go" disabled={p.busy || !p.picked.length || short} onClick={p.onScan}>
            <Icon name="radar" /> {p.picked.length ? `Scan ${p.picked.map((z) => ZONE_NAMES[z]).join(" + ")}` : p.result ? "Tap two more areas" : "Tap two areas"}
            <span className="cost">
              <Icon name="seed" size={15} /> {SCAN_COST}
            </span>
          </button>
        ) : (
          <button className="btn big ghost scan-go" disabled={p.busy || short} onClick={p.onRescan} title={short ? "Not enough seeds left to scan and still fire" : undefined}>
            <Icon name="radar" /> Scan two more areas
            <span className="cost">
              <Icon name="seed" size={15} /> {SCAN_COST}
            </span>
          </button>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ results

function ResultSplash({ res, onDone }: { res: { kinds: Kind[]; r: SeekResult }; onDone: () => void }) {
  const { r, kinds } = res;
  const total = r.caught.reduce((a, c) => a + c.bounty, 0);
  const rustled = kinds.filter((k) => k === "rustle").length;
  const hit = r.caught.length > 0;
  // this shot only: the bounties you took minus the fee (scans were paid when you made them)
  const net = total - SEEK_COST;
  return (
    <div className={`sheet splash ${hit ? "good" : "bad"}`} role="status">
      <div className="splash-medal">
        <Icon name={hit ? "target" : "close"} size={30} />
      </div>
      <div className="splash-word">{hit ? "Caught!" : "Missed"}</div>
      <p className="splash-sub">{hit ? `You splattered ${r.caught.length === 1 ? "a hidden Blendling" : `${r.caught.length} hidden Blendlings`}.` : "No ball landed close enough. Your fee went to the hiders, and nobody saw where you aimed."}</p>
      <div className="splash-stats">
        <div>
          <b>{kinds.length}</b>
          <span>Balls</span>
        </div>
        <div>
          <b>{r.caught.length}</b>
          <span>Found</span>
        </div>
        <div>
          <b className={net >= 0 ? "plus" : "minus"}>
            {net >= 0 ? "+" : "−"}
            {Math.abs(net)}
          </b>
          <span>Seeds</span>
        </div>
      </div>
      {hit && (
        <ul className="caught">
          {r.caught.map((c: CaughtInfo, i) => (
            <li key={i}>
              <BodyDiagram look={c} size={30} />
              <span>
                <b>{c.name}</b> on the {where(c.region)}
              </span>
              <span className="cost">
                <Icon name="seed" size={13} /> +{c.bounty}
              </span>
            </li>
          ))}
        </ul>
      )}
      {rustled > 0 && (
        <p className="rustle">
          <b>{rustled}</b> ball{rustled > 1 ? "s" : ""} landed in an 8 m square where someone hides. Marked <b>?</b> on your map.
        </p>
      )}
      <button className="btn big" onClick={onDone}>
        Back to the room
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ help

function Help({ onClose }: { onClose: () => void }) {
  const demo: Look = { paints: [paintOf(18, 1), paintOf(18, 1), paintOf(18, 1), paintOf(4, 3)], patterns: [1, 1, 1, 1], pose: 0 };
  return (
    <div className="modal" onClick={onClose}>
      <div className="sheet help" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <h3>How to play</h3>
          <button className="round small" onClick={onClose} aria-label="Close">
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="help-cards">
          <div>
            <img src={img("pose-stand.png")} alt="" />
            <b>Walk in</b>
            <p>
              <Key k="W" />
              <Key k="A" />
              <Key k="S" />
              <Key k="D" /> and the mouse. <Key k="V" /> first / third person.
            </p>
          </div>
          <div>
            <BodyDiagram look={demo} size={50} />
            <b>Hide anywhere</b>
            <p>
              Stop on any floor, rug, mat or lawn and press <Key k="E" />. Paint each part by eye, or pick a colour off the room: legs like the floor, the rest like what's behind you.
            </p>
          </div>
          <div>
            <img src={img("pose-crouch.png")} alt="" />
            <b>Seek</b>
            <p>Scan two areas, throw up to five paint balls anywhere, fire. A ball finds anyone in the white square round it; sloppy painters as far as the red one.</p>
          </div>
        </div>
        <p className="muted small">
          <Icon name="lock" size={14} /> Positions, paint, poses, scans and shots are encrypted in your browser. The contract compares ciphertexts with
          Zama FHEVM, so nobody, not even the game, knows where anyone is. Only a catch is revealed, with a proof.
        </p>
        <p className="muted small">Not audited, endorsed or operated by Zama. Use at your own risk.</p>
        <button className="btn big" onClick={onClose}>
          Got it
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ waiting for the chain

/** What the chain is doing right now, with a running clock so a long wait never looks frozen. */
function BusyPill({ label }: { label: string }) {
  const [t0] = useState(() => Date.now());
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.floor((Date.now() - t0) / 1000);
  return (
    <div className="busy" role="status">
      <div className="spinner" />
      <span>{label}</span>
      {s >= 3 && <span className="busy-clock">{s}s</span>}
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
        try {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
        } catch {}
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

