@echo off
title KaraokeAI
cd /d "%~dp0"

echo.
echo  ===========================================
echo   KaraokeAI - AI-Powered Karaoke System
echo  ===========================================
echo.

rem npm workspaces hoist every package into the root node_modules
if not exist "node_modules" (
  echo [SETUP] First run - installing dependencies. This takes a while...
  node scripts\setup.js
  if errorlevel 1 goto :failed
)

rem Use the virtualenv from scripts\setup.js; older installs used the system Python
set "PY=python"
if exist "ai-services\.venv\Scripts\python.exe" set "PY=ai-services\.venv\Scripts\python.exe"

rem The melody reference needs torchcrepe; install it once if it is missing
"%PY%" -c "import torchcrepe" 2>nul || (
  echo [SETUP] Installing torchcrepe for the melody reference...
  "%PY%" -m pip install --quiet torchcrepe
)

rem YouTube breaks yt-dlp every few weeks; a current copy is the usual fix.
rem Quiet and harmless without internet.
"%PY%" -m pip install --quiet --upgrade yt-dlp 2>nul

rem electron\renderer is the compiled frontend the backend serves
if not exist "electron\renderer\index.html" (
  echo [BUILD] Compiling the app...
  call npm run build
  if errorlevel 1 goto :failed
)

echo Starting KaraokeAI...
echo The window opens once the backend is ready - the first run also downloads
echo the AI models, so give it a few minutes.
echo.

cd electron
call npm start
cd ..

echo.
echo KaraokeAI closed. Logs: %USERPROFILE%\.karaoke-ai\logs
pause
exit /b 0

:failed
echo.
echo Setup failed. See the messages above.
pause
exit /b 1
