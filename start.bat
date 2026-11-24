@echo off
REM Blendlings: run the game locally (Windows). Needs Node.js 20 or newer.
cd /d "%~dp0web"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js가 필요해요: https://nodejs.org ^(LTS^) 설치 후 다시 실행하세요.
  pause
  exit /b 1
)
if not exist node_modules call npm install --no-audit --no-fund
echo 브라우저가 자동으로 열려요. 안 열리면 http://localhost:5173 로 들어가세요. 끄려면 Ctrl+C.
call npm run dev -- --open
