# Blendlings 제출 가이드 (한국어)

마감: **2026-12-14 23:59 AOE = 2026-12-15 20:59 KST**
제출폼(참가자 저장소들이 공통으로 쓰는 주소): https://forms.zama.org/zama-developer-program-mainnet-season-5-confidential-gaming
→ 공식 공지 페이지의 링크와 같은지 직접 확인할 것.

## 게임 한 줄 요약

눈코입 없는 매끈하고 통통한 마네킹(Blendling)이 되어 1인칭/3인칭(V키)으로 집과 마당을 걸어다니다가(벽 타기 가능), **서 있는 그 자리에서
E 한 번**으로 숨는 숨바꼭질. 정해진 숨을 자리나 가구와의 상호작용은 없음: 바닥·러그·매트·길·잔디 등 걸어 다니는 바닥 어디든 숨을 수 있고,
가구와 소품은 전부 장식(올라가지도, 그 위에 숨지도 못함). 숨으면 머리·몸통·팔·다리를 부위별로 칠하고(다리는 밟은 바닥, 나머지는 등 뒤 배경과 맞춤) 포즈 카드 6개 중 하나를 고름.
칠을 잘할수록 "잡히는 네모(catch box)"가 작아짐: 엉망 3.5m → 보통 2.5m → 완벽 1.5m. 숨기 120초, 찾기 120초에 물감공 5발.
숨은 위치(0.5m 격자), 부위별 색, 포즈, 던진 위치는 전부 암호화되고, 위장 점수와 네모 크기도 컨트랙트가 암호화된 채로 계산함. 포즈는 보이기만 하고 판정에 안 들어감.

## 이미 된 것

- 컨트랙트 v3 `contracts/contracts/Blendlings.sol`: 테스트 27개 + 웹 Sepolia 로직 테스트 3개 통과(FHEVM mock). Sepolia 연산 한도(HCU) 안인 것도 측정함
  - 숨기 1,474만 / 한도 2,000만 (깊이 192만 / 한도 500만)
  - 6명에게 5발 판정 1,400만(깊이 47만), 구역 스캔 29만
  - v3에서 바뀐 것: "자리 번호"로 숨던 방식 → **서 있는 위치(x, z 격자 좌표 + 바닥 구역 번호)**로 숨음. 공이 숨은 사람의 네모 안에 떨어지면 잡힘. 같은 8m 칸에 떨어지면 "부스럭"(술래만 앎). 숨고 2분이 지나야 빠져나갈 수 있음
  - 왜 Sepolia는 집과 마당만인가: 구역 번호는 7비트 암호 번호로 공개 표(128칸)를 찾음. 구역 N개면 선택 연산 N−1번(각 55k HCU), 128칸이면 700만. 집·지하실·마당은 74칸을 씀(나머지 칸은 비어 있어 아무도 그 안에 있을 수 없음). 연습 맵의 길·공원·이웃집까지 넣으면 143개라 7비트를 넘음
  - 구역 밖 좌표를 주장하면 위장 점수 최악 + 네모가 맵 전체가 됨(어떤 공에도 잡힘)
- 3D 웹게임 `web/`: Sepolia는 집·지하실·마당(바닥 구역 74개, 14구역), 연습은 이웃집·수영장·길·지하도·공원까지(143개, 22구역). 1인칭/3인칭 이동(WASD·마우스·점프·벽 타기·V, 가구 위로는 못 올라감), 서 있는 곳에서 숨기(E), 부위별 칠하기와 포즈 카드, 물감공 던지기(조준점에 흰 네모 = 확실히 잡는 범위, 빨간 네모 = 엉망으로 칠한 사람까지 잡는 범위), 120초 타이머, 잡힌 캐릭터 공개(포즈 그대로 튀어나와 손 흔듦), 모바일 조이스틱과 한 화면에 다 들어오는 칠하기 창
- 소품 약 150개(책, 장난감, 공구, 화분, 정원 잡동사니 등)는 전부 장식: 막지도, 공을 받지도, 숨을 곳을 바꾸지도 않음
- 위장 표현: 캐릭터는 눈코입 없는 매끈한 무광. 숨으면 몸이 그 자리의 빛을 그대로 받아서 제대로 칠하면 진짜 사라져 보임. 보이는 효과일 뿐 판정과는 무관
- 연습 모드: 지갑 없이 봇과 플레이. 웹 테스트 26개 통과(규칙 11개, Sepolia 맵 8개, 연습 맵 7개: 맵과 컨트랙트 상수 일치, 걸을 수 있는 곳 아래엔 항상 숨을 바닥이 있는지, 모든 구역에 올라설 수 있는지, 밸런스)
- Sepolia 모드: 지갑 연결, 암호화 입력, 내 정보 복호화, 결과 증명 검증 코드. 접속 시 컨트랙트의 맵 표가 웹과 같은지 확인(다르면 안내). 웹의 Sepolia 로직(live.ts)을 FHEVM mock에 연결해서 한 판 전체(숨기→부스럭→잡기→공개 복원→빠져나가기)를 자동 테스트로 통과시킴. 실제 relayer·지갑 연결 부분만 미검증
- README(영문, 심사 기준 대응표), 데모 대본, v3 스크린샷
- 술래 스캔(구역 2곳의 숨은 수를 암호화된 채 세고 본인만 확인, 둘 다 비면 10씨앗으로 2곳 더), 슬라이더로 눈대중 칠하기(256색, 바닥색이 슬라이더 칸에 딱 맞지 않음), 스포이드(Pick: 화면에 보이는 색 그대로, 빛·그늘 포함, 가장 가까운 물감으로)
- Blender 에셋: 눈코입 없는 매끈한 무광 마네킹(리깅, 걷기·손흔들기·포즈 6종)과 포즈 썸네일, 무늬 디테일/노멀 맵

## 네가 해야 할 것

1. ~~별도 공개 저장소로 옮기기~~ 완료: https://github.com/mycyi1994-hash/blendlings (Vercel은 이 저장소, Root Directory `web`)
2. **Sepolia 다시 배포(v3).** 예전 v1·v2 주소는 새 웹과 안 맞아(웹이 접속할 때 맵 표를 비교해서 다르면 알려줘). 게임의 `deploy.html` 페이지에서 지갑으로 버튼 한 번 누르면 돼(`LOCAL_KR.md` 참고). 나온 주소와 블록 번호를 알려주면 README에 넣을게. 소스 검증은 아래 "Etherscan 소스 검증" 참고.
   아래는 Hardhat으로 하는 방법. 테스트하려면 지갑 계정 2개 필요.
   ```bash
   cd contracts
   npx hardhat vars set MNEMONIC
   npx hardhat vars set INFURA_API_KEY
   npx hardhat vars set ETHERSCAN_API_KEY
   npx hardhat deploy --network sepolia
   npx hardhat verify --network sepolia <주소>
   npx hardhat test --network sepolia test/BlendlingsSepolia.ts
   ```
3. **프런트 연결.** 배포가 끝나면 deploy 페이지의 Play 버튼(`?contract=` 링크)으로 바로 새 컨트랙트에서 플레이할 수 있어. 모두에게 적용하려면 주소와 블록 번호를 알려줘. 내가 `web/.env.production`에 넣고 올리면 Vercel이 다시 빌드해. 지금은 그 칸을 비워 둬서 Sepolia 모드가 "No contract yet"을 보여줘(예전 v1 주소는 새 웹과 안 맞아서 뺐어).
4. **실제 지갑으로 한 판.** 브라우저 두 개(지갑 두 개)로 숨기, 찾기, 잡기, 빠져나가기를 해봐. 빠져나가기는 숨고 2분 뒤부터 돼. 이건 내가 못 해봤어. 에러가 나면 메시지를 그대로 줘.
5. **Vercel 배포.** Root Directory를 `web`으로 지정하면 `vercel.json` 설정이 자동 적용됨. 주소는 3번처럼 `.env.production`으로 들어가니 환경변수는 따로 안 넣어도 돼(Vercel에 넣으면 그 값이 우선).
6. **방 채워두기.** 자기 자신은 찾을 수 없어서, 심사자가 지갑 하나로 들어왔을 때 숨은 사람이 없으면 한 판을 못 끝내. 제출 직전에 다른 지갑 3~4개로 숨겨 두고, 잡혀서 비면 가끔 다시 채워줘(자리 6개, 기한 없음).
7. **3분 영상.** 직접 출연하고 직접 목소리로 해야 해(AI 음성 금지). 대본은 `docs/DEMO_SCRIPT.md`.
8. **X 게시물.** @zama 태그와 #ZamaDeveloperProgram을 넣어. 초안은 아래에 있어.
9. **README 채우기.** 맨 위 TODO 4개(데모 URL, 컨트랙트 주소, 영상, X 링크).
10. **제출.** 공식 폼 https://forms.zama.org/zama-developer-program-mainnet-season-5-confidential-gaming 에서, Zama API 키를 신청한 이메일로. 한 번만 할 수 있어(수정 불가). 마감 12월 14일 23:59 AOE = 한국 시간 12월 15일 20:59.

## X 게시물 초안

본문(링크 1개를 23자로 계산해 278자, 280자 이내). 영상은 X에 직접 첨부하는 게 가장 잘 보여.

> Blendlings 🎨 hide-and-seek where you paint yourself to vanish, and even the chain can't see you.
>
> Where you stand, your paint and pose stay encrypted: @zama FHEVM scores your camouflage and checks every paint ball blind. Only a catch is revealed.
>
> [게임 URL] #ZamaDeveloperProgram

답글(264자):

> Walk a 3D house as a tiny mannequin, climb anything, hide wherever you stand and paint head, torso, arms and legs by eye. Seekers scan two areas privately, then throw 5 paint balls. Live on Sepolia, practice with bots, no wallet needed.
>
> Code: [저장소 URL]

## 남은 리스크

- **Sepolia 모드 실지갑 미검증.** relayer SDK 0.4.5 기준으로 작성했고, 다른 참가작의 동작 패턴을 참고했어.
- **포인터 잠금.** 데스크톱에서 방을 한 번 클릭하면 마우스가 잠기고 Esc로 풀려. 잠금이 막힌 환경이면 자동으로 드래그 시점 + 클릭 조작으로 바뀜.
- **찾기 한 번에 약 30초~1분.** 트랜잭션 2번과 복호화 대기 때문이야. 결과 화면 연출로 기다림을 덮도록 해놨어.
- **타이머는 클라이언트 쪽 규칙.** 컨트랙트는 규칙, 비용, 5발 제한은 강제하지만 시간은 강제하지 않아.
- **면책 문구 확인.** 참가자 공통 문장을 넣었어. 폼에서 지정한 문구와 같은지 확인해.

## Etherscan 소스 검증 (2분, 선택이지만 추천)

1. https://sepolia.etherscan.io/address/<새 v3 주소>#code → **Verify and Publish**
2. Compiler Type: **Solidity (Standard-Json-Input)**, Compiler Version: **v0.8.27+commit.40a35a09**, License: **BSD-3-Clause-Clear**
3. 파일 올리기: 저장소의 `contracts/verify-standard-input.json` (deploy.html이 배포하는 v3 바이트코드를 만든 컴파일 입력 그대로)
4. Constructor arguments는 비워두고 Verify. 성공하면 Contract 탭에 초록 체크가 생겨요.
