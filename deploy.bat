@echo off
cd /d "%~dp0"
set LOG=deploy-log.txt
set PATH=%PATH%;C:\Program Files\Amazon\AWSCLIV2;%LOCALAPPDATA%\Programs\Amazon\AWSCLIV2
set AWS_REGION=ap-south-1
set AWS_DEFAULT_REGION=ap-south-1
set CDK_DEFAULT_REGION=ap-south-1
echo ==== deploy %date% %time% ==== > %LOG%
echo.
echo  KOHRA KAVACH - DEPLOY. Keep this window open.
echo.

echo [1/5] Checking your AWS login...
aws sts get-caller-identity --query Account --output text > aws-account.tmp 2>nul
set /p ACCT=<aws-account.tmp
del aws-account.tmp >nul 2>&1
if "%ACCT%"=="" goto configure
echo.
echo  This computer is logged in to AWS account: %ACCT%
choice /c YN /m " Is this your hackathon AWS account"
if errorlevel 2 goto configure
goto awsok

:configure
echo.
echo  Paste your AWS keys from your keys CSV (right-click pastes here).
echo  For "Default region name" type ap-south-1. For output format just press Enter.
echo.
aws configure
aws sts get-caller-identity --query Account --output text > aws-account.tmp 2>nul
set /p ACCT=<aws-account.tmp
del aws-account.tmp >nul 2>&1
if "%ACCT%"=="" (
  echo AWS login failed - the keys did not work. >> %LOG%
  echo.
  echo  AWS login did not work. Go back to Claude and type: aws failed
  pause
  exit /b 1
)

:awsok
echo AWS account %ACCT% >> %LOG%
set CDK_DEFAULT_ACCOUNT=%ACCT%

echo.
set SOS_EMAIL=
set /p SOS_EMAIL= Email for crash SOS alerts (press Enter to skip): 
echo [2/5] Installing packages and building the website...
echo --- npm install --- >> %LOG%
call npm install --no-fund --no-audit >> %LOG% 2>&1
echo EXIT npm install %errorlevel% >> %LOG%
echo --- build web --- >> %LOG%
call npm run build:web >> %LOG% 2>&1
echo EXIT build %errorlevel% >> %LOG%

echo [3/5] Preparing AWS (one-time bootstrap, about 2 min)...
echo --- cdk bootstrap --- >> %LOG%
cd infra
call npx cdk bootstrap aws://%ACCT%/ap-south-1 >> ..\%LOG% 2>&1
echo EXIT bootstrap %errorlevel% >> ..\%LOG%

echo [4/5] Deploying the backend (about 5-8 min)...
echo --- cdk deploy --- >> ..\%LOG%
call npm run deploy >> ..\%LOG% 2>&1
echo EXIT deploy %errorlevel% >> ..\%LOG%
cd ..

echo [5/5] Saving and pushing to GitHub...
echo --- git --- >> %LOG%
git add -A >> %LOG% 2>&1
git commit -m "deploy the aws backend and point the site at it" >> %LOG% 2>&1
git push >> %LOG% 2>&1
echo EXIT push %errorlevel% >> %LOG%
echo ==== DONE ==== >> %LOG%
echo.
echo  DONE. Go back to Claude and type done.
timeout /t 30
