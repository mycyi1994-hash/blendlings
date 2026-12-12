// Seeking: the map of areas to look into, and the scan.
import { MAX_LOOKS, SCAN_COST, SEEK_COST } from "../game/engine.ts";
import { ZONE_NAMES } from "../game/room.ts";
import { Icon } from "./icons.tsx";
import { RoomMap } from "./RoomMap.tsx";
import { L, tr } from "../i18n.ts";
import { type Note, type ScanResult } from "./bits.tsx";

/** One short word per area for the scan chips: "Street west" and "Street east" must not both read "Street". */
const CHIP_NAMES: Record<string, string> = { "Street west": "St. W", "Street east": "St. E", "Corner shop": "Shop", "Wine cellar": "Cellar", "Kids' room": "Kids", "Neighbours' house": "Next door" };
export const chipName = (name: string) => L(CHIP_NAMES[name] ?? name.split(" ")[0], tr(name).split("·")[0]);

export function ScanSheet(p: {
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
