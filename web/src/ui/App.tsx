import { useCallback, useEffect, useRef, useState } from "react";
import { HIDE_SECONDS, HIDE_STAKE, MAX_LOOKS, SCAN_COST, SEEK_COST, SEEK_SECONDS, SHOTS, type CaughtInfo, type Hider, type SeekResult, type Shot, type Target } from "../game/engine.ts";
import { HUES, LEVEL, PATCHES, POSES, SCAN_ZONES, ZONE_NAMES, ZONE_OF, camoError, catchRadius, hideWorld, isCaught, nearestPaint, paintOf, shotPosAt, tileOf, wasHit, type HidePos, type Look, type V3 } from "../game/room.ts";
import { CONTRACT, hasContract } from "../chain/browser.ts";
import { peekRoom, type Peek } from "../chain/peek.ts";
import { askWallets, rememberWallet, watchWallets, type Wallet } from "../chain/wallets.ts";
import { Room, type Aim, type PlayStatus } from "../three/scene.ts";
import { NEUTRAL_LOOK, SEEKER_LOOK } from "../three/avatar.ts";
import { grade, useGame, type Mode, type View } from "./useGame.ts";
import { isMuted, setMuted, sfx } from "./sfx.ts";
import { Icon } from "./icons.tsx";
import { BodyDiagram, PaintDock, type Draw, type Tool } from "./PaintDock.tsx";
import { BRUSH_SIZES } from "../three/skin.ts";
import { RoomMap } from "./RoomMap.tsx";
import { WaitingRoom } from "./WaitingRoom.tsx";
import { L, LANG, msg, setLang, tr } from "../i18n.ts";

/** A ball the seeker remembers: where it landed (grid step and height) and what it found. */
type Note = { gx: number; gz: number; y: number; kind: "miss" | "rustle"; at: number };
type Screen = "lobby" | "hide" | "seek" | "results";
type ScanResult = { zones: number[]; counts: number[] };
/** Where you settled to hide: the floor region and grid step under your feet. */
type Spot = HidePos & { y: number };
/** A paint ball: where it lands on the grid, and the point and face it hit (for the splat). */
type Throw = Shot & { at: V3; normal: V3 };
type Kind = "hit" | "rustle" | "miss";
/** How a hider is drawn: facing, size and brush paint ride along in their extras. */
const actorOf = (h: Hider) => ({ yaw: h.extra?.yaw ?? 0, mini: h.extra?.mini ?? false, brush: h.extra?.brush ?? null });

const NOTES_MAX = 24;
/** ?relaxed gives five times the time (for slow machines, tests and demos). */
const TIME_SCALE = typeof location !== "undefined" && new URLSearchParams(location.search).has("relaxed") ? 5 : 1;
const touch = typeof window !== "undefined" && matchMedia("(pointer: coarse)").matches;
const TINT_PICK = 0xffd166;
const TINT_WARM = 0xff7a3d;
const TINT_COLD = 0x5a7fbf;

const where = (region: number) => L(PATCHES[region]?.name.toLowerCase() ?? "floor", tr(PATCHES[region]?.name ?? "Floor"));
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
  const { view, actions, busy, error, setError, alert, setAlert, xray } = useGame(mode, screen === "seek");
  const setMode = (m: Mode) => {
    if (m === mode) return;
    const q = new URLSearchParams(location.search);
    if (m === "sepolia") q.set("live", "");
    else q.delete("live");
    location.search = q.toString();
  };
  const room = useRef<Room | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  // Sepolia, before a wallet is connected: who hides in the room right now, read from a public node
  const [peek, setPeek] = useState<Peek | null>(null);
  useEffect(() => {
    if (mode !== "sepolia" || !hasContract() || view.ready) return;
    let on = true;
    const read = () =>
      peekRoom(CONTRACT)
        .then((p) => on && setPeek(p))
        .catch(() => {});
    read();
    const t = setInterval(() => !document.hidden && read(), 20000);
    return () => {
      on = false;
      clearInterval(t);
    };
  }, [mode, view.ready]);
  /** The link a friend opens to play in this same room (the same contract). */
  const invite = async () => {
    const url = roomLink();
    try {
      if (touch && navigator.share) return void (await navigator.share({ title: "Blendlings", url }));
      await navigator.clipboard.writeText(url);
      flash(L("Invite link copied. Send it to a friend", "초대 링크를 복사했어요. 친구에게 보내세요"));
    } catch {
      window.prompt(L("Copy this link and send it to a friend", "이 링크를 복사해서 친구에게 보내세요"), url);
    }
  };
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
  const [tool, setTool] = useState<Tool>("coat");
  const [brushPaint, setBrushPaint] = useState(() => paintOf(0, 2));
  const [brushSize, setBrushSize] = useState(1);
  const [draw, setDraw] = useState<Draw>("brush");
  const [brushInfo, setBrushInfo] = useState({ painted: 0, undo: 0 });
  const [mini, setMini] = useState(false);
  /** First round only: three steps on screen (stand, paint, hide / look, spot, shoot) until that round is done once. */
  const [guide, setGuide] = useState(() => {
    try {
      return { hide: !localStorage.getItem("blendlings:guide:hide"), seek: !localStorage.getItem("blendlings:guide:seek") };
    } catch {
      return { hide: true, seek: true };
    }
  });
  const endGuide = (k: "hide" | "seek") => {
    setGuide((g) => ({ ...g, [k]: false }));
    try {
      localStorage.setItem(`blendlings:guide:${k}`, "1");
    } catch {
      /* ignore */
    }
  };
  /** You changed your paint since you settled (the guide moves on to "hide"). */
  const [touched, setTouched] = useState(false);
  /** What the eyedropper does with a colour: always the current part and look (the scene keeps one callback). */
  const onSample = useRef<(rgb: [number, number, number]) => void>(() => {});
  // seek
  const [mapOpen, setMapOpen] = useState(false);
  const [scanPick, setScanPick] = useState<number[]>([]);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [rescan, setRescan] = useState(false);
  const [shots, setShots] = useState<Throw[]>([]);
  /** Who you can see this round, and whom you have hit so far (their slots). */
  const [targets, setTargets] = useState<Target[]>([]);
  const [found, setFound] = useState<number[]>([]);
  /** The areas you looked into this round, and how many hiders each look showed there. */
  const [opened, setOpened] = useState<Record<number, number>>({});
  /** The map sheet: counting two areas (scan) or picking up to three to look into in one go. */
  const [mapMode, setMapMode] = useState<"scan" | "look">("look");
  const [lookPick, setLookPick] = useState<number[]>([]);
  /** gone: hiders your screen showed as hit whom the contract did not give you (they left or were caught first). */
  const [result, setResult] = useState<{ kinds: Kind[]; r: SeekResult; gone: string[]; looks: number } | null>(null);
  const [me, setMe] = useState<{ x: number; y: number; z: number; yaw: number } | null>(null);
  // timer (pauses while the chain is working)
  const [deadline, setDeadline] = useState(0);
  const [now, setNow] = useState(Date.now());
  const busySince = useRef<number | null>(null);
  const [muted, setMutedState] = useState(isMuted());
  const [assets, setAssets] = useState(false);
  // the waiting room: the map loads behind it and lets you in as soon as it is ready (?nowait: with no pause at all, for tests)
  const [load, setLoad] = useState({ k: 0, step: L("Opening the door", "문 여는 중") });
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
    r.onBrush = (painted, undo) => setBrushInfo({ painted, undo });
    r.onPartPick = (k) => {
      setPart(k);
      r.highlightPart(k);
      sfx.click();
    };
    r.prepare(new URL(import.meta.env.BASE_URL, window.location.href).href, (k, step) => setLoad({ k, step })).then(() => setAssets(true));
    return () => r.dispose();
  }, []);
  // Test hook, practice and development only: on Sepolia it would hand a seeker every hider's spot from the console.
  useEffect(() => {
    if (mode === "practice" || import.meta.env.DEV) (window as any).__room = room.current;
    else delete (window as any).__room;
  }, [mode]);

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
      if (view.mine) r.addActor(view.mine, hideWorld(view.mine), PATCHES[view.mine.region], { glow: true, ...actorOf(view.mine) });
      for (const x of xray) r.addActor(x, hideWorld(x), PATCHES[x.region], actorOf(x));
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

  // the brush is in your hand only while you paint with it; stepping off makes you full size again
  const brushOn = screen === "hide" && !!status?.perched && tool === "brush";
  useEffect(() => {
    room.current?.setBrush(brushOn ? { paint: draw === "erase" ? null : brushPaint, size: BRUSH_SIZES[brushSize], tool: draw === "erase" ? "brush" : draw } : null);
  }, [brushOn, draw, brushPaint, brushSize]);
  useEffect(() => {
    if (!status?.perched && mini) setMini(false);
  }, [status?.perched]);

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
    if (!h) return flash(status?.climbing ? L("Let go of the wall first", "먼저 벽에서 손을 떼세요") : L("Stand on a floor to hide", "바닥 위에 서야 숨을 수 있어요"));
    r.settle(look.pose, PATCHES[h.region]);
    setSpot(h);
    sfx.click();
  }, [screen, look.pose, busy, status?.climbing]);

  /** Look into the area the crosshair points into (E or the Look button): pays the fee to everyone hiding, and
   *  whoever hides in that area shows up, painted as they painted themselves. The rest of the house stays dark. */
  const lookInto = useCallback(
    async (zones: number[], quiet = false) => {
      const r = room.current;
      if (!r || screen !== "seek" || busy || settling.current || !zones.length) return false;
      if (view.seeds < SEEK_COST * zones.length) {
        flash(L("Not enough seeds to look", "들여다볼 씨앗이 모자라요"));
        return false;
      }
      if (mode === "sepolia") r.releaseMouse();
      let seen: Target[];
      try {
        seen = await actions.look(zones);
      } catch {
        return false; /* shown */
      }
      const had = new Set(targets.map((t) => `${t.id}:${t.owner}`));
      for (const t of seen) if (!had.has(`${t.id}:${t.owner}`)) r.addActor(t, hideWorld(t), PATCHES[t.region], { ...actorOf(t), id: t.id });
      setTargets(seen);
      const counts = zones.map((z) => seen.filter((t) => ZONE_OF[t.region] === z && !found.includes(t.id)).length);
      setOpened((o) => ({ ...o, ...Object.fromEntries(zones.map((z, k) => [z, counts[k]])) }));
      const n = counts.reduce((a, c) => a + c, 0);
      if (n) sfx.rustle(0);
      else sfx.miss();
      const where = zones.length === 1 ? L(`the ${ZONE_NAMES[zones[0]].toLowerCase()}`, tr(ZONE_NAMES[zones[0]])) : L(zones.length === 2 ? "those two rooms" : "those rooms", `그 ${zones.length}곳`);
      // the room you point at answers in its own chip; rooms opened from the map are somewhere else, so say it
      if (!quiet) flash(n ? L(`${n} hiding in ${where}. Find ${n > 1 ? "them" : "it"}!`, `${where}에 ${n}명 숨어 있어요. 찾아보세요!`) : L(`Nobody is hiding in ${where}`, `${where}에는 아무도 없어요`));
      return true;
    },
    [screen, busy, targets, found, view.seeds, mode],
  );
  const lookHere = useCallback(() => {
    const r = room.current;
    if (!r || screen !== "seek" || busy || settling.current) return;
    const region = r.lookSpot();
    if (region === null) return flash(L("Point at a room to look into it", "방을 겨냥하면 들여다볼 수 있어요"));
    const zone = ZONE_OF[region];
    const name = L(ZONE_NAMES[zone].toLowerCase(), tr(ZONE_NAMES[zone]));
    if (opened[zone] !== undefined) return flash(opened[zone] ? L(`You are already looking at the ${name}`, `${name}: 이미 들여다보고 있어요`) : L(`Nobody was hiding in the ${name}`, `${name}에는 아무도 없었어요`));
    void lookInto([zone], true);
  }, [screen, busy, opened, lookInto]);

  /** The round is over once the last ball is out: settle it (set below). */
  const finishRef = useRef<() => void>(() => {});
  const onPlayPick = useCallback(
    (p: Aim | null) => {
      const r = room.current!;
      if (screen !== "seek" || busy) return;
      if (!p) return flash(L("Nothing there to hit", "거긴 맞힐 게 없어요"));
      if (shots.length >= SHOTS) return flash(L("Out of paint", "페인트 볼을 다 썼어요"));
      // the contract takes balls only from someone who paid for a look
      if (!view.ticket && !Object.keys(opened).length) return flash(touch ? L("Look into a room first: tap Look", "먼저 방을 들여다보세요 (들여다보기 버튼)") : L("Look into a room first: press E", "먼저 방을 들여다보세요 (E 키)"));
      // a ball on someone's body lands on their grid step; anywhere else, where it hit
      const on = p.actor === undefined ? undefined : targets.find((t) => t.id === p.actor);
      const shot = on ? { gx: on.gx, gz: on.gz } : shotPosAt(...p.point);
      // the same rule the contract applies to the encrypted shot: inside a hider's box, they are found
      const hits = targets.filter((t) => !found.includes(t.id) && isCaught(t, shot));
      const flight = r.throwAt(p.point, p.normal, hits.length ? "hit" : "miss");
      sfx.fire();
      window.setTimeout(() => {
        if (hits.length) {
          hits.forEach((t) => r.revealActor(t.id, t.name));
          sfx.catch();
          flash(L(`Found ${hits.map((t) => t.name).join(" and ")}!`, `${hits.map((t) => t.name).join(", ")} 찾았다!`));
        } else sfx.splat();
      }, flight);
      // a ball that landed on a body is remembered at that hider's feet (for the result marks and the map)
      const next: Throw[] = [...shots, on ? { ...shot, at: hideWorld(on), normal: [0, 1, 0] } : { ...shot, at: p.point, normal: p.normal }];
      const nowFound = [...found, ...hits.map((t) => t.id)];
      setShots(next);
      setFound(nowFound);
      if (next.length >= SHOTS) {
        r.releaseMouse();
        window.setTimeout(() => finishRef.current(), flight + 1100);
      }
    },
    [screen, shots, busy, targets, found, view.ticket, opened, touch],
  );
  useEffect(() => {
    if (!room.current) return;
    room.current.onPlayPick = onPlayPick;
    room.current.onHideHere = hideHere;
    room.current.onLookHere = lookHere;
  }, [onPlayPick, hideHere, lookHere]);

  // ---- flows
  const startHide = () => {
    setSpot(null);
    const l = randomLook();
    setLook(l);
    setPart(1);
    setTool("coat");
    setDraw("brush");
    setMini(false);
    setBrushInfo({ painted: 0, undo: 0 });
    setTouched(false);
    setDeadline(Date.now() + HIDE_SECONDS * 1000 * TIME_SCALE);
    setScreen("hide");
    setDrawer(false);
    room.current?.clearMarkers();
    room.current?.startPlay("hide", l, "third");
  };
  const startSeek = async () => {
    // walking in is free; whoever earlier looks showed you (and who still hides) is still there to see
    const seen = await actions.known().catch(() => [] as Target[]);
    setTargets(seen);
    setFound([]);
    setShots([]);
    setOpened({});
    setLookPick([]);
    setMapMode("look");
    setScanPick([]);
    setScanResult(null);
    setRescan(false);
    setDeadline(Date.now() + SEEK_SECONDS * 1000 * TIME_SCALE);
    setScreen("seek");
    setDrawer(false);
    const r = room.current;
    if (!r) return;
    r.clearMarkers();
    r.clearActors();
    for (const t of seen) r.addActor(t, hideWorld(t), PATCHES[t.region], { ...actorOf(t), id: t.id });
    // your own hidden Blendling stands where you left it: go and see it the way a seeker would (it is no target)
    if (view.mine) r.addActor(view.mine, hideWorld(view.mine), PATCHES[view.mine.region], { ...actorOf(view.mine), tag: L("You", "나") });
    r.startPlay("seek", SEEKER_LOOK, "first");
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
      const extra = (await room.current?.playExtra()) ?? undefined;
      await actions.hide({ region, gx, gz, ...look, extra });
      sfx.lock();
      endGuide("hide");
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

  /** Settle the round: the balls you threw go to the referee (the contract, or the practice room) in one batch. */
  const settling = useRef(false);
  const finish = async () => {
    if (screen !== "seek" || busy || settling.current) return;
    if (!shots.length) return backToLobby();
    settling.current = true;
    const fired = shots;
    setMapOpen(false);
    room.current?.releaseMouse();
    try {
      const r = await actions.seek(fired.map(({ gx, gz }) => ({ gx, gz })));
      endGuide("seek");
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
      // anyone the referee caught whom you could not see (they hid after you looked) shows up now
      const seenOwners = new Set(targets.filter((t) => found.includes(t.id)).map((t) => t.owner));
      setTimeout(() => {
        r.caught.filter((c) => !seenOwners.has(c.owner)).forEach((c) => rm.addActor(c, hideWorld(c), PATCHES[c.region], { pop: true, glow: true, wave: true, found: true, ...actorOf(c) }));
      }, end);
      setTimeout(() => {
        rm.endPlay();
        setStatus(null);
        const gone = targets.filter((t) => found.includes(t.id) && !r.caught.some((c) => c.owner === t.owner)).map((t) => t.name);
        setResult({ kinds, r, gone, looks: Object.keys(opened).length });
        setScreen("results");
        if (r.caught[0]) rm.focus(hideWorld(r.caught[0]), 2.4);
      }, end + 900);
    } catch {
      /* shown */
    } finally {
      settling.current = false;
    }
  };
  finishRef.current = finish;

  // keyboard: Enter ends the round, M opens the map while seeking, Esc is the browser's (frees the mouse)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key === "Enter" && screen === "seek" && shots.length) finish();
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
        flash(L("Time's up!", "시간 끝!"));
        backToLobby();
      }
    }
    if (screen === "seek") finish();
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
  // caught while the tab was in the background: the tab's title says so until you come back
  useEffect(() => {
    if (!alert || !document.hidden) return;
    const title = document.title;
    document.title = "Found! Your Blendling was caught · Blendlings";
    const back = () => {
      if (!document.hidden) document.title = title;
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      document.title = title;
    };
  }, [alert]);
  useEffect(() => {
    if (!alert || screen !== "lobby" || !room.current) return;
    const r = room.current;
    r.clearActors();
    const at = hideWorld(alert.hider);
    r.addActor(alert.hider, at, PATCHES[alert.hider.region], { wave: true, found: true, ...actorOf(alert.hider) });
    r.splat(at, "hit", 200);
    r.focus(at, 2.4);
  }, [alert, screen]);

  (window as any).__xray = xray;
  const needsWallet = mode === "sepolia" && !view.ready;
  const playing = (screen === "hide" || screen === "seek") && !!status;
  const perched = !!status?.perched;
  onSample.current = (rgb) => {
    if (tool === "brush") {
      setBrushPaint(nearestPaint(rgb));
      if (draw === "erase") setDraw("brush");
    } else {
      const paints = [...look.paints];
      paints[part] = nearestPaint(rgb);
      setLook({ ...look, paints });
    }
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
  /** Seeking: the area the crosshair points into (else the one underfoot): a look opens this one. */
  const hereZone = here !== null ? (ZONE_OF[here] ?? null) : null;
  /** Hiders in the room you point at whom you have not hit yet (only meaningful once you looked into it). */
  const leftHere = hereZone === null ? 0 : targets.filter((t) => ZONE_OF[t.region] === hereZone && !found.includes(t.id)).length;
  const toggleMute = () => {
    setMuted(!muted);
    setMutedState(!muted);
  };

  return (
    <div className={`app scr-${screen}`}>
      <div className="stage" ref={stage} />
      {!entered && !(noWait && load.k >= 1) && <WaitingRoom load={load} title={tr(LEVEL.title)} practice={mode === "practice"} hiders={mode === "sepolia" && hasContract() ? (peek?.map((h) => h.name) ?? null) : undefined} onEnter={() => setEntered(true)} />}
      {screen === "lobby" && <div className="vignette" />}

      {/* ---------------- top bar */}
      <header className="topbar">
        {playing || screen === "results" ? (
          <div className={`phase ${screen === "seek" || screen === "results" ? "seek" : "hide"}`}>
            <b>
              <Icon name={screen === "hide" ? "brush" : "target"} size={17} />
              {screen === "hide" ? L("Hide", "숨기") : screen === "seek" ? L("Seek", "찾기") : L("Result", "결과")}
            </b>
            {screen === "seek" && targets.length > 0 && <i className="phase-n">{found.length}/{targets.length}</i>}
            <span>{screen === "hide" ? (perched ? L("Paint yourself to blend in", "배경에 녹아들게 몸을 칠하세요") : L("Find a spot", "숨을 자리를 찾으세요")) : screen === "seek" ? (targets.length ? L(`${found.length} of ${targets.length} in sight found`, `보이는 ${targets.length}명 중 ${found.length}명 찾음`) : L("Look into a room", "방을 들여다보세요")) : ""}</span>
          </div>
        ) : screen !== "lobby" ? (
          <div className="brand">
            <img src={img("blendling.png")} alt="" />
            <span>Blendlings</span>
          </div>
        ) : (
          // The two ways to play, bots first. Each plays its own map (Sepolia: the house and garden the contract
          // knows; the bot match: the whole neighbourhood), so switching reloads the page with or without ?live,
          // keeping a shared contract link.
          <div className="seg mode-seg" role="tablist" aria-label={L("Mode", "모드")}>
            <button className={mode === "practice" ? "on" : ""} role="tab" aria-selected={mode === "practice"} onClick={() => setMode("practice")} title={L("Play right now against bots. No wallet needed", "지갑 없이 지금 바로 봇과 플레이")}>
              <Icon name="users" size={15} /> {L("Bots", "봇전")}
              <span className="wide">{L(" · practice", "")}</span>
            </button>
            <button className={mode === "sepolia" ? "on" : ""} role="tab" aria-selected={mode === "sepolia"} onClick={() => setMode("sepolia")} title={L("Play with other people, encrypted on Sepolia. Needs a wallet", "다른 사람들과 플레이 (Sepolia, 암호화 온체인). 지갑이 필요해요")}>
              <Icon name="chain" size={15} /> {L("Online", "온라인")}
              <span className="wide"> · Sepolia</span>
            </button>
          </div>
        )}
        {playing && (
          <div className={`timer ${left <= 15 ? "hurry" : ""} ${busy ? "paused" : ""}`} aria-label={L(`${left} seconds left`, `${left}초 남음`)}>
            <Icon name="clock" size={17} />
            {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
          </div>
        )}
        <div className="top-right">
          {screen === "lobby" && !needsWallet && (
            <div className="stats" aria-label={L("Your seeds", "내 씨앗")}>
              <span title={L("Seeds (game points)", "씨앗 (게임 점수)")}>
                <Icon name="seed" size={17} /> {view.seeds}
              </span>
              {view.canRefill && (
                <button className="mini" disabled={!!busy} onClick={() => actions.refill().catch(() => {})}>
                  {L("Refill", "충전")}
                </button>
              )}
            </div>
          )}
          {playing && (
            <button className="round" onClick={() => room.current?.setView(status!.view === "first" ? "third" : "first")} title={L("Switch view (V)", "시점 바꾸기 (V)")} aria-label={L("Switch first / third person", "1인칭 / 3인칭 바꾸기")}>
              <Icon name={status!.view === "first" ? "eye" : "camera"} />
            </button>
          )}
          {!playing && (
            <>
              <button className="round" onClick={() => setHelp(true)} aria-label={L("How to play", "게임 방법")} title={L("How to play", "게임 방법")}>
                <Icon name="help" />
              </button>
              <button className="round lang" onClick={() => setLang(LANG === "ko" ? "en" : "ko")} aria-label={LANG === "ko" ? "Switch to English" : "한국어로 바꾸기"} title={LANG === "ko" ? "Switch to English" : "한국어로 바꾸기"}>
                {LANG === "ko" ? "EN" : "한"}
              </button>
              <button className="round" onClick={toggleMute} aria-label={muted ? L("Unmute", "소리 켜기") : L("Mute", "소리 끄기")} title={muted ? L("Unmute", "소리 켜기") : L("Mute", "소리 끄기")}>
                <Icon name={muted ? "soundOff" : "soundOn"} />
              </button>
            </>
          )}
          {(playing || screen === "hide" || screen === "seek") && (
            <button className="round" onClick={() => (screen === "seek" && shots.length ? finish() : backToLobby())} aria-label={L("Leave", "나가기")} title={L("Leave", "나가기")}>
              <Icon name="close" />
            </button>
          )}
        </div>
      </header>

      {/* ---------------- lobby / title */}
      {screen === "lobby" && (
        <Title
          mode={mode}
          setMode={setMode}
          peek={peek}
          onInvite={invite}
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
      {playing && screen === "hide" && guide.hide && (
        <Guide
          steps={[touch ? L("Stand on a spot", "자리 잡기") : L("Stand on a spot, press E", "자리 잡고 E"), L("Paint to match", "배경처럼 칠하기"), L("Hide here", "여기 숨기")]}
          at={!perched ? 0 : touched || brushInfo.painted > 0 ? 2 : 1}
          onClose={() => endGuide("hide")}
        />
      )}
      {playing && screen === "seek" && guide.seek && !mapOpen && (
        <Guide
          steps={[touch ? L("Look into a room", "방 들여다보기") : L("Look into a room (E)", "방 들여다보기 (E)"), L("Spot them", "눈으로 찾기"), L("Shoot, then Done", "쏘고 끝내기")]}
          at={!Object.keys(opened).length ? 0 : shots.length ? 2 : 1}
          onClose={() => endGuide("seek")}
        />
      )}
      {hint && <div className="toast-hint">{hint}</div>}
      {showCross && (
        <>
          <div className={`crosshair ${screen} ${aim ? "live" : ""}`} />
        </>
      )}
      {dropperOn && <div className="toast-hint">{touch ? L("Tap anything to take its colour", "아무 데나 누르면 그 색을 가져와요") : L("Click anything to take its colour · Esc to cancel", "아무 데나 클릭하면 그 색을 가져와요 · Esc로 취소")}</div>}
      {playing && !status?.locked && !touch && !perched && !mapOpen && !status?.hopping && !status?.climbing && (
        <div className="prompt">
          <Icon name="drag" size={16} /> {screen === "seek" && !Object.keys(opened).length && !view.ticket ? (status?.drag ? L("Point at a room and press E to see who hides there", "방을 겨냥하고 E를 누르면 누가 숨었는지 보여요") : L("Click to take the mouse, then point at a room and press E", "클릭해서 마우스를 잡고, 방을 겨냥해 E를 누르세요")) : status?.drag ? L("Drag to look around", "드래그해서 둘러보기") : screen === "seek" ? L("Click to take the mouse, then click to shoot", "클릭해서 마우스를 잡고, 다시 클릭해 쏘세요") : L("Click to look around", "클릭해서 둘러보기")}
        </div>
      )}
      {playing && !touch && showKeys && perched && (
        <div className="keys">
          <Key k="A" />
          <Key k="D" /> {L("turn · drag to look around", "돌기 · 드래그해서 둘러보기")}
        </div>
      )}
      {playing && screen === "hide" && !perched && !status?.hopping && (
        <button className={`here-chip ${here !== null ? "ok" : ""}`} disabled={here === null} onClick={hideHere}>
          {here !== null ? (
            <>
              {touch ? <Icon name="brush" size={18} /> : <Key k="E" />} {L(`Hide on the ${where(here)}`, `${where(here)} 위에 숨기`)}
            </>
          ) : status?.climbing ? (
            L("Let go of the wall to hide", "벽에서 손을 떼야 숨을 수 있어요")
          ) : (
            L("Stand on a floor to hide", "바닥 위에 서야 숨을 수 있어요")
          )}
        </button>
      )}
      {playing && screen === "seek" && !mapOpen && !busy && !status?.hopping && (
        <button className={`here-chip look ${hereZone !== null && opened[hereZone] === undefined ? "ok" : ""} ${hereZone !== null && opened[hereZone] !== undefined ? (leftHere ? "told some" : "told") : ""}`} disabled={hereZone === null || opened[hereZone] !== undefined} onClick={lookHere}>
          {hereZone === null ? (
            L("Point at a room to look into it", "방을 겨냥하면 들여다볼 수 있어요")
          ) : opened[hereZone] !== undefined ? (
            <>
              <Icon name="eye" size={18} /> {tr(ZONE_NAMES[hereZone])}: {leftHere ? L(`${leftHere} hiding here. Find ${leftHere > 1 ? "them" : "it"}!`, `${leftHere}명 숨어 있어요. 찾아보세요!`) : opened[hereZone] ? L("everyone here is found", "여기는 다 찾았어요") : L("nobody here", "아무도 없음")}
            </>
          ) : (
            <>
              {touch ? <Icon name="eye" size={18} /> : <Key k="E" />} {L(`Look in the ${ZONE_NAMES[hereZone].toLowerCase()}`, `${tr(ZONE_NAMES[hereZone])} 들여다보기`)}
              <span className="cost">
                <Icon name="seed" size={14} /> {SEEK_COST}
              </span>
            </>
          )}
        </button>
      )}
      {playing && !touch && status?.climbing && (
        <div className="keys">
          <Key k="Space" /> {L("up", "위로")} <Key k="S" /> {L("drop", "내려오기")} <Key k="A" />
          <Key k="D" /> {L("sideways", "옆으로")}
        </div>
      )}
      {playing && !touch && showKeys && status?.locked && !perched && !status?.climbing && (
        <div className="keys">
          <Key k="W" />
          <Key k="A" />
          <Key k="S" />
          <Key k="D" /> {L("move", "이동")} <Key k="Space" /> {L("jump · climb", "점프 · 벽 타기")} <Key k="V" /> {L("view", "시점")}
          {screen === "seek" ? (
            <>
              {" "}
              <Key k="M" /> {L("map", "지도")}
            </>
          ) : (
            <>
              {" "}
              <Key k="E" /> {L("hide", "숨기")}
            </>
          )}
        </div>
      )}
      {playing && touch && !perched && <Stick onMove={(x, y) => room.current?.setStick(x, y)} />}
      {playing && touch && !perched && (
        <button className="hud-jump" onClick={() => room.current?.jump()} aria-label={perched ? L("Step off", "내려오기") : L("Jump", "점프")}>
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
          onPaint={() => {
            sfx.paint();
            setTouched(true);
          }}
          dropping={dropping}
          onDropper={() => setDropping(!dropping)}
          tool={tool}
          setTool={(t) => {
            setTool(t);
            setDropping(false);
            sfx.click();
          }}
          canBrush={assets && !!room.current?.canBrush}
          brushPaint={brushPaint}
          setBrushPaint={setBrushPaint}
          brushSize={brushSize}
          setBrushSize={setBrushSize}
          draw={draw}
          setDraw={(d) => {
            setDraw(d);
            setDropping(false);
            sfx.click();
          }}
          painted={brushInfo.painted}
          undo={brushInfo.undo}
          onUndo={() => room.current?.undoBrush()}
          onClear={() => room.current?.clearBrush()}
          mini={mini}
          setMini={(on) => {
            setMini(on);
            room.current?.setPlayMini(on);
            sfx.click();
          }}
          onTurn={(dir) => room.current?.turnPlay(dir * 0.35)}
        />
      )}

      {screen === "seek" && playing && !mapOpen && (
        <div className="seekbar">
          <button className={`seek-scan ${scanResult ? "done" : ""}`} onClick={openMap} title={L("Map: look into rooms, or scan them (M)", "지도: 방 들여다보기와 스캔 (M)")} aria-label={L("Map", "지도")}>
            <Icon name="map" />
            {scanResult ? (
              <span className="scan-chips">
                {scanResult.zones.map((z, k) => (
                  <i key={z} className={scanResult.counts[k] ? "warm" : "cold"}>
                    {chipName(ZONE_NAMES[z])} {scanResult.counts[k]}
                  </i>
                ))}
              </span>
            ) : (
              <span>{L("Map", "지도")}</span>
            )}
          </button>
          <span className="sep" />
          <div className="balls" aria-label={L(`${SHOTS - shots.length} paint balls left`, `페인트 볼 ${SHOTS - shots.length}개 남음`)}>
            {[...Array(SHOTS).keys()].map((i) => (
              <span key={i} className={i < SHOTS - shots.length ? "full" : ""} />
            ))}
          </div>
          <button className="btn fire done" disabled={!!busy || !shots.length} onClick={finish} title={shots.length ? L("End the round and settle it (Enter)", "라운드를 끝내고 정산하기 (Enter)") : L("Spot a hidden Blendling and shoot it", "숨은 블렌들링을 찾아서 쏘세요")}>
            <Icon name="check" /> {L("Done", "끝내기")}
          </button>
        </div>
      )}

      {mapOpen && (
        <ScanSheet
          picked={scanPick}
          result={scanResult}
          opened={opened}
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
          mode={mapMode}
          setMode={(m) => {
            setMapMode(m);
            sfx.click();
          }}
          lookPick={lookPick}
          onLookZone={(z) => {
            if (opened[z] !== undefined) return;
            setLookPick(lookPick.includes(z) ? lookPick.filter((x) => x !== z) : [...lookPick, z].slice(-MAX_LOOKS));
            sfx.mark();
          }}
          onLook={async () => {
            const zones = lookPick;
            setMapOpen(false);
            if (await lookInto(zones)) setLookPick([]);
            else setMapOpen(true);
          }}
        />
      )}

      {screen === "results" && result && (
        <ResultSplash
          res={result}
          onDone={() => backToLobby()}
          // another round straight away, while someone is still hiding and you can pay for a look
          onAgain={
            view.othersHiding > 0 && (view.ticket || view.seeds >= SEEK_COST) && !busy
              ? () => {
                  setResult(null);
                  setMapOpen(false);
                  void startSeek();
                }
              : undefined
          }
        />
      )}

      {screen === "lobby" && drawer && (
        <Drawer
          view={view}
          cipher={cipher}
          setCipher={setCipher}
          onClose={() => setDrawer(false)}
        />
      )}
      {cipher && screen === "lobby" && <div className="cipher-note">{L("What the chain sees: an empty room. Positions, paint, poses, scans and shots are ciphertext; a seeker who pays to look sees only who hides in the area they look into.", "체인이 보는 화면: 빈 방이에요. 위치, 색칠, 포즈, 스캔, 쏜 볼은 모두 암호문이고, 씨앗을 내고 들여다본 술래도 그 구역에 숨은 사람만 볼 수 있어요.")}</div>}

      {/* ---------------- system layers */}
      {busy && <BusyPill label={busy.label} />}
      {error && (
        <div className="toast" onClick={() => setError(null)} role="alert">
          {msg(error)}
        </div>
      )}
      {alert && screen !== "lobby" && !bannerGone && (
        <div className="alert-banner" onClick={() => setBannerGone(true)}>
          <Icon name="target" /> {L(`${msg(alert.by)} found your Blendling on the ${where(alert.hider.region)}`, `${alert.by === "A seeker" ? "어느 술래가" : `${alert.by} 님이`} ${where(alert.hider.region)}에서 내 블렌들링을 찾았어요`)} · −{alert.bounty}
        </div>
      )}
      {alert && screen === "lobby" && (
        <div className="modal" onClick={() => setAlert(null)}>
          <div className="sheet splash bad" onClick={(e) => e.stopPropagation()}>
            <div className="splash-medal">
              <Icon name="target" size={30} />
            </div>
            <div className="splash-word">{L("Splat!", "철퍽!")}</div>
            <p className="splash-sub">
              {L(
                <>
                  {alert.by} found you on the {where(alert.hider.region)} and took <b>{alert.bounty}</b> seeds.
                </>,
                <>
                  {alert.by === "A seeker" ? "어느 술래가" : `${alert.by} 님이`} {where(alert.hider.region)}에서 나를 찾아 씨앗 <b>{alert.bounty}</b>개를 가져갔어요.
                </>,
              )}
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
  /** Sepolia before a wallet is connected: who hides in the room, read without a wallet (null: not read yet). */
  peek: Peek | null;
  onInvite: () => void;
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
  // before a wallet is connected the room is read from a public node, so the count is real from the first second
  const early = props.needsWallet && props.peek ? props.peek : null;
  const hiding = early ? early.length : view.slots.filter(Boolean).length;
  const dots = early ? [...Array(Math.max(6, early.length)).keys()].map((i) => (i < early.length ? "on" : "")) : view.slots.map((s) => (s ? (s.mine ? "me" : "on") : ""));
  return (
    <>
      <section className="title">
        <span className="eyebrow">
          <Icon name={props.mode === "practice" ? "users" : "lock"} size={13} /> {props.mode === "practice" ? L("Bot match · practice, no chain", "봇전 · 체인 없이 연습") : L("Hide-and-seek, encrypted onchain", "온체인 암호화 숨바꼭질")}
        </span>
        <h1 className="logo">
          {"Blendlings".split("").map((ch, i) => (
            <span key={i} style={{ animationDelay: `${i * 60}ms` }}>
              {ch}
            </span>
          ))}
        </h1>
        <p className="tagline">{props.mode === "practice" ? L("Paint yourself. Vanish. The bots come looking.", "몸을 칠하고, 사라지세요. 봇들이 찾으러 와요.") : L("Paint yourself. Vanish. Even the chain can't see you.", "몸을 칠하고, 사라지세요. 체인조차 당신을 못 봐요.")}</p>

        {props.needsWallet ? (
          <div className="sheet">
            <h3>
              <Icon name="wallet" /> {L("Play on Sepolia", "Sepolia에서 플레이")}
            </h3>
            {!hasContract() ? (
              <p className="muted">
                {L(
                  <>
                    No contract yet. <a href={`${import.meta.env.BASE_URL}deploy.html`}>Deploy one with your wallet</a> or play the bot match.
                  </>,
                  <>
                    아직 컨트랙트가 없어요. <a href={`${import.meta.env.BASE_URL}deploy.html`}>내 지갑으로 배포</a>하거나 봇전으로 플레이하세요.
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
            <button className="choice seek" disabled={busy || view.othersHiding === 0 || (!view.ticket && view.seeds < SEEK_COST)} onClick={props.onSeek}>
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
            {props.mode === "sepolia" && view.othersHiding === 0 && (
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

/** One button per wallet the browser has, so players with several extensions pick theirs. The list fills in live:
 *  on this heavy page a wallet's script can load a few seconds after the game. */
/** The link to this room in Online mode: this page with ?live, keeping a contract given in the address. */
function roomLink(): string {
  const q = new URLSearchParams(location.search);
  const u = new URL(location.origin + location.pathname);
  u.searchParams.set("live", "");
  for (const k of ["contract", "block"]) if (q.get(k)) u.searchParams.set(k, q.get(k)!);
  return u.toString().replace("live=", "live");
}

/** A phone browser has no wallet extension: the way in is the browser inside a wallet app. */
function PhoneWallet() {
  const [copied, setCopied] = useState(false);
  const url = roomLink();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt(L("Copy this link and open it in your wallet app's browser", "이 링크를 복사해서 지갑 앱의 브라우저에서 여세요"), url);
    }
  };
  return (
    <div className="wallets">
      <p className="muted">{L("A phone browser has no wallet. Open this page in the browser inside your wallet app (MetaMask, OKX Wallet), or play the bot match.", "폰 브라우저에는 지갑이 없어요. 지갑 앱(MetaMask, OKX Wallet) 안에 있는 브라우저로 이 페이지를 열거나, 봇전으로 플레이하세요.")}</p>
      <a className="btn big ghost wallet" href={`https://metamask.app.link/dapp/${url.replace(/^https?:\/\//, "")}`}>
        <Icon name="wallet" /> {L("Open in the MetaMask app", "MetaMask 앱에서 열기")}
      </a>
      <button className="btn ghost wallet" onClick={copy}>
        <Icon name={copied ? "check" : "chain"} /> {copied ? L("Link copied", "링크를 복사했어요") : L("Copy this page's link", "이 페이지 링크 복사")}
      </button>
    </div>
  );
}

const FAUCETS = [
  { name: "Google Cloud faucet", url: "https://cloud.google.com/application/web3/faucet/ethereum/sepolia" },
  { name: "PoW faucet", url: "https://sepolia-faucet.pk910.de/" },
];

/** Sepolia only: every move is a transaction, so a wallet with no test ETH cannot even join. Says so before the wallet
 *  shows an error of its own, and where to get some. The balance is read again every beat and on coming back to the tab. */
function GasNote({ gas, account }: { gas: View["gas"]; account?: string }) {
  const [copied, setCopied] = useState(false);
  if (gas === "ok" || !account) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(account);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* no clipboard: the address is on screen */
    }
  };
  return (
    <div className={`gas-note ${gas}`} role="status">
      <b>
        <Icon name="wallet" size={16} /> {gas === "none" ? L("This wallet has no Sepolia ETH", "이 지갑에 Sepolia ETH가 없어요") : L("Your Sepolia ETH is running low", "Sepolia ETH가 얼마 남지 않았어요")}
      </b>
      <p>
        {L(
          "Every move is a transaction, so it needs a little test ETH for gas. It is free: paste your address into a faucet.",
          "모든 동작이 거래라서 가스로 쓸 테스트용 ETH가 조금 필요해요. 무료예요: faucet(테스트 ETH를 무료로 주는 곳)에 내 주소를 붙여 넣으세요.",
        )}
      </p>
      <code className="gas-address">{account}</code>
      <div className="gas-links">
        <button className="link-btn" onClick={copy}>
          {copied ? L("Copied", "복사했어요") : L("Copy my address", "내 주소 복사")}
        </button>
        {FAUCETS.map((f) => (
          <a key={f.url} href={f.url} target="_blank" rel="noreferrer">
            {f.name}
          </a>
        ))}
      </div>
      {gas === "none" && <small>{L("This page sees it by itself once the ETH arrives.", "ETH가 들어오면 이 화면이 알아서 바뀌어요.")}</small>}
    </div>
  );
}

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
  if (!wallets.length) {
    if (!waited) return <p className="muted">{L("Looking for your wallets…", "지갑을 찾는 중…")}</p>;
    if (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) return <PhoneWallet />;
    return <p className="muted">{L("No browser wallet found. Install OKX Wallet, MetaMask or Rabby, or play the bot match.", "브라우저 지갑을 찾지 못했어요. OKX Wallet, MetaMask, Rabby 중 하나를 설치하거나 봇전으로 플레이하세요.")}</p>;
  }
  return (
    <div className="wallets">
      <p className="muted small">{wallets.length > 1 ? L("Pick the wallet you use:", "쓰는 지갑을 고르세요:") : L("Wallet found:", "찾은 지갑:")}</p>
      {wallets.map((w) => (
        <button key={w.info.rdns || w.info.uuid} className="btn big ghost wallet" disabled={busy} onClick={() => onPick(w)}>
          {w.info.icon ? <img src={w.info.icon} alt="" /> : <Icon name="wallet" />} {w.info.name}
        </button>
      ))}
      <p className="muted small">
        {L("Not your wallet? Unlock it, then", "내 지갑이 아닌가요? 지갑 잠금을 풀고")}{" "}
        <button className="linkish" onClick={askWallets}>
          {L("look again", "다시 찾기")}
        </button>
        .
      </p>
    </div>
  );
}

function Drawer({ view, cipher, setCipher, onClose }: { view: View; cipher: boolean; setCipher: (b: boolean) => void; onClose: () => void }) {
  return (
    <aside className="drawer" aria-label={L("Room activity", "방 소식")}>
      <div className="drawer-head">
        <h3>{L("The room", "방")}</h3>
        <button className="round small" onClick={onClose} aria-label={L("Close", "닫기")}>
          <Icon name="close" size={18} />
        </button>
      </div>
      <ul className="slots-list">
        {view.slots.map((s, i) => (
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

// ------------------------------------------------------------------ seek: map and scan

/** One short word per area for the scan chips: "Street west" and "Street east" must not both read "Street". */
const CHIP_NAMES: Record<string, string> = { "Street west": "St. W", "Street east": "St. E", "Corner shop": "Shop", "Wine cellar": "Cellar", "Kids' room": "Kids", "Neighbours' house": "Next door" };
const chipName = (name: string) => L(CHIP_NAMES[name] ?? name.split(" ")[0], tr(name).split("·")[0]);

function ScanSheet(p: {
  picked: number[];
  result: ScanResult | null;
  opened: Record<number, number>;
  notes: Note[];
  me: { x: number; z: number; yaw: number } | null;
  busy: boolean;
  seeds: number;
  rescan: boolean;
  onRescan: () => void;
  onZone: (z: number) => void;
  onScan: () => void;
  onClose: () => void;
  mode: "scan" | "look";
  setMode: (m: "scan" | "look") => void;
  lookPick: number[];
  onLookZone: (z: number) => void;
  onLook: () => void;
}) {
  const looking = p.mode === "look";
  const picking = !looking && (!p.result || p.rescan);
  const short = p.seeds < SCAN_COST + SEEK_COST;
  const lookCost = SEEK_COST * p.lookPick.length;
  return (
    <div className="modal soft" onClick={p.onClose}>
      <div className="sheet map-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <h3>
            <Icon name={looking ? "eye" : "radar"} /> {looking ? L("Look into rooms", "방 들여다보기") : picking ? (p.result ? L("Scan two more areas", "두 구역 더 스캔") : L("Scan two areas", "두 구역 스캔")) : L("Scan result", "스캔 결과")}
          </h3>
          <div className="pat-seg map-mode" role="radiogroup" aria-label={L("What the map does", "지도로 할 일")}>
            <button className={`chip-btn ${looking ? "on" : ""}`} role="radio" aria-checked={looking} onClick={() => p.setMode("look")} title={L("See who hides in up to three areas, in one go", "최대 세 구역에 누가 숨었는지 한 번에 보기")}>
              {L("Look", "보기")}
            </button>
            <button className={`chip-btn ${!looking ? "on" : ""}`} role="radio" aria-checked={!looking} onClick={() => p.setMode("scan")} title={L("Count who hides in two areas", "두 구역에 숨은 사람 수 세기")}>
              {L("Scan", "스캔")}
            </button>
          </div>
          <button className="round small" onClick={p.onClose} aria-label={L("Close map", "지도 닫기")}>
            <Icon name="close" size={18} />
          </button>
        </div>
        {looking ? (
          <p className="map-hint">
            {L(`Pick up to ${MAX_LOOKS} rooms. One go, ${SEEK_COST} seeds each: whoever hides there shows up in the house, painted as they are.`, `방을 최대 ${MAX_LOOKS}곳 고르세요. 한 번에 열고, 방마다 씨앗 ${SEEK_COST}개예요. 거기 숨은 사람이 칠한 모습 그대로 집 안에 나타나요.`)}
          </p>
        ) : p.result && !p.rescan ? (
          <div className="scan-sum" aria-label={L("What the scan found", "스캔 결과")}>
            {p.result.zones.map((z, k) => (
              <span key={z} className={p.result!.counts[k] ? "warm" : "cold"}>
                <i>{p.result!.counts[k]}</i> {tr(ZONE_NAMES[z])} · {p.result!.counts[k] ? L("hiding", "숨어 있음") : L("empty", "비어 있음")}
              </span>
            ))}
          </div>
        ) : (
          <p className="map-hint">{L("Pick two areas. The chain counts who hides there without seeing where, and only you get the answer.", "두 구역을 고르세요. 체인은 위치를 보지 못한 채 거기 숨은 사람 수만 세고, 답은 나만 받아요.")}</p>
        )}
        <div className="map-wrap">
          <RoomMap picked={looking ? p.lookPick : p.picked} result={p.result} opened={p.opened} notes={p.notes} me={p.me} onZone={looking ? p.onLookZone : picking ? p.onZone : undefined} />
          {Object.keys(p.opened).length > 0 && (
            <p className="map-key">
              <i /> {L("Looked into: the number is who you saw there", "들여다본 방: 숫자는 거기서 본 사람 수")}
            </p>
          )}
        </div>
        {looking ? (
          <button className="btn big scan-go look-go" disabled={p.busy || !p.lookPick.length || p.seeds < lookCost} onClick={p.onLook}>
            <Icon name="eye" /> {p.lookPick.length === 1 ? L(`Look into the ${ZONE_NAMES[p.lookPick[0]].toLowerCase()}`, `${tr(ZONE_NAMES[p.lookPick[0]])} 들여다보기`) : p.lookPick.length ? L(`Look into ${p.lookPick.length} rooms`, `방 ${p.lookPick.length}곳 들여다보기`) : L("Tap up to three rooms", "방을 고르세요 (최대 3곳)")}
            <span className="cost">
              <Icon name="seed" size={15} /> {lookCost || SEEK_COST}
            </span>
          </button>
        ) : picking ? (
          <button className="btn big scan-go" disabled={p.busy || !p.picked.length || short} onClick={p.onScan}>
            <Icon name="radar" /> {p.picked.length ? L(`Scan ${p.picked.map((z) => ZONE_NAMES[z]).join(" + ")}`, `${p.picked.map((z) => tr(ZONE_NAMES[z])).join(" + ")} 스캔`) : p.result ? L("Tap two more areas", "두 구역을 더 누르세요") : L("Tap two areas", "두 구역을 누르세요")}
            <span className="cost">
              <Icon name="seed" size={15} /> {SCAN_COST}
            </span>
          </button>
        ) : (
          <button className="btn big ghost scan-go" disabled={p.busy || short} onClick={p.onRescan} title={short ? L("Not enough seeds left to scan and still fire", "스캔하고 나면 쏠 씨앗이 모자라요") : undefined}>
            <Icon name="radar" /> {L("Scan two more areas", "두 구역 더 스캔")}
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

/** The first round's three steps, the current one lit. */
function Guide({ steps, at, onClose }: { steps: string[]; at: number; onClose: () => void }) {
  return (
    <div className="guide" role="status" aria-label={L("How this round goes", "이번 판 순서")}>
      {steps.map((s, k) => (
        <span key={k} className={k === at ? "on" : k < at ? "done" : ""}>
          <i>{k < at ? <Icon name="check" size={12} /> : k + 1}</i>
          {s}
        </span>
      ))}
      <button onClick={onClose} aria-label={L("Hide these steps", "안내 닫기")} title={L("Hide these steps", "안내 닫기")}>
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}

function ResultSplash({ res, onDone, onAgain }: { res: { kinds: Kind[]; r: SeekResult; gone: string[]; looks: number }; onDone: () => void; onAgain?: () => void }) {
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

// ------------------------------------------------------------------ help

function Help({ onClose }: { onClose: () => void }) {
  const touchHelp = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  const demo: Look = { paints: [paintOf(18, 1), paintOf(18, 1), paintOf(18, 1), paintOf(4, 3)], patterns: [1, 1, 1, 1], pose: 0 };
  return (
    <div className="modal" onClick={onClose}>
      <div className="sheet help" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <h3>{L("How to play", "게임 방법")}</h3>
          <button className="round small" onClick={onClose} aria-label={L("Close", "닫기")}>
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="help-cards">
          <div>
            <h4>
              <img src={img("pose-stand.png")} alt="" /> {L("Move", "움직이기")}
            </h4>
            {touchHelp ? (
              <ul>
                <li>{L("Walk with the stick, drag the screen to look around.", "스틱으로 걷고, 화면을 끌어서 둘러봐요.")}</li>
                <li>{L("The arrow button jumps. Hold it at a wall to climb.", "화살표 버튼은 점프예요. 벽 앞에서 누르고 있으면 벽을 타요.")}</li>
                <li>{L("The camera button switches first and third person.", "카메라 버튼으로 1인칭과 3인칭을 바꿔요.")}</li>
              </ul>
            ) : (
              <ul>
                <li>
                  <Key k="W" />
                  <Key k="A" />
                  <Key k="S" />
                  <Key k="D" /> {L("to walk, the mouse to look around.", "로 걷고, 마우스로 둘러봐요.")}
                </li>
                <li>
                  <Key k="Space" /> {L("jumps. Hold it at a wall to climb.", "는 점프예요. 벽 앞에서 누르고 있으면 벽을 타요.")}
                </li>
                <li>
                  <Key k="V" /> {L("switches first and third person.", "로 1인칭과 3인칭을 바꿔요.")}
                </li>
              </ul>
            )}
          </div>
          <div>
            <h4>
              <BodyDiagram look={demo} size={34} /> {L("Hide", "숨기")}
            </h4>
            <ul>
              <li>
                {touchHelp ? (
                  L("Stop on any floor, rug or lawn and tap the button at the bottom.", "바닥, 러그, 잔디 어디든 멈춰서 아래 버튼을 눌러요.")
                ) : (
                  L(
                    <>
                      Stop on any floor, rug or lawn and press <Key k="E" />.
                    </>,
                    <>
                      바닥, 러그, 잔디 어디든 멈춰서 <Key k="E" />를 눌러요.
                    </>,
                  )
                )}
              </li>
              <li>{L("Give each part a base coat, then draw what is behind you with the brush, bucket or spray.", "부위마다 밑칠을 하고, 붓·페인트통·스프레이로 뒤에 보이는 배경을 몸에 그려요.")}</li>
              <li>{L("Turn, strike a pose, shrink.", "돌고, 포즈를 잡고, 작아질 수 있어요.")}</li>
            </ul>
          </div>
          <div>
            <h4>
              <img src={img("pose-crouch.png")} alt="" /> {L("Seek", "찾기")}
            </h4>
            <ul>
              <li>{L(`Look into a room (${touchHelp ? "the Look button" : "E"}, ${SEEK_COST} seeds) and whoever hides there shows up. The map opens up to ${MAX_LOOKS} rooms at once.`, `방을 들여다보면(${touchHelp ? "들여다보기 버튼" : "E 키"}, 씨앗 ${SEEK_COST}개) 거기 숨은 사람이 나타나요. 지도에서는 한 번에 ${MAX_LOOKS}곳까지 열어요.`)}</li>
              <li>{L("Five paint balls. Hit someone and they are found.", "페인트 볼은 다섯 개. 맞히면 찾은 거예요.")}</li>
              <li>{L("A sloppy painter is caught by a near miss too.", "엉성하게 칠한 사람은 근처에만 떨어져도 맞아요.")}</li>
            </ul>
          </div>
        </div>
        <p className="muted small">
          <Icon name="lock" size={14} />{" "}
          {L(
            "Positions, paint, poses, scans and shots are encrypted in your browser. The contract judges ciphertexts with Zama FHEVM: the chain and everyone watching it see nothing. A seeker who pays to look into a room gets only the hiders of that room decrypted, for their eyes only, and only a catch is revealed to all, with a proof.",
            "위치, 색칠, 포즈, 스캔, 쏜 볼은 브라우저에서 암호화돼요. 컨트랙트는 Zama FHEVM으로 암호문 그대로 판정해서, 체인과 체인을 지켜보는 누구도 아무것도 못 봐요. 씨앗을 내고 방을 들여다본 술래만 그 방에 숨은 사람을 자기 눈으로만 볼 수 있고, 잡힌 경우에만 증명과 함께 모두에게 공개돼요.",
          )}
        </p>
        <p className="muted small">{L("Not audited, endorsed or operated by Zama. Use at your own risk.", "Zama가 감사, 보증, 운영하지 않아요. 사용에 따른 책임은 본인에게 있어요.")}</p>
        <button className="btn big" onClick={onClose}>
          {L("Got it", "알겠어요")}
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
      <span>{msg(label)}</span>
      {/* making the proof takes about 12 seconds: say so, or the wait looks like a hang */}
      {s >= 3 && <span className="busy-clock">{/^Encrypting/.test(label) ? `${s}s / ~12s` : `${s}s`}</span>}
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

