@echo off
chcp 65001 >nul
title CHODEUNG US - 온라인 서버
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [안내] 온라인 서버를 실행하려면 Node.js LTS가 필요합니다.
  echo 공식 설치 파일을 엽니다. 설치가 끝나면 이 파일을 다시 실행하세요.
  start "" "https://nodejs.org/dist/v26.14.0/node-v26.14.0-x64.msi"
  pause
  exit /b 1
)

if not exist "server.js" (
  echo [오류] server.js를 찾을 수 없습니다.
  echo CHODEUNG-US 프로젝트 압축을 푼 폴더 안에서 실행하세요.
  pause
  exit /b 1
)

if not exist "node_modules\ws\package.json" (
  echo [1/2] 온라인 서버 구성 요소를 설치합니다. 처음 한 번만 진행됩니다.
  call npm install --omit=dev
  if errorlevel 1 (
    echo [오류] 설치에 실패했습니다. 인터넷 연결을 확인하세요.
    pause
    exit /b 1
  )
)

echo [2/2] CHODEUNG US 온라인 서버를 시작합니다.
echo 이 창을 닫으면 서버가 종료됩니다.
echo 방장 PC: http://localhost:3000
echo.
call npm start
echo.
echo 서버가 종료되었습니다.
pause
