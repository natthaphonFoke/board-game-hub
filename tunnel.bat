@echo off
chcp 65001 >nul
cd /d "%~dp0"

set PORT=3000
if exist ".env" (
  for /f "usebackq tokens=1,* delims==" %%A in (".env") do (
    if /i "%%A"=="PORT" set PORT=%%B
  )
)

echo ==============================================================
echo   Cloudflare Quick Tunnel -> http://localhost:%PORT%
echo ==============================================================

where cloudflared >nul 2>nul
if %ERRORLEVEL% neq 0 (
  echo [ERROR] ยังไม่ได้ติดตั้ง cloudflared
  echo ติดตั้งง่ายๆ ด้วยคำสั่งใน PowerShell / CMD:
  echo   winget install Cloudflare.cloudflared
  echo จากนั้นปิด-เปิดหน้าต่างใหม่แล้วรัน tunnel.bat อีกครั้งครับ
  pause
  exit /b 1
)

echo กำลังสร้างลิงก์ HTTPS สาธารณะ (https://xxxx.trycloudflare.com)...
echo คัดลอกลิงก์ที่ขึ้นด้านล่างส่งให้เพื่อนได้เลยครับ!
echo.
cloudflared tunnel --url http://localhost:%PORT%
pause
