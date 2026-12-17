@echo off
cd /d "%~dp0"
set LOG=step2-log.txt
echo Kohra Kavach step 2 - working, do not close this window...
echo ==== step 2 %date% %time% ==== > %LOG%
echo --- npm install --- >> %LOG%
call npm install --no-fund --no-audit >> %LOG% 2>&1
echo EXIT npm install %errorlevel% >> %LOG%
echo Building website...
echo --- build web --- >> %LOG%
call npm run build:web >> %LOG% 2>&1
echo EXIT build %errorlevel% >> %LOG%
echo --- git commit --- >> %LOG%
git add -A >> %LOG% 2>&1
git commit -m "Fix browser build: fetch Cognito guest credentials directly" >> %LOG% 2>&1
git remote get-url origin >nul 2>&1 || git remote add origin https://github.com/Akankshaa1268/kohra-kavach.git
echo Pushing to GitHub - if a GitHub sign-in window pops up, sign in there.
echo --- git push --- >> %LOG%
git push -u origin main >> %LOG% 2>&1
echo EXIT push %errorlevel% >> %LOG%
echo --- aws cli --- >> %LOG%
where aws >> %LOG% 2>&1
if errorlevel 1 (
  echo Installing AWS CLI - click Yes if Windows asks for permission.
  winget install -e --id Amazon.AWSCLI --accept-source-agreements --accept-package-agreements >> %LOG% 2>&1
  echo EXIT aws install %errorlevel% >> %LOG%
)
echo ==== DONE ==== >> %LOG%
echo.
echo DONE. Go back to Claude and type done.
timeout /t 20
