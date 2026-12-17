@echo off
cd /d "%~dp0"
set LOG=setup-log.txt
echo ==== Kohra Kavach setup %DATE% %TIME% ==== > %LOG%
echo --- tools --- >> %LOG%
where node git npm aws >> %LOG% 2>&1
node -v >> %LOG% 2>&1
call npm -v >> %LOG% 2>&1
git --version >> %LOG% 2>&1
aws --version >> %LOG% 2>&1
echo --- git init --- >> %LOG%
if not exist .git git init -b main >> %LOG% 2>&1
echo --- npm install --- >> %LOG%
echo Installing packages, this takes a few minutes...
call npm install --no-fund --no-audit >> %LOG% 2>&1
echo EXIT npm install %ERRORLEVEL% >> %LOG%
echo --- npm test --- >> %LOG%
call npm test >> %LOG% 2>&1
echo EXIT npm test %ERRORLEVEL% >> %LOG%
echo --- build web --- >> %LOG%
echo Building the website...
call npm run build:web >> %LOG% 2>&1
echo EXIT build %ERRORLEVEL% >> %LOG%
echo --- aws identity --- >> %LOG%
call aws sts get-caller-identity --query Account --output text >> %LOG% 2>&1
call aws configure get region >> %LOG% 2>&1
echo --- git commit --- >> %LOG%
git add -A >> %LOG% 2>&1
git commit -m "Day 1: core logic, AWS stack, driver HUD, control room" >> %LOG% 2>&1
echo EXIT commit %ERRORLEVEL% >> %LOG%
echo ==== DONE ==== >> %LOG%
echo.
echo Done. Claude will read setup-log.txt. You can close this window.
timeout /t 15
