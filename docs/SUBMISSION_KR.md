# Blendlings 제출 가이드 (한국어)

마감: **2026-12-14 23:59 AOE = 2026-12-15 20:59 KST**
제출폼(참가자 저장소들이 공통으로 쓰는 주소): https://forms.zama.org/zama-developer-program-mainnet-season-5-confidential-gaming
→ 공식 공지 페이지의 링크와 같은지 직접 확인할 것.

## 게임 한 줄 요약

메챠카멜레온처럼 몸에 색을 칠해서 3D 방에 녹아드는 숨바꼭질. 숨기 120초, 찾기 120초에 물감탄 5발.
숨은 위치, 칠한 색, 쏜 위치는 전부 암호화되고, 위장을 얼마나 잘했는지도 컨트랙트가 암호화된 채로 계산함.

## 이미 된 것

- 컨트랙트 `contracts/contracts/Blendlings.sol`: 테스트 19개 통과(FHEVM mock). Sepolia 연산 한도(HCU) 안인 것도 측정함
  - 숨기 1,290만 / 한도 2,000만
  - 6명에게 5발 판정 1,120만
- 3D 웹게임 `web/`: Three.js 방(숨을 면 64개), 실시간 칠하기 미리보기, 120초 타이머, 물감탄 연출, 잡힌 캐릭터 공개, 모바일 대응
- 연습 모드: 지갑 없이 봇과 플레이. 엔진 테스트 10개 통과(방 데이터와 컨트랙트 상수 일치 검사 포함)
- Sepolia 모드: 지갑 연결, 암호화 입력, 내 정보 복호화, 결과 증명 검증 코드. 웹의 Sepolia 로직(live.ts)을 FHEVM mock에 연결해서 한 판 전체(숨기→부스럭→잡기→공개 복원→빠져나가기)를 자동 테스트로 통과시킴. 실제 relayer·지갑 연결 부분만 미검증
- README(영문, 심사 기준 대응표), 데모 대본, 스크린샷
- 재미 개선: 술래 스캔(구역 2곳의 숨은 수를 암호화된 채 세고 본인만 확인), 슬라이더로 눈대중 칠하기(256색, 벽색이 슬라이더 칸에 딱 맞지 않음), 3단계 단순 UI
- Blender 에셋 파이프라인(전부 스크립트로 재생성 가능): 방 694개 오브젝트·48개 텍스처, 가구 14종, 캐릭터 4종(애니메이션 포함)과 초상화, 무늬 디테일/노멀 맵, 창밖 풍경, 키 아트 3장

## 네가 해야 할 것

1. **별도 공개 저장소로 옮기기.** `blendlings/export-repo.sh ../새폴더` 한 줄이면 새 git 저장소가 만들어짐. 저장소 이름에 "Zama" 금지.
2. **Sepolia 배포.** ETH가 있는 지갑 2개 필요.
   ```bash
   cd contracts
   npx hardhat vars set MNEMONIC
   npx hardhat vars set INFURA_API_KEY
   npx hardhat vars set ETHERSCAN_API_KEY
   npx hardhat deploy --network sepolia
   npx hardhat verify --network sepolia <주소>
   npx hardhat test --network sepolia test/BlendlingsSepolia.ts
   ```
3. **프런트 설정.** `web/.env`에 `VITE_CONTRACT_ADDRESS`, `VITE_DEPLOY_BLOCK`을 넣고 `npm run build`.
4. **실제 지갑으로 한 판.** 브라우저 두 개(지갑 두 개)로 숨기, 찾기, 잡기, 빠져나가기를 해봐. 이건 내가 못 해봤어. 에러가 나면 메시지를 그대로 줘.
5. **Vercel 배포.** Root Directory를 `web`으로 지정하면 `vercel.json` 설정이 자동 적용됨. 환경변수 2개만 넣으면 됨.
6. **방 채워두기.** 심사자가 들어왔을 때 숨은 사람이 있어야 바로 찾기를 할 수 있어. 지갑 몇 개로 미리 숨겨둬.
7. **3분 영상.** 직접 출연하고 직접 목소리로 해야 해(AI 음성 금지). 대본은 `docs/DEMO_SCRIPT.md`.
8. **X 게시물.** @zama 태그와 #ZamaDeveloperProgram을 넣어. 초안은 아래에 있어.
9. **README 채우기.** 맨 위 TODO 4개(데모 URL, 컨트랙트 주소, 영상, X 링크).
10. **제출.** Zama API 키를 신청한 이메일로, 한 번만 할 수 있어(수정 불가).

## X 게시물 초안

> Blendlings 🦎🎨 hide-and-seek where you paint yourself to vanish, and even the chain can't see you.
> 120s to hide anywhere in a 3D room and match your colour, brightness and pattern. Seekers get 5 paint shots.
> Spots, paint and shots are all encrypted; @zama FHEVM scores your camouflage without ever seeing it. Only a catch is revealed, with a proof.
> Play: [URL] · Code: [REPO] · Video: [VIDEO] #ZamaDeveloperProgram

## 남은 리스크

- **Sepolia 모드 실지갑 미검증.** relayer SDK 0.4.5 기준으로 작성했고, 다른 참가작의 동작 패턴을 참고했어.
- **찾기 한 번에 약 30초~1분.** 트랜잭션 2번과 복호화 대기 때문이야. 결과 화면 연출로 기다림을 덮도록 해놨어.
- **타이머는 클라이언트 쪽 규칙.** 컨트랙트는 규칙, 비용, 5발 제한은 강제하지만 시간은 강제하지 않아.
- **면책 문구 확인.** 참가자 공통 문장을 넣었어. 폼에서 지정한 문구와 같은지 확인해.
