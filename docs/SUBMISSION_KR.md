# Blendlings 제출 가이드 (한국어)

마감: **2026-12-14 23:59 AOE = 2026-12-15 20:59 KST**
제출폼(참가자 저장소들이 공통으로 쓰는 주소): https://forms.zama.org/zama-developer-program-mainnet-season-5-confidential-gaming
→ 공식 공지 페이지의 링크와 같은지 꼭 직접 확인하세요.

## 이미 된 것

- 컨트랙트 `contracts/contracts/Blendlings.sol` + 테스트 18개 통과 (FHEVM mock)
- Sepolia 실전 한 판 테스트 스크립트 `contracts/test/BlendlingsSepolia.ts` (아직 실행 안 함)
- 웹 프런트엔드: 지갑 없이 되는 연습 모드(봇) + Sepolia 모드
- 연습 엔진 테스트 6개 통과, 브라우저에서 플레이·모바일 화면 확인
- README(영문, 심사 기준 대응표 포함), 면책 문구(앱 하단 + README)

## 네가 해야 할 것 (순서대로)

1. **별도 저장소로 옮기기.** 지금은 TWITTER 저장소의 `blendlings/` 폴더에 있어. 새 공개 저장소(이름에 "Zama" 넣지 말 것)를 만들고 이 폴더 내용을 옮겨.
2. **배포 지갑 준비.** Sepolia ETH가 있는 지갑 2개(index 0, 1). 니모닉과 Infura 키 등록:
   ```bash
   cd contracts
   npx hardhat vars set MNEMONIC
   npx hardhat vars set INFURA_API_KEY
   npx hardhat vars set ETHERSCAN_API_KEY
   npx hardhat deploy --network sepolia
   npx hardhat verify --network sepolia <주소>
   npx hardhat test --network sepolia test/BlendlingsSepolia.ts
   ```
   마지막 테스트가 통과하면 "Sepolia에서 한 판 끝까지" 증거가 생겨. 출력되는 tx 해시를 README에 붙여.
3. **프런트 설정.** `web/.env`에 `VITE_CONTRACT_ADDRESS`, `VITE_DEPLOY_BLOCK` 넣고 `npm run build`.
4. **지갑으로 직접 테스트.** Sepolia 모드는 내가 실제 지갑으로 돌려보지 못했어. 브라우저 두 개(지갑 두 개)로 숨기 → 찾기 → 잡기 → 빠져나가기를 꼭 해보고, 막히면 에러 메시지를 나한테 줘.
5. **호스팅.** Vercel에 `web` 폴더를 올려 (Build: `npm run build`, Output: `dist`, 환경변수 2개).
6. **가든 채우기.** 심사자가 들어왔을 때 숨은 Blendling이 있어야 바로 찾기를 할 수 있어. 지갑 몇 개로 미리 숨겨둬.
7. **영상 3분** (직접 출연·직접 목소리. AI 음성 금지). 대본: `docs/DEMO_SCRIPT.md`
8. **X 게시물**: @zama 태그 + #ZamaDeveloperProgram. 초안은 아래.
9. README 맨 위 TODO 4개(데모 URL, 컨트랙트 주소, 영상, X 링크) 채우기.
10. 제출폼: Zama API 키 신청 때 쓴 이메일로, 한 번만(수정 불가).

## X 게시물 초안

> Blendlings 🦎 hide-and-seek where even the chain can't see you.
> Hatch a chameleon with a secret random skin, hide it in a shared garden, and earn every time someone searches and misses. Seekers search tiles they can't see into; only a catch is revealed, with a proof.
> Built with @zama FHEVM on Sepolia. #ZamaDeveloperProgram
> Play: [URL] · Code: [REPO] · Video: [VIDEO]

## 남은 리스크

- Sepolia 모드는 실지갑 미검증 (relayer SDK 0.4.5 기준으로 작성, 다른 참가작의 동작 코드 패턴을 참고함)
- 실제 Sepolia에서 한 번 찾기 = 트랜잭션 2번(찾기 + 결과 확정) + 복호화 대기. 수십 초 걸릴 수 있음
- 면책 문구는 참가자들이 공통으로 쓰는 문장을 넣었어. 폼에서 지정한 정확한 문구와 같은지 확인
