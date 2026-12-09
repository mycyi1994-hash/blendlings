# 내 컴퓨터에서 Blendlings 열기

## 방법 1. 바로 실행 (설치 없음, 가장 쉬움)

받은 `blendlings-local.zip` 압축을 풀고, 그 폴더에서:

- **Node.js가 있으면**: `node serve.mjs` 실행 → 브라우저에서 http://localhost:8080
- **Python이 있으면**: `python3 -m http.server 8080 --directory dist` → http://localhost:8080

`index.html`을 더블클릭해서 여는 건 안 돼요(브라우저가 3D 모델 파일을 막아요). 위처럼 작은 서버로 열어주세요.

## 내 지갑으로 Sepolia에 배포하기 (설치 없이, MetaMask만)

1. zip을 풀고 `start.bat`(윈도우) 또는 `start.command`(맥)를 더블클릭. Node.js나 Python 중 하나가 있으면 열려요.
2. 브라우저 주소창에 **http://localhost:8080/deploy.html**
3. **Connect wallet** → MetaMask에서 연결 승인 (네트워크는 Sepolia)
4. **Deploy** → MetaMask에서 확인 → 15초쯤 기다리면 컨트랙트 주소가 나와요
5. **Open the game on Sepolia** → 게임이 그 컨트랙트로 열려요. **Connect wallet** → **Claim 300 seeds** → 숨기
6. 찾기는 다른 계정으로: MetaMask에서 Account 2로 바꾸면 페이지가 새로고침돼요 → 연결 → 씨앗 받기 → 스캔·던지기·발사
7. 3단계 아래 상자의 두 줄(`VITE_CONTRACT_ADDRESS=…`, `VITE_DEPLOY_BLOCK=…`)을 복사해서 알려주세요. 공개 사이트에 넣을 값이에요(비밀 아님).

## 방법 2. 소스에서 실행 (수정하면서 보고 싶을 때)

1. Node.js 20 이상 설치: https://nodejs.org (LTS)
2. 저장소 받기
   ```bash
   git clone https://github.com/mycyi1994-hash/TWITTER.git
   cd TWITTER
   git checkout claude/sharp-dirac-5x56cr
   ```
3. 실행
   - macOS / Linux: `./blendlings/start.sh`
   - Windows: `blendlings\start.bat` 더블클릭
4. 브라우저가 http://localhost:5173 으로 자동으로 열려요. 코드를 고치면 바로 반영돼요.

## 열어보면

- 처음 화면에서 **Play** → 연습 모드(지갑 필요 없음, 봇들과 플레이).
- **🎨 Hide**: 문 앞에서 1인칭으로 시작 → 방을 한 번 클릭하면 마우스가 잠김 → WASD로 걷고 Space로 점프, **V**로 1인칭/3인칭 전환
  → 숨을 면을 조준하고 클릭하면 그 면에 달라붙음 → 오른쪽 패널에서 머리·몸통·팔·다리를 각각 슬라이더로 칠하고(다리는 밟은 면, 나머지는 등 뒤 배경)
  포즈 선택 → **Hide here**. 달라붙은 뒤에는 드래그로 내 몸 주위를 돌려보며 비교할 수 있고, Space로 내려옴.
- **🎯 Seek**: 구역 2개 고르고 Scan → 걸어다니며 클릭해서 물감공 던지기(최대 5개, E로 가구 위에 올라가기) → **Fire**(또는 Enter).
- 마우스 잠금 풀기: **Esc**. 패널 버튼은 마우스가 풀린 상태에서 누르면 돼요.
- 컴퓨터가 느리면 주소 뒤에 `?relaxed` 를 붙이면 시간이 5배.
- 데모 녹화용: `?seed=11&xray` 를 붙이면 매번 같은 방, 봇이 숨은 위치가 보여요.
- 왼쪽 아래 `Practice / Sepolia` 스위치로 실제 체인 모드로 바꿀 수 있어요(배포 후). 오른쪽 아래 "hiding now"를 누르면 방 현황과 "체인이 보는 화면" 스위치가 나와요.
- 휴대폰: 왼쪽 아래 조이스틱으로 이동, 화면 드래그로 시점, 탭으로 달라붙기/던지기.
