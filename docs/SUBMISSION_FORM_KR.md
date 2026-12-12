# 제출 양식(2단계)에 넣을 글

양식은 한 번만 낼 수 있고 고칠 수 없어요. 맨 아래 "내기 전에" 4가지를 끝낸 뒤에 내세요.

## 칸별 답

| 칸 | 넣을 것 |
|---|---|
| 프로젝트 이름 | `Blendlings` |
| 설명 | 아래 "설명" 중 하나 |
| 스마트 계약 코드베이스 링크 | `https://github.com/mycyi1994-hash/blendlings` |
| 프런트엔드 코드베이스 링크 | `https://github.com/mycyi1994-hash/blendlings` (같은 저장소라 같은 링크) |
| 데모 웹사이트 | `https://web-brown-pi-3qwqk5kg78.vercel.app/` |
| 비디오 피치 | 직접 찍은 영상을 올린 X 게시물 링크 (또는 YouTube, Loom) |
| X 게시물 링크 | 아래 "X 게시물"을 올린 뒤 그 링크 |
| Zama 피드백 (선택) | 아래 "Zama 피드백" |
| 순위표에 이름 | 직접 고르세요. A는 GitHub와 X 프로필이 공개돼요 |
| 이메일 수신 동의 | 직접 고르세요 (별표가 없어서 선택으로 보여요) |

## 설명

짧은 칸이면 (143자):

```
3D hide-and-seek where you paint yourself to vanish. Your spot and paint stay encrypted onchain; a seeker pays to look into one room at a time.
```

길게 들어가면 (426자):

```
A 3D paint-yourself hide-and-seek on Sepolia. Where you stand, your paint and your pose are stored as ciphertext. A seeker pays the hiders to look into one room: the contract fills in, under FHE, only the hiders standing there, for that seeker's eyes only, then judges five encrypted paint balls blind. Only a catch is made public, with a KMS proof. Solo: the contract hides itself at a spot drawn with onchain FHE randomness.
```

## X 게시물

첫 글 (276자, 영상을 여기에 직접 첨부):

```
Blendlings 🎨 hide-and-seek where you paint yourself to vanish. The chain can't see you. A seeker has to spot you.

Spot and paint stay encrypted. With @zama FHEVM the contract sells the right to look and judges every ball blind.

https://web-brown-pi-3qwqk5kg78.vercel.app/ #ZamaDeveloperProgram
```

답글 (약 270자):

```
How it works:
- hide: spot, paint and pose go onchain as ciphertext
- look: pay the hiders; under FHE the contract shows you only who stands in that room
- seek: 5 encrypted shots, judged blind
- only a catch is revealed, with a KMS proof

Code: https://github.com/mycyi1994-hash/blendlings
```

- `@zama` 태그와 `#ZamaDeveloperProgram`은 첫 글에 이미 들어 있어요. 빼면 안 돼요.
- 영상을 첫 글에 붙이면 그 글 링크 하나를 "비디오 피치"와 "X 게시물 링크" 두 칸에 같이 넣을 수 있어요. 이건 양식 안내문을 읽은 제 해석이에요. 불안하면 같은 영상을 YouTube에도 올려서 비디오 칸에는 YouTube 링크를 넣으세요.

## 영상 (최대 3분)

- 본인이 직접 말해야 해요. AI 영상이나 AI 음성은 심사에서 빠져요.
- X, YouTube, Loom 말고 다른 곳에 올리면 심사에서 빠져요.
- 대본은 저장소의 `docs/DEMO_SCRIPT.md`에 있어요.

## Zama 피드백 (선택 칸)

이번 작업에서 실제로 겪은 것만 적었어요. 읽어 보고 본인 생각과 다른 줄은 지우세요.

```
What worked well: the Hardhat template with the FHEVM mock let us test whole rounds (hide, look, seek, public decrypt, settle) without the network. Per-address ACL made the core idea possible: the contract writes a private copy of a room that only the paying seeker can decrypt. decryptPublicValues returning a proof that FHE.checkSignatures accepts made settlement simple. The public testnet relayer worked without a key.

What was confusing: the program page links the new Zama SDK (@zama-fhe/sdk), while the Hardhat template still depends on @zama-fhe/relayer-sdk, which npm marks as deprecated. We moved the browser to the new SDK two days before the deadline. Its README covers tokens only; for a custom game contract we had to read the type definitions to find sdk.encrypt, sdk.permits.grantPermit and sdk.decryption.decryptValues. A short "custom contract" guide would have saved hours.

What we missed: (1) Making an input proof takes about 7.5 seconds in the browser on one thread, and threads need cross-origin isolation headers that we did not dare to enable next to wallet extensions; a tested header recipe would help. (2) With Vite's dev server the bundled encrypt worker did not start, so we serve encrypt.worker.js ourselves (offloadWorker); a Vite note in the docs would help. (3) Looking up a public table with an encrypted index costs a tree of FHE.select (128 entries is about 7M HCU for us); a native encrypted-index lookup would open up bigger maps. (4) FHE.randEuint8 (used for the solo room's hiding spot) worked first time on the mock; an upper bound that is not a power of two would save the modulo step.
```

한국어 요지: 잘 된 점(Hardhat 템플릿과 mock, 주소별 복호화 권한, 공개 복호화 증명, 키 없이 되는 테스트넷 릴레이어), 헷갈린 점(안내는 새 SDK인데 템플릿은 사용 중단된 옛 SDK, 새 SDK 문서가 토큰 위주), 아쉬운 점(브라우저 증명 생성 약 7.5초와 스레드 헤더, Vite에서 워커, 암호화된 번호로 표 찾기 비용). 난수는 안 써서 의견 없음.

## 내기 전에 (순서대로)

1. ~~Sepolia에서 실제 판~~ 완료(2026-12-12): 시험 지갑 10개로 네 판, 거래 33건. 브라우저에서 지갑 팝업을 눌러 하는 한 판은 아직 사람이 안 해 봤어요(권장).
2. ~~방 채워 두기~~ 완료(2026-12-12): 4명이 숨어 있어요. 심사 기간에 비면 방 지킴이(`docs/HANDOFF_KR.md` 4장)로 다시 채워요.
3. 영상과 X 글을 올리고 두 링크를 Claude에게 주기. README의 `TODO` 두 줄을 채워서 올려요.
4. ~~Etherscan에서 컨트랙트 소스 검증~~ 완료(2026-12-12): Etherscan에 "Exact Match"로 떠요.

마감: 2026-12-14 23:59 AOE = 한국 시간 2026-12-15 20:59.
