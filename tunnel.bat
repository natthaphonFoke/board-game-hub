@echo off
cd /d "%~dp0"

set "PORT=3000"
if exist ".env" (
  for /f "usebackq tokens=1,* delims==" %%A in (".env") do (
    if /i "%%A"=="PORT" set "PORT=%%B"
  )
)

echo ==============================================================
echo   Cloudflare Quick Tunnel -^> http://localhost:%PORT%
echo ==============================================================
echo.

where cloudflared >nul 2>nul
if errorlevel 1 goto :no_cloudflared

echo Creating public HTTPS URL on trycloudflare.com...
echo Copy the https://xxxx.trycloudflare.com link below and send to friends!
echo.
cloudflared tunnel --url http://localhost:%PORT%
echo.
pause
exit /b 0

:no_cloudflared
echo [ERROR] cloudflared is not installed on this PC.
echo Install it by running this command in PowerShell or CMD:
echo   winget install Cloudflare.cloudflared
echo Then close and run tunnel.bat again.
echo.
pause
exit /b 1
