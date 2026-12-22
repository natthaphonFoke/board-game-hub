@echo off
cd /d "%~dp0"

echo ==============================================================
echo   Board Game Hub - I'm the Boss! + SKULL - Self-Host Launcher
echo ==============================================================
echo.

where node >nul 2>nul
if errorlevel 1 goto :no_node

if exist "node_modules" goto :run_server
echo Installing dependencies for the first time...
call npm install
if errorlevel 1 goto :npm_failed

:run_server
echo.
echo Starting Board Game Hub server...
echo Open in browser: http://localhost:3000/host
echo To share online via Cloudflare Tunnel, double-click tunnel.bat
echo.
node server.js
echo.
echo Server stopped.
pause
exit /b 0

:no_node
echo [ERROR] Node.js was not found on this PC.
echo Please install Node.js LTS v20 or v22 from: https://nodejs.org
echo After installing, close and re-open start.bat.
echo.
pause
exit /b 1

:npm_failed
echo.
echo [ERROR] npm install failed. Please check the error message above.
echo.
pause
exit /b 1
