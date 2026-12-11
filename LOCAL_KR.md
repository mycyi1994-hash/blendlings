# 내 컴퓨터에서 Blendlings 열기

## 방법 1. 바로 실행 (설치 없음, 가장 쉬움)

받은 `blendlings-local.zip` 압축을 풀고, 그 폴더에서:

- **Node.js가 있으면**: `node serve.mjs` 실행 → 브라우저에서 http://localhost:8080
- **Python이 있으면**: `python3 -m http.server 8080 --directory dist` → http://localhost:8080

`index.html`을 더블클릭해서 여는 건 안 돼요(브라우저가 3D 모델 파일을 막아요). 위처럼 작은 서버로 열어주세요.

## 내 지갑으로 Sepolia에 배포하기 (설치 없이, MetaMask만)

1. zip을 풀고 `start.bat`(윈도우) 또는 `start.command`(맥)를 더블클릭. Node.js나 Python 중 하나가 있으면 열려요.
2. 브라우저 주소창에 **http://localhost:8080/deploy.html**
3. 지갑 목록에서 **쓰는 지갑**(OKX Wallet, MetaMask 등)을 눌러 연결 승인 (네트워크는 Sepolia, 없으면 자동으로 추가를 물어봐요)
4. **Deploy** → MetaMask에서 확인 → 15초쯤 기다리면 컨트랙트 주소가 나와요
5. **Open the game on Sepolia** → 게임이 그 컨트랙트로 열려요. 지갑 목록에서 같은 지갑 선택 → **Claim 300 seeds** → 숨기
6. 찾기는 다른 계정으로: MetaMask에서 Account 2로 바꾸면 페이지가 새로고침돼요 → 연결 → 씨앗 받기 → Seek(확인 1번 + 서명) → 찾아서 맞히기 → Done(확인 2번)
7. 3단계 아래 상자의 두 줄(`VITE_CONTRACT_ADDRESS=…`, `VITE_DEPLOY_BLOCK=…`)을 복사해서 알려주세요. 공개 사이트에 넣을 값이에요(비밀 아님).

## 방법 2. 소스에서 실행 (수정하면서 보고 싶을 때)

1. Node.js 20 이상 설치: https://nodejs.org (LTS)
2. 저장소 받기
   ```bash
   git clone https://github.com/mycyi1994-hash/blendlings.git
   cd blendlings
   ```
3. 실행
   - macOS / Linux: `./start.sh`
   - Windows: `start.bat` 더블클릭
4. 브라우저가 http://localhost:5173 으로 자동으로 열려요. 코드를 고치면 바로 반영돼요.

## 열어보면

- 처음 화면에서 **Play** → 연습 모드(지갑 필요 없음, 봇들과 플레이).
- **🎨 Hide**: 문 앞에서 시작 → 방을 한 번 클릭하면 마우스가 잠김 → WASD로 걷고 Space로 점프, **V**로 1인칭/3인칭 전환
  → 숨고 싶은 바닥에 서서 **E** → 칠하기 창: **Base coat**로 머리·몸통·팔·다리 바탕색(다리는 밟은 바닥, 나머지는 등 뒤 배경),
  **Brush**로 몸에 직접 그리기(굵기 3종, 지우개, Undo), 화살표나 A/D로 방향 돌리기, **Mini**로 작아지기, 포즈 선택 → **Hide here**.
  드래그로 내 몸 주위를 돌려보며 비교할 수 있어요.
- **🎯 Seek**: 누르면 집에 들어가요(처음엔 아무도 안 보여요) → 조준점으로 방을 가리키고 **E**를 누르면 보기 값 15씨앗을 내고 **그 구역에 숨은 캐릭터만** 나타나요(빈 방도 값은 같아요, 왼쪽 위 점 개수 = 지금까지 보인 사람 수) → 찾아서 조준하고 클릭(물감공 한 판에 5발)
  → 맞으면 이름표가 뜸 → **Done**(또는 Enter)으로 정산. 지도(M)에서 구역 2개를 Scan하면 어느 방에 몇 명 있는지 알 수 있어요.
- 마우스 잠금 풀기: **Esc**. 패널 버튼은 마우스가 풀린 상태에서 누르면 돼요.
- 컴퓨터가 느리면 주소 뒤에 `?relaxed` 를 붙이면 시간이 5배.
- 데모 녹화용: `?seed=11` 을 붙이면 매번 같은 방이에요. `&xray` 를 더하면 타이틀 화면에서도 봇이 숨은 위치가 보여요.
- 왼쪽 아래 `Practice / Sepolia` 스위치로 실제 체인 모드로 바꿀 수 있어요(배포 후). 오른쪽 아래 "hiding now"를 누르면 방 현황과 "체인이 보는 화면" 스위치가 나와요.
- 휴대폰: 왼쪽 아래 조이스틱으로 이동, 화면 드래그로 시점, 탭한 곳으로 물감공 던지기, 손가락으로 몸에 붓칠.
