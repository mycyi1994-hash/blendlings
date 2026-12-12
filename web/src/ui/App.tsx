import { useCallback, useEffect, useRef, useState } from "react";
import { HIDE_SECONDS, HIDE_STAKE, MAX_LOOKS, SEEK_COST, SEEK_SECONDS, SHOTS, SQUEAK_SECONDS, type Hider, type SeekResult, type Shot, type Target } from "../game/engine.ts";
import { HUES, LEVEL, PATCHES, SCAN_ZONES, ZONE_NAMES, ZONE_OF, camoError, catchRadius, hideWorld, isCaught, nearestPaint, paintOf, shotPosAt, tileOf, wasHit, type HidePos, type Look, type V3 } from "../game/room.ts";
import { CONTRACT, SOLO, hasContract } from "../chain/browser.ts";
import { peekRoom, type Peek } from "../chain/peek.ts";
import { rememberWallet } from "../chain/wallets.ts";
import { Room, type Aim, type PlayStatus } from "../three/scene.ts";
import { NEUTRAL_LOOK, SEEKER_LOOK } from "../three/avatar.ts";
import { useGame, type Mode } from "./useGame.ts";
import { isMuted, setMuted, sfx } from "./sfx.ts";
import { Icon } from "./icons.tsx";
import { PaintDock, type Draw, type Tool } from "./PaintDock.tsx";
import { BRUSH_SIZES } from "../three/skin.ts";
import { WaitingRoom } from "./WaitingRoom.tsx";
import { L, LANG, msg, setLang, tr } from "../i18n.ts";
import { Key, where, img, touch, type Kind, type Note, type ScanResult, BusyPill, Stick, shareOnX } from "./bits.tsx";
import { roomLink } from "./Wallets.tsx";
import { Title } from "./Title.tsx";
import { Drawer } from "./Drawer.tsx";
import { ScanSheet, chipName } from "./ScanSheet.tsx";
import { Help, Guide } from "./Help.tsx";
import { ResultSplash } from "./ResultSplash.tsx";

type Screen = "lobby" | "hide" | "seek" | "results";
/** Where you settled to hide: the floor region and grid step under your feet. */
type Spot = HidePos & { y: number };
/** A paint ball: where it lands on the grid, and the point and face it hit (for the splat). */
type Throw = Shot & { at: V3; normal: V3 };
/** How a hider is drawn: facing, size and brush paint ride along in their extras. */
const actorOf = (h: Hider) => ({ yaw: h.extra?.yaw ?? 0, mini: h.extra?.mini ?? false, brush: h.extra?.brush ?? null });

const NOTES_MAX = 24;
/** ?relaxed gives five times the time (for slow machines, tests and demos). */
const TIME_SCALE = typeof location !== "undefined" && new URLSearchParams(location.search).has("relaxed") ? 5 : 1;
const TINT_PICK = 0xffd166;
const TINT_WARM = 0xff7a3d;
const TINT_COLD = 0x5a7fbf;

const copyLook = (l: Look): Look => ({ paints: [...l.paints], patterns: [...l.patterns], pose: l.pose });

function randomLook(): Look {
  const c = paintOf(Math.floor(Math.random() * HUES), 4);
  return { ...copyLook(NEUTRAL_LOOK), paints: [c, c, c, c] };
}

export default function App() {
  // ?live opens straight in Sepolia mode (the deploy page links here)
  const [mode] = useState<Mode>(() => (typeof location !== "undefined" && new URLSearchParams(location.search).has("live") ? "sepolia" : "practice"));
  const [screen, setScreen] = useState<Screen>("lobby");
  const [help, setHelp] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [cipher, setCipher] = useState(false);
  const { view, actions, busy, error, setError, alert, setAlert, xray, notices, dropNotice, hiders } = useGame(mode, screen === "seek");
  /** The three ways to play: the bot match, Online (the multiplayer contract), Solo (the room where the house
   *  hides). Online and Solo are both Sepolia, each with its own contract. */
  const setMode = (m: Mode, solo = false) => {
    if (m === mode && solo === SOLO) return;
    const q = new URLSearchParams(location.search);
    if (m === "sepolia") q.set("live", "");
    else q.delete("live");
    if (m === "sepolia" && solo) q.set("solo", "");
    else q.delete("solo");
    // a ?contract= link belongs to one room
    if (solo !== SOLO) {
      q.delete("contract");
      q.delete("block");
    }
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
  const flash = (h: string, ms = 2200) => {
    setHint(h);
    clearTimeout(hintTimer.current);
    hintTimer.current = window.setTimeout(() => setHint(null), ms);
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
  // waiting on the chain does not eat the player's time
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
  // Seeking: every SQUEAK_SECONDS each hider squeaks, from where they stand (left or right, ahead or muffled behind,
  // louder when near). Bot match: every bot. Online: the hiders your looks have shown you (the others' spots are
  // ciphertext even to your browser). The countdown pauses while the chain works, like the timer.
  const [squeakIn, setSqueakIn] = useState(SQUEAK_SECONDS);
  const squeakNow = useRef<() => void>(() => {});
  squeakNow.current = () => {
    const me = room.current?.playerPos();
    if (!me) return;
    const from = (mode === "practice" ? hiders() : targets).filter((t) => !found.includes(t.id));
    let near: { rel: number; dist: number } | null = null;
    from.forEach((t, i) => {
      const [x, , z] = hideWorld(t);
      const dx = x - me.x;
      const dz = z - me.z;
      const dist = Math.hypot(dx, dz);
      let rel = Math.atan2(-dx, -dz) - me.yaw;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel)); // -pi..pi, positive: to your left
      sfx.squeak(-Math.sin(rel), 0.16 * Math.max(0.06, 1 - dist / 45), Math.abs(rel) > Math.PI / 2, i * 0.3);
      if (!near || dist < near.dist) near = { rel, dist };
    });
    if (!near) return;
    const { rel, dist } = near as { rel: number; dist: number };
    const side = Math.abs(rel) < Math.PI / 4 ? L("ahead", "앞쪽") : Math.abs(rel) > (Math.PI * 3) / 4 ? L("behind you", "뒤쪽") : rel > 0 ? L("to your left", "왼쪽") : L("to your right", "오른쪽");
    const how = dist < 8 ? L("close", "가까이") : dist < 20 ? L("not far", "조금 떨어져서") : L("far off", "멀리서");
    flash(
      from.length > 1 ? L(`Squeak! ${from.length} hiders. The nearest is ${side}, ${how}`, `찍찍! ${from.length}명이 소리를 냈어요. 가장 가까운 소리는 ${side}, ${how}`) : L(`Squeak! Someone is ${side}, ${how}`, `찍찍! ${side}에서, ${how} 소리가 났어요`),
      4000,
    );
  };
  useEffect(() => {
    if (screen !== "seek") return;
    let n = SQUEAK_SECONDS;
    setSqueakIn(n);
    const t = setInterval(() => {
      if (busySince.current != null) return;
      n -= 1;
      if (n <= 0) {
        n = SQUEAK_SECONDS;
        squeakNow.current();
      }
      setSqueakIn(n);
    }, 1000);
    return () => clearInterval(t);
  }, [screen]);

  // While you hide: what happens to your Blendling (your share of a look, a close call, balls that missed you),
  // for a few seconds each.
  const heard = useRef(0);
  useEffect(() => {
    const fresh = notices.filter((n) => n.id > heard.current);
    if (!fresh.length) return;
    heard.current = fresh[fresh.length - 1].id;
    const k = fresh[fresh.length - 1].kind;
    if (k === "close") sfx.rustle();
    else if (k === "survived") sfx.escape();
    else sfx.mark();
    const timers = fresh.map((n) => window.setTimeout(() => dropNotice(n.id), 7000));
    return () => timers.forEach(clearTimeout);
  }, [notices, dropNotice]);
  /** You slipped away: a card to say so (and to share it). */
  const [escaped, setEscaped] = useState<{ bounty: number; region: number } | null>(null);
  const siteLink = () => (mode === "sepolia" ? roomLink() : location.origin + location.pathname);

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
    room.current?.stopShowcase();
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
    room.current?.stopShowcase();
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
        // the replay: the camera circles each Blendling you caught, in the paint it hid in
        if (r.caught.length) rm.showcase(r.caught.map((c) => hideWorld(c)));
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
            <button className={mode === "sepolia" && !SOLO ? "on" : ""} role="tab" aria-selected={mode === "sepolia" && !SOLO} onClick={() => setMode("sepolia")} title={L("Play with other people, encrypted on Sepolia. Needs a wallet", "다른 사람들과 플레이 (Sepolia, 암호화 온체인). 지갑이 필요해요")}>
              <Icon name="chain" size={15} /> {L("Online", "온라인")}
              <span className="wide"> · Sepolia</span>
            </button>
            <button className={mode === "sepolia" && SOLO ? "on" : ""} role="tab" aria-selected={mode === "sepolia" && SOLO} onClick={() => setMode("sepolia", true)} title={L("Just you against the contract: it hides at a spot drawn with onchain randomness. Sepolia, needs a wallet", "나 혼자 컨트랙트와: 체인 위 난수로 뽑은 자리에 컨트랙트가 숨어요. Sepolia, 지갑이 필요해요")}>
              <Icon name="lock" size={15} /> {L("Solo", "혼자")}
              <span className="wide">{L(" · vs the house", " · 집과 대결")}</span>
            </button>
          </div>
        )}
        {playing && (
          <div className={`timer ${left <= 15 ? "hurry" : ""} ${busy ? "paused" : ""}`} aria-label={L(`${left} seconds left`, `${left}초 남음`)}>
            <Icon name="clock" size={17} />
            {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
          </div>
        )}
        {playing && screen === "seek" && (
          <div className={`squeak-in ${squeakIn <= 3 ? "soon" : ""}`} title={L("Every 20 seconds the hiders squeak: listen for where", "20초마다 숨은 사람들이 소리를 내요. 어디서 나는지 들어 보세요")} aria-label={L(`Hiders squeak in ${squeakIn} seconds`, `${squeakIn}초 뒤 숨은 사람들이 소리를 내요`)}>
            <Icon name="soundOn" size={15} /> {squeakIn}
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
          onHouseHide={() => actions.houseHide().catch(() => {})}
          onSlip={() => {
            const m = view.mine;
            actions
              .slipAway()
              .then(() => {
                sfx.escape();
                if (m) setEscaped({ bounty: m.bounty, region: m.region });
              })
              .catch(() => {});
          }}
          firstSeek={guide.seek}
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
          onReplay={() => room.current?.showcase(result.r.caught.map((c) => hideWorld(c)))}
          onShare={() => {
            const n = result.r.caught.length;
            const seeds = result.r.caught.reduce((a, c) => a + c.bounty, 0);
            shareOnX(`I caught ${n === 1 ? "a hidden Blendling" : `${n} hidden Blendlings`} and took ${seeds} seeds in Blendlings, a hide-and-seek where you paint yourself to vanish${mode === "sepolia" ? " and your spot stays encrypted onchain until a paint ball lands" : ""}. Can you spot them?\n\n${siteLink()}\n\n#ZamaDeveloperProgram`);
          }}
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
          early={needsWallet ? peek : null}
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
      {notices.length > 0 && (
        <div className="notices" role="status">
          {notices.map((n) => (
            <div key={n.id} className={`notice ${n.kind}`} onClick={() => dropNotice(n.id)}>
              <Icon name={n.kind === "survived" ? "check" : n.kind === "close" ? "eye" : "seed"} size={16} />
              {n.kind === "paid"
                ? L(`+${n.seeds} seeds: a seeker paid to look`, `+${n.seeds} 씨앗: 술래가 돈을 내고 들여다봤어요`)
                : n.kind === "close"
                  ? L(`Close call! A seeker looked into your room · +${n.seeds}`, `아슬아슬! 술래가 내 방을 들여다봤어요 · +${n.seeds}`)
                  : L("Paint balls flew… and missed you. Still hidden!", "페인트 볼이 날아왔지만 빗나갔어요. 아직 안 들켰어요!")}
            </div>
          ))}
        </div>
      )}
      {escaped && screen === "lobby" && (
        <div className="modal" onClick={() => setEscaped(null)}>
          <div className="sheet splash good" onClick={(e) => e.stopPropagation()}>
            <div className="splash-medal">
              <Icon name="exit" size={30} />
            </div>
            <div className="splash-word">{L("Got away!", "탈출 성공!")}</div>
            <p className="splash-sub">
              {L(
                <>
                  You slipped away from the {where(escaped.region)} with <b>{escaped.bounty}</b> seeds. Nobody will ever learn where you stood.
                </>,
                <>
                  {where(escaped.region)}에서 씨앗 <b>{escaped.bounty}</b>개를 들고 빠져나왔어요. 어디 숨어 있었는지는 아무도 몰라요.
                </>,
              )}
            </p>
            <div className="two">
              <button
                className="btn ghost"
                onClick={() =>
                  shareOnX(`I hid in plain sight in Blendlings and slipped away with ${escaped.bounty} seeds. Nobody ever learned where I stood${mode === "sepolia" ? ": my spot and my paint stayed encrypted onchain" : ""}. Think you can find me next time?\n\n${siteLink()}\n\n#ZamaDeveloperProgram`)
                }
              >
                <Icon name="share" size={18} /> {L("Share on X", "X에 공유")}
              </button>
              <button className="btn" onClick={() => setEscaped(null)}>
                OK
              </button>
            </div>
          </div>
        </div>
      )}
      {help && <Help onClose={() => setHelp(false)} />}
    </div>
  );
}
