@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 22.12+ or 24 LTS to run this server.
  goto failed
)
if not exist node_modules (
  call npm ci
  if errorlevel 1 goto failed
)
echo Starting the local backend for a TOY HTTPS reverse proxy.
echo This does not expose your PC to the Internet.
call npm run toy:host
if errorlevel 1 goto failed
exit /b 0
:failed
echo See docs\toy-online.md for setup and connection checks.
pause
exit /b 1
