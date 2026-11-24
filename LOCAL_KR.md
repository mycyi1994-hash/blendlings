# 내 컴퓨터에서 Blendlings 열기

## 방법 1. 바로 실행 (설치 없음, 가장 쉬움)

받은 `blendlings-local.zip` 압축을 풀고, 그 폴더에서:

- **Node.js가 있으면**: `node serve.mjs` 실행 → 브라우저에서 http://localhost:8080
- **Python이 있으면**: `python3 -m http.server 8080 --directory dist` → http://localhost:8080

`index.html`을 더블클릭해서 여는 건 안 돼요(브라우저가 3D 모델 파일을 막아요). 위처럼 작은 서버로 열어주세요.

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
- **🎨 Hide**: 면 하나 탭 → 슬라이더로 색·밝기 맞추고 무늬 선택 → Hide here.
- **🎯 Seek**: 구역 2개 고르고 Scan → 숫자 보고 5발 조준 → Fire.
- 데모 녹화용: 주소 뒤에 `?seed=11&xray` 를 붙이면 매번 같은 방, 봇이 숨은 위치가 보여요.
- 오른쪽 위 `Practice`를 누르면 Sepolia(실제 체인) 모드인데, 컨트랙트 배포 전이라 지금은 연습 모드만 돼요.

데스크톱: 드래그로 둘러보기 · 휠로 확대 · WASD 이동 · 🚶 Walk 버튼으로 1인칭.
