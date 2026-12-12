// The help sheet and the three steps of a first round.
import { MAX_LOOKS, SEEK_COST } from "../game/engine.ts";
import { paintOf, type Look } from "../game/room.ts";
import { Icon } from "./icons.tsx";
import { BodyDiagram } from "./PaintDock.tsx";
import { L } from "../i18n.ts";
import { CONTRACT } from "../chain/browser.ts";
import { Key, img } from "./bits.tsx";

/** The first round's three steps, the current one lit. */
export function Guide({ steps, at, onClose }: { steps: string[]; at: number; onClose: () => void }) {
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

export function Help({ onClose }: { onClose: () => void }) {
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
              <li>{L("Every 20 seconds the hiders squeak. Listen for where.", "20초마다 숨은 사람들이 소리를 내요. 어디서 나는지 들어 보세요.")}</li>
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
        <p className="muted small">
          <Icon name="dice" size={14} />{" "}
          {L(
            "Solo: the contract plays the hider. Press The house hides: it draws a spot with onchain FHE randomness and paints itself perfectly for that floor. Nobody learns where, not the player and not us. Then seek it like anyone else.",
            "혼자 하기: 컨트랙트가 숨는 쪽을 맡아요. 집이 숨기를 누르면 체인 위 FHE 난수로 자리를 뽑고, 그 바닥에 맞게 몸을 완벽하게 칠해요. 어디인지는 플레이어도, 만든 우리도 몰라요. 그다음 다른 사람을 찾듯이 찾으면 돼요.",
          )}
        </p>
        <p className="muted small">
          {L(
            "Built on the Zama Protocol (FHEVM). Not audited, endorsed or operated by Zama. Use at your own risk. If a move fails, this site sends itself a short anonymous error note: the message, never your wallet address.",
            "Zama Protocol(FHEVM) 기반이에요. Zama가 감사, 보증, 운영하지 않아요. 사용에 따른 책임은 본인에게 있어요. 동작이 실패하면 이 사이트가 짧은 익명 오류 기록을 스스로에게 보내요. 오류 문구만 담기고, 지갑 주소는 담기지 않아요.",
          )}
          {CONTRACT && (
            <>
              {" "}
              <a href={`https://sepolia.etherscan.io/address/${CONTRACT}`} target="_blank" rel="noreferrer">
                {L("The contract on Etherscan", "Etherscan에서 컨트랙트 보기")}
              </a>
            </>
          )}
        </p>
        <button className="btn big" onClick={onClose}>
          {L("Got it", "알겠어요")}
        </button>
      </div>
    </div>
  );
}
