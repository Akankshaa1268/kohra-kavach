@echo off
cd /d "%~dp0"
echo.
echo  KOHRA KAVACH - local mode
echo  Saving latest code to GitHub...
git add -A > local-log.txt 2>&1
git commit -m "Local mode: laptop relay stands in for IoT Core + Lambdas" >> local-log.txt 2>&1
git push >> local-log.txt 2>&1
echo  Starting the relay and the website (two new windows - keep them open)...
start "Kohra Kavach relay" cmd /k npm run local
start "Kohra Kavach website" cmd /k npm run dev
echo  Waiting for the website to start...
timeout /t 25 /nobreak >nul
start "" http://localhost:3000/control
timeout /t 3 /nobreak >nul
start "" http://localhost:3000/drive
echo.
echo  Opened the Control Room and a Driver tab in your browser.
echo  Test: in the Driver tab pick Car, start Demo drive.
echo        Open one more Driver tab (localhost:3000/drive), pick Truck, start 20 seconds later.
echo        In the FIRST tab press Hard brake - the second tab should flash and speak.
echo.
timeout /t 60
