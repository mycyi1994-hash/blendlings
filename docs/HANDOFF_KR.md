# Blendlings 인계 문서 (2026-12-12 밤 기준)

다른 곳(클라우드 세션, 새 PC)에서 이 저장소만 가지고 작업을 이어가기 위한 문서예요.
새 세션에는 **이 파일을 먼저 읽게** 하면 돼요. 첫 메시지 예:

> docs/HANDOFF_KR.md 를 읽고 Blendlings 작업을 이어가. 2장 규칙을 꼭 지키고 한국어로 답해. 다음 할 일: (원하는 것)

---

## 1. 한눈에

- **무엇**: Blendlings. Zama Developer Program Season 5 "Confidential Gaming" 출품작. 몸을 칠해 숨는 3D 숨바꼭질이고,
  숨은 자리·색·포즈·쏜 공이 FHEVM으로 암호화돼요. 술래는 방마다 씨앗을 내고 들여다보고, 컨트랙트는 그 방에 숨은
  사람만 그 술래에게 풀어 줘요.
- **라이브**: https://web-brown-pi-3qwqk5kg78.vercel.app/ (`/?live`는 Sepolia 모드, `/deploy.html`은 배포 페이지)
- **저장소**: https://github.com/mycyi1994-hash/blendlings (공개). `main`에 push하면 Vercel이 자동 배포해요.
- **컨트랙트**: Sepolia `0x0fd4c07756b7d1D535646F0990905893C5188984`, 블록 12320305. Etherscan·Sourcify·Blockscout에
  소스 검증됨(Exact Match).
- **마감**: **2026-12-14 23:59 AOE = 한국 시간 2026-12-15 20:59**
- **제출 폼**: https://forms.zama.org/zama-developer-program-mainnet-season-5-confidential-gaming
  (한 번만 낼 수 있고 고칠 수 없어요. 폼은 사용자가 직접 내요.)
- 같이 볼 문서: `docs/SUBMISSION_FORM_KR.md`(폼 칸별 답, X 글 초안), `docs/SUBMISSION_KR.md`(제출 가이드),
  `docs/DEMO_SCRIPT.md`(영상 대본), `LOCAL_KR.md`(로컬 실행), `README.md`(영문, 심사 기준 대응표).

## 2. 꼭 지킬 규칙 (사용자가 정한 것)

- **시드 문구, 개인키는 절대 요구하거나 받지 않기.** "시드 문구 12단어는 누구에게도, 나한테도 주면 안 돼."
- 컨트랙트 배포는 **사용자가 직접** `deploy.html`에서 자기 지갑으로 해요. Claude는 키를 다루지 않아요.
- API 키 값을 채팅에 붙여넣게 하지 않기. 비밀값은 커밋하지 않기.
- 사용자 이메일은 외부에 노출하지 않기.
- **E는 서 있는 바닥에서만 숨기.** E를 눌렀을 때 가구나 소품 위 자리로 "띡" 옮겨 가거나 가구 이름이 뜨는 동작을 절대 넣지 않아요(사용자가 여러 번 강하게 요구). 스페이스로 가구 위에 뛰어오르는 것은 괜찮아요(사용자가 2026-12-12에 바로잡음). 가구 위에서는 숨을 수 없어요(컨트랙트의 구역이 바닥뿐).
- 유령(ghost) 기능은 넣지 않아요.
- **숨은 사람이 술래에게 보이는 것은 사용자가 직접 정한 방향이에요.** 다시 "안 보이게" 되돌리지 않아요.
- 다른 게임의 이름·캐릭터·맵·화면은 가져오지 않아요(같은 장르의 규칙만).
- push 대상은 `main`. **커밋과 push는 사용자가 하라고 할 때만** 하고, 물을 때는 "커밋하고 올릴까요?"처럼 한 번에 물어요
  (로컬 커밋만 해 두면 라이브에 안 올라가요).
- 커밋 메시지와 PR에 모델 이름을 넣지 않아요.
- **답변은 한국어로.**
- 내가 띄운 프로세스만 종료해요.

## 3. 지금 상태

게임, 컨트랙트, 사이트, 문서가 다 올라가 있고 CI가 통과해요. 남은 건 사용자가 직접 해야 하는 것들이에요(5장).

### 확인된 것

- **Sepolia 실제 판**(2026-12-12): `web/scripts/sepolia-round.ts`가 시험 지갑 10개로 네 판을 돌렸어요. 거래 33건
  (Joined 10, Hid 7, Looked 5, Sought 4, SeekResolved 4, Caught 2, Scanned 2, SlippedAway 1). 숨긴 값과 복호화한 값이
  매번 같았어요. 그 뒤 지킴이 시험으로 몇 건이 더 생겼고, 방에는 4명이 숨어 있어요(자리 2개 빔).
- **테스트**: 웹 `npm test`(규칙 15, 그림 잠금 3, 공개 노드 예비 순서 9, relayer 상태 6, 오류 보고 21, Sepolia 맵 9,
  연습 맵 8), 컨트랙트 `npx hardhat test` 38개 통과(1개는 Sepolia 전용이라 건너뜀). `npx tsc --noEmit` 깨끗, `npm run build` 성공.
- **CI**: `.github/workflows/ci.yml`이 push마다 위 전부를 돌려요.
- **화면 점검**(Playwright, 1280×800과 폰 390·360 폭, 영어·한국어): 봇전 한 판, 온라인 로비, 가스 안내, relayer 상태 줄,
  도움말. 콘솔 오류 0.

### 확인 못 한 것

- **사람이 브라우저에서 MetaMask 팝업을 눌러 하는 한 판.** 스크립트는 같은 코드(`LiveGame`)를 쓰지만 지갑 팝업은 못 눌러요.
- 폰의 지갑 앱 안 브라우저에서 암호화 모듈이 도는지.
- X가 링크 카드를 실제로 어떻게 그리는지(글을 올려야 보여요).

## 4. 게임 바깥 장치 (2026-12-12에 넣은 것)

| 무엇 | 어디 | 메모 |
|---|---|---|
| 소스 검증 | Sourcify v2 API에 `contracts/verify-standard-input.json` 제출 | 컴파일러 `0.8.27+commit.40a35a09`. 끝났어요 |
| 링크 카드 | `web/index.html`의 og/twitter 태그, `web/public/og.jpg` | 절대 주소는 `web/.env.production`의 `VITE_SITE_URL`. **사이트 주소가 바뀌면 여기를 고쳐요** |
| 가스 안내 | `LiveGame.load()`의 `gas`, `ui/Wallets.tsx`의 `GasNote` | ETH 0이면 참가 버튼이 잠기고 faucet 두 곳을 보여 줘요 |
| 방 지킴이 | `web/scripts/sepolia-round.ts keep` | 시험 지갑이 있는 PC에서만 돌아요(아래) |
| CI | `.github/workflows/ci.yml` | README 맨 위 배지 |
| 공개 노드 예비 경로 | `web/src/chain/rpc.ts` | 지갑 없이 읽는 것(지금 몇 명 숨어 있는지)은 publicnode → Tenderly → ethpandaops 순서로, 6초 안에 답이 없으면 다음 노드. 세 곳 모두 브라우저에서 읽히고 5만 블록 로그 조회가 되는 것을 확인했어요 |
| 이벤트 기록 캐시 | `web/src/chain/live.ts`의 `history()` | 첫 방문은 배포 블록부터 읽고, 그 뒤로는 마지막으로 읽은 블록 다음부터만 읽어요(`localStorage`의 `blendlings:history:<주소>`). 잡힌 사람의 공개 복호화 결과도 같이 저장해서 다시 방문하면 relayer를 안 불러요. 지갑의 노드가 로그 조회를 거절하면 범위를 반씩 나눠 보고, 그래도 안 되면 공개 노드에서 읽어요. 실제 Sepolia에서 첫 방문 15초 → 재방문 4.5초 |
| 오류 수집 | `web/src/report.ts` → `web/api/report.js`(Vercel 함수) | 동작이 실패하거나 페이지가 오류를 내면 배포된 사이트가 익명 한 줄을 `/api/report`로 보내요. 긴 16진수(주소, 핸들, 해시)와 긴 숫자는 잘라내고, 지갑에서 거절한 건 안 보내요. 개발 서버에서는 안 보내요. 기록은 Vercel의 Logs 탭에서 `blendlings-report`로 찾아요 |
| relayer 상태 줄 | `web/src/chain/status.ts`, `ui/Title.tsx` | 온라인 로비에 "Zama relayer: 정상 / 느림 / 응답 없음"이 떠요(1분마다 다시 확인) |

- **이 저장소에는 Vercel 프로젝트가 두 개 연결돼 있어요.** 라이브 사이트(`web-brown-pi-…`)는 프로젝트 `web`이고 루트가 `web` 폴더예요(`web/vercel.json`). 그래서 함수는 `web/api/report.js`에 있어요. 다른 하나(`blendlings`)는 저장소 루트에서 빌드해요(루트의 `vercel.json`). 거기에는 함수가 없어서 오류 보고가 조용히 버려져요.
- **오류 기록을 오래 보려면**(선택, 사용자가 Vercel에서): Vercel의 무료 요금제는 함수 로그를 짧게만 보관해요. Vercel 프로젝트의
  Settings → Environment Variables에 `REPORT_WEBHOOK`을 Discord 웹훅 주소로 넣고 다시 배포하면 오류가 날 때마다 그 채널에 글이 올라와요.
  웹훅 주소는 비밀값이니 채팅이나 커밋에 넣지 않아요.
- **방 지킴이는 클라우드에서 못 돌려요.** 시험 지갑 10개(A~J, 테스트넷 전용, 버리는 용도)의 키는 사용자 PC의 저장소 밖 파일
  `.test-wallets.json`에만 있어요. 그 PC에서, `web` 폴더에서:
  `node --experimental-strip-types --no-warnings scripts/sepolia-round.ts <.test-wallets.json 경로> status|keep|leave <이름>|chain`
  (`KEEP=n` 목표 인원, `KEEP_EVERY=초` 반복, `KEEP_DRY=1` 모의). 주기 실행은 걸어 두지 않았어요(사용자 결정).
- 컨트랙트 쪽의 `@zama-fhe/relayer-sdk`는 지우면 안 돼요. `@fhevm/mock-utils`가 요구하는 패키지예요(브라우저는 새 `@zama-fhe/sdk`를 써요).
- 컨트랙트 소스나 컴파일 설정을 바꾸면 바이트코드가 달라져서 다시 배포하고 다시 검증해야 해요. 마감 전에는 건드리지 않아요.

## 4-1. 혼자 모드 (2026-12-12에 넣은 것)

- **새 컨트랙트 `contracts/contracts/BlendlingsSolo.sol`**: `Blendlings.sol`을 그대로 복사하고 `houseHide()` 하나를 더했어요. 기존 컨트랙트(`0x0fd4…8984`)는 건드리지 않았어요.
  - `houseHide()`: 참가한 사람이면 누구나 무료로 불러요. 컨트랙트가 `FHE.randEuint8(128)`로 `SPOT_TABLE`의 128자리 중 하나를 뽑고, 암호문 그대로 표에서 꺼내요. 부른 사람, 배포한 사람, 체인을 읽는 누구도 자리를 몰라요. 집은 그 바닥에 맞게 완벽하게 칠하고 빠져나가지 않아요. 한 번에 최대 3명(`MAX_HOUSE`).
  - 자리 주인 주소는 `HOUSE = 0x…484F555345`. 사이트는 "The house"로 보여 줘요.
  - 128자리는 `web/src/game/spots.ts`가 만들어요. 걸어서 갈 수 있고 둘레 0.3 m가 비어 있는 바닥 칸만 고르고, 14개 구역에 넓이대로 나눠요. `web/scripts/sync-contract.py`가 두 컨트랙트의 표를 같이 맞춰요.
- **사이트**: 위쪽 탭이 봇전 · 온라인 · 혼자 세 개예요. 혼자 탭은 `?live&solo`이고, 컨트랙트 주소는 `VITE_SOLO_ADDRESS`/`VITE_SOLO_BLOCK`(없으면 `?contract=` 링크나 이 브라우저가 배포한 주소). 숨기 버튼 자리에 "집이 숨기" 버튼이 있어요.
- **배포 페이지**: `deploy.html?solo` 또는 2단계에서 "Solo room"을 고르면 `BlendlingsSolo`를 배포해요.
- **검증용 입력**: `contracts/verify-standard-input-solo.json`(배포 페이지의 바이트코드와 똑같이 나오는 것을 확인했어요).
- **시험**: 컨트랙트 47개(Blendlings 34, Solo 8, 사이트 클래스 5) 통과. `houseHide` 1회 8.7M HCU(한도 20M), 가스 약 430만.
- **아직 안 된 것**: Sepolia 배포(사용자가 직접), `.env.production`에 주소 넣기, 소스 검증, 실제 지갑으로 한 판.

## 5. 남은 일

### 사용자가 직접

0. **혼자 방 배포**: 끝남 — `0x4f17C5eE91733F1de168Ed6Da2b0C90613F6d98b`(블록 12323711), `web/.env.production`과 README에 들어감. 남은 일: Sourcify에서 `contracts/verify-standard-input-solo.json`으로 소스 검증.
   소스 검증은 Sourcify에 `contracts/verify-standard-input-solo.json`을 올려요(기존 컨트랙트와 같은 방법).
1. **3분 영상**: 본인 목소리로(AI 음성·영상은 심사에서 빠져요). X, YouTube, Loom 중 한 곳에. 대본은 `docs/DEMO_SCRIPT.md`.
2. **X 글**: `@zama` 태그와 `#ZamaDeveloperProgram`. 초안은 `docs/SUBMISSION_FORM_KR.md`.
3. **폼 제출**(한 번만). 칸별 답은 `docs/SUBMISSION_FORM_KR.md`.
4. (권장) 브라우저에서 실제 지갑으로 한 판. 오류가 나면 문구를 그대로 전달.
5. (선택) Vercel에서 깔끔한 주소 별칭 붙이기. 붙이면 `VITE_SITE_URL`, README, 폼 답의 주소를 같이 바꿔야 해요. 제출 뒤에는 못 바꿔요.
6. (선택) `REPORT_WEBHOOK` 넣기, 방 지킴이 주기 실행.

### Claude가

- 영상과 X 글 링크를 받으면 README 맨 위 표의 `Video`, `X post` 두 줄(`TODO`)을 채우고, 승인받아 커밋·push.
- 실제 지갑 판에서 오류가 나면 `web/src/chain/live.ts`의 `look()`과 `fhe.ts`의 `userDecrypt`부터 봐요.

## 6. 실행과 점검

```bash
cd web && npm ci && npx tsc --noEmit && npm test && npm run build
cd web && npm run dev                      # 개발 서버
cd contracts && npm ci && npx hardhat test # 네이티브 solc 다운로드가 막힌 곳에서는 SOLCJS=1 npx hardhat test
```

- 컨트랙트 테스트의 `test/LiveGame.ts`는 웹의 `LiveGame`을 불러 쓰니 `web`의 `npm ci`가 먼저 돼 있어야 해요.
- 개발 서버는 `.env.production`을 안 읽어요. 온라인 탭을 로컬에서 보려면 주소에
  `?live&contract=0x0fd4c07756b7d1D535646F0990905893C5188984&block=12320305`를 붙여요.
- 화면 글자는 브라우저 언어를 따라요. 영어 글자를 찾는 자동 점검은 `&lang=en`을 붙여요.
- URL 옵션: `?seed=N`(봇전 재현), `?relaxed`(시간 5배), `?nowait`(대기실 건너뛰기), `?xray`(봇 위치 표시, 봇전만), `?lang=en|ko`.
- 테스트 훅: `window.__room`(`teleport`, `aim`, `act` 등), `window.__world`, `window.__patches`, `window.__grid`(봇전만).
- `Icon`의 `name`은 타입 검사가 못 잡아요. 없는 이름을 쓰면 화면이 죽어요(쓸 수 있는 이름은 `ui/icons.tsx`의 `P`).

## 7. 코드 지도

| 파일 | 역할 |
|---|---|
| `contracts/contracts/Blendlings.sol` | 컨트랙트: 숨기, 들여다보기(`lookIn`, 한 번에 3곳까지), 쏘기와 정산, 스캔, 빠져나가기 |
| `contracts/test/` | `Blendlings.ts`(규칙), `LiveGame.ts`(웹의 Sepolia 클래스로 한 판, 기록 캐시), `BlendlingsSepolia.ts`(실제 Sepolia용) |
| `web/src/game/` | 규칙과 맵. `engine.ts`(봇전), `kit.ts`(컨트랙트와 같은 규칙), `home.ts`(Sepolia 맵 74구역), `house.ts`(연습 맵 143구역) |
| `web/src/three/` | 3D: `scene.ts`(이동, 조준, 숨기), `house.ts`, `avatar.ts`, `skin.ts`(붓) |
| `web/src/chain/live.ts` | Sepolia 게임 전체(브라우저 전역 없이 순수 로직): 숨기·보기·쏘기·정산, 공개 기록과 캐시, `friendlyError` |
| `web/src/chain/browser.ts`, `fhe.ts`, `wallets.ts` | 지갑 연결, Zama SDK(`@zama-fhe/sdk` 3.9.2), 지갑 찾기 |
| `web/src/chain/rpc.ts`, `peek.ts`, `status.ts` | 공개 노드 예비 경로, 지갑 없이 방 읽기, relayer 상태 |
| `web/src/chain/skinbox.ts` | 붓 그림·방향·크기를 AES-GCM으로 잠그고 여는 코드 |
| `web/src/report.ts`, `web/api/report.js` | 익명 오류 보고(보내는 쪽, 받는 Vercel 함수) |
| `web/src/ui/App.tsx` | 게임 화면의 몸통(3D 방 연결, 숨기·찾기 진행, HUD) |
| `web/src/ui/Title.tsx`, `Wallets.tsx` | 타이틀 화면, 지갑 고르기·폰 안내·가스 안내 |
| `web/src/ui/ScanSheet.tsx`, `ResultSplash.tsx`, `Drawer.tsx`, `Help.tsx`, `bits.tsx` | 지도와 스캔, 결과, 방 서랍, 도움말과 첫 판 안내, 공용 조각(키 표시, 기다림 알약, 조이스틱) |
| `web/src/ui/PaintDock.tsx`, `RoomMap.tsx`, `WaitingRoom.tsx`, `useGame.ts` | 칠하기 창, 지도, 대기실, 두 모드 공용 상태 |
| `web/src/i18n.ts` | 한국어: `L(영어, 한국어)`, 이름은 `tr()`, 진행·오류 문구는 `msg()` |
| `web/scripts/sepolia-round.ts` | 시험 지갑으로 Sepolia에서 실제 판을 돌리고 방을 채우는 스크립트 |

## 8. 게임 설계에서 바꾸면 안 되는 것

- 숨기: 걸을 수 있는 바닥 어디서나 E. 컨트랙트가 채점하는 건 바탕색뿐이에요(다리는 바닥색, 나머지는 뒷배경색).
  잡히는 범위는 바탕색에 따라 1/2/3칸. 붓 그림·미니·방향·포즈는 눈속임용이고 판정에 안 들어가요.
- 찾기: 방(14구역)마다 15씨앗을 내면 그 구역에 숨은 사람만 보여요. 한 판에 물감공 5발. 화면의 "맞았다"는 미리보기이고
  씨앗은 컨트랙트 판정으로 움직여요.
- 타이머는 클라이언트 규칙이에요. 컨트랙트는 비용과 "한 판에 5발"만 강제해요.
- 숫자: 보기 15(`SEEK_COST`), 한 번에 3곳(`MAX_LOOKS`), 숨기 40(`HIDE_STAKE`), 스캔 10, 시작 씨앗 300, 자리 6개, 최소 숨는 시간 120초.
