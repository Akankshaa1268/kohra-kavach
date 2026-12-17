@echo off
cd /d "%~dp0"
echo.
echo  KOHRA KAVACH - local mode
echo  [1/4] Stopping an older relay if one is running...
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":8787 " ^| findstr LISTENING') do taskkill /PID %%p /F >nul 2>&1
echo  [2/4] Building the website (about 1 min)...
call npm install --no-fund --no-audit > local-log.txt 2>&1
call npm run build:web >> local-log.txt 2>&1
if errorlevel 1 (
  echo  Build failed - go back to Claude and type: build failed
  pause
  exit /b 1
)
echo  [3/4] Saving to GitHub...
if exist untrack.txt (
  for /f %%f in (untrack.txt) do git rm --cached -q %%f >> local-log.txt 2>&1
  del untrack.txt
)
git add -A >> local-log.txt 2>&1
if exist commit-msg.txt (
  git commit -F commit-msg.txt >> local-log.txt 2>&1
  del commit-msg.txt
)
if exist reword.sed (
  set FILTER_BRANCH_SQUELCH_WARNING=1
  git filter-branch -f --msg-filter "sed -f '%CD:\=/%/reword.sed'" -- main >> local-log.txt 2>&1
  git update-ref -d refs/original/refs/heads/main >> local-log.txt 2>&1
  del reword.sed
  git push --force-with-lease origin main >> local-log.txt 2>&1
) else (
  git push >> local-log.txt 2>&1
)
git log --format="%%h %%an %%s" -8 >> local-log.txt 2>&1
echo  [4/4] Starting the relay (keep the new window open)...
start "Kohra Kavach relay" cmd /k npm run local
timeout /t 4 /nobreak >nul
start "" http://localhost:8787/control/
timeout /t 2 /nobreak >nul
start "" http://localhost:8787/drive/
echo.
echo  Control Room: press Start traffic, then Trigger incident.
echo  Driver tab: Demo drive. Try Hard brake, or Simulate crash.
echo.
timeout /t 30
