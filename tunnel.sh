#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

PORT_VAL="${PORT:-3000}"
if [ -f ".env" ]; then
  ENV_PORT=$(grep -E '^PORT=' .env | tail -n 1 | cut -d '=' -f 2 | tr -d '"' | tr -d "'" || true)
  if [ -n "$ENV_PORT" ]; then
    PORT_VAL="$ENV_PORT"
  fi
fi

echo "=============================================================="
echo "  Cloudflare Quick Tunnel -> http://localhost:${PORT_VAL}"
echo "=============================================================="

if ! command -v cloudflared >/dev/null 2>&1; then
  echo "[ERROR] ยังไม่ได้ติดตั้ง cloudflared"
  echo "  macOS:   brew install cloudflared"
  echo "  Linux:   https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/"
  exit 1
fi

echo "กำลังสร้างลิงก์ HTTPS สาธารณะ (https://xxxx.trycloudflare.com)..."
echo "คัดลอกลิงก์ที่ขึ้นด้านล่างส่งให้เพื่อนได้เลยครับ!"
echo ""
exec cloudflared tunnel --url "http://localhost:${PORT_VAL}"
