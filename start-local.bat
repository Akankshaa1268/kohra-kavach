@echo off
cd /d "%~dp0"
echo.
echo  KOHRA KAVACH - local mode
echo  [1/3] Stopping an older relay if one is running...
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":8787 " ^| findstr LISTENING') do taskkill /PID %%p /F >nul 2>&1
echo  [2/3] Building the website (about 1 min)...
call npm run build:web > local-log.txt 2>&1
if errorlevel 1 (
  echo  Build failed - go back to Claude and type: build failed
  pause
  exit /b 1
)
git add -A >> local-log.txt 2>&1
git commit -m "Local mode: relay serves the site, map fix" >> local-log.txt 2>&1
git push >> local-log.txt 2>&1
echo  [3/3] Starting the relay (keep the new window open)...
start "Kohra Kavach relay" cmd /k npm run local
timeout /t 4 /nobreak >nul
start "" http://localhost:8787/control/
timeout /t 2 /nobreak >nul
start "" http://localhost:8787/drive/
echo.
echo  Opened the Control Room and a Driver tab.
echo  Test: Driver tab - pick Car - Demo drive.
echo        Open one more tab: localhost:8787/drive/ - pick Truck - start 20 s later.
echo        In the FIRST tab press Hard brake - the second tab should flash and speak.
echo.
timeout /t 60
