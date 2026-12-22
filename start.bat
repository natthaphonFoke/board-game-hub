@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ==============================================================
echo   Board Game Hub (I'm the Boss! + SKULL) - Self-Host Launcher
echo ==============================================================

where node >nul 2>nul
if %ERRORLEVEL% neq 0 (
  echo [ERROR] ไม่พบ Node.js ในเครื่อง
  echo กรุณาติดตั้ง Node.js LTS (v20 หรือ v22) จาก https://nodejs.org
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo กำลังติดตั้ง dependencies ครั้งแรก...
  call npm install
  if %ERRORLEVEL% neq 0 (
    echo [ERROR] ติดตั้ง dependencies ไม่สำเร็จ
    pause
    exit /b 1
  )
)

echo กำลังเริ่มเซิร์ฟเวอร์ Board Game Hub...
echo (หากต้องการเปิดลิงก์ออนไลน์ให้เพื่อน ให้ดับเบิลคลิก tunnel.bat ในอีกหน้าต่าง)
echo.
node server.js
pause
