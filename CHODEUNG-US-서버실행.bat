@echo off
setlocal
title CHODEUNG-US Online Server
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is required to run the online server.
  echo Opening the official Node.js download page...
  start "" "https://nodejs.org/en/download"
  echo Install the Windows LTS version, then run this file again.
  pause
  exit /b 1
)

if not exist "server.js" (
  echo ERROR: server.js was not found.
  echo Extract the complete CHODEUNG-US ZIP before running this file.
  pause
  exit /b 1
)

if not exist "node_modules\ws\package.json" (
  echo Installing server dependencies. This may take a moment...
  call npm install --omit=dev
  if errorlevel 1 (
    echo ERROR: Dependency installation failed.
    echo Check your internet connection and try again.
    pause
    exit /b 1
  )
)

echo Starting CHODEUNG-US online server...
echo Keep this window open while playing.
echo Host address: http://localhost:3000
echo.
call npm start
echo.
echo The server has stopped.
pause
