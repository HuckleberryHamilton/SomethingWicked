@echo off
rem Try SomethingWicked on this PC. Double-click me.
rem   Test-Local.cmd --fresh      start with empty test saves
rem   Test-Local.cmd --port 9000  use another port
setlocal
cd /d "%~dp0.."
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed yet.
  echo.
  echo Open a normal Command Prompt or PowerShell and run:
  echo     winget install OpenJS.NodeJS.LTS
  echo then close that window and double-click Test-Local.cmd again.
  echo Or download the LTS installer from https://nodejs.org
  echo.
  pause
  exit /b 1
)
node WINDOWSSERV\ops\local.mjs %*
echo.
pause
