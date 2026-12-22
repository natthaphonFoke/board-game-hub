#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "=============================================================="
echo "  Board Game Hub (I'm the Boss! + SKULL) - Self-Host Launcher"
echo "=============================================================="

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] ไม่พบ Node.js ในเครื่อง กรุณาติดตั้ง Node.js LTS (v20+) จาก https://nodejs.org"
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "กำลังติดตั้ง dependencies ครั้งแรก..."
  npm install
fi

echo "กำลังเริ่มเซิร์ฟเวอร์ Board Game Hub..."
echo "(หากต้องการเปิดลิงก์ออนไลน์ให้เพื่อน ให้รัน ./tunnel.sh ในอีกหน้าต่าง)"
echo ""
exec node server.js
