#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
WIN_DIR="${ROOT_DIR}/installer/windows"
CACHE_DIR="${WIN_DIR}/.cache"
STAGE_DIR="${WIN_DIR}/stage"
DIST_DIR="${ROOT_DIR}/dist"

APP_VERSION="$(node -p "require('${ROOT_DIR}/package.json').version")"
NODE_VERSION="22.14.0"
NODE_ABI="127"
BSQLITE_VERSION="11.10.0"

NODE_ZIP="${CACHE_DIR}/node-v${NODE_VERSION}-win-x64.zip"
BSQLITE_TGZ="${CACHE_DIR}/better-sqlite3-v${BSQLITE_VERSION}-node-v${NODE_ABI}-win32-x64.tar.gz"
CLOUDFLARED_EXE="${CACHE_DIR}/cloudflared-windows-amd64.exe"
OUT_EXE="${DIST_DIR}/BoardGameHub-Setup-v${APP_VERSION}.exe"

mkdir -p "${CACHE_DIR}" "${DIST_DIR}"

echo "=== [1/6] Generating Windows application icon ==="
python3 "${WIN_DIR}/make-icon.py" "${WIN_DIR}/app.ico"

echo "=== [2/6] Downloading Windows x64 runtimes (Node v${NODE_VERSION}, better-sqlite3 ABI ${NODE_ABI}, cloudflared) ==="
if [ ! -f "${NODE_ZIP}" ]; then
  curl -fsSL -o "${NODE_ZIP}" "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-win-x64.zip"
fi
if [ ! -f "${BSQLITE_TGZ}" ]; then
  curl -fsSL -o "${BSQLITE_TGZ}" "https://github.com/WiseLibs/better-sqlite3/releases/download/v${BSQLITE_VERSION}/better-sqlite3-v${BSQLITE_VERSION}-node-v${NODE_ABI}-win32-x64.tar.gz"
fi
if [ ! -f "${CLOUDFLARED_EXE}" ]; then
  curl -fsSL -o "${CLOUDFLARED_EXE}" "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"
fi

echo "=== [3/6] Compiling native Windows x64 launcher (BoardGameHub.exe) ==="
x86_64-w64-mingw32-windres "${WIN_DIR}/launcher.rc" -O coff -o "${CACHE_DIR}/launcher.res"
x86_64-w64-mingw32-gcc -O2 -municode -mwindows \
  "${WIN_DIR}/launcher.c" "${CACHE_DIR}/launcher.res" \
  -o "${CACHE_DIR}/BoardGameHub.exe" \
  -lws2_32 -lshell32

echo "=== [4/6] Staging self-contained Windows application tree ==="
rm -rf "${STAGE_DIR}"
mkdir -p "${STAGE_DIR}/runtime"

cp "${CACHE_DIR}/BoardGameHub.exe" "${STAGE_DIR}/BoardGameHub.exe"
cp "${WIN_DIR}/app.ico" "${STAGE_DIR}/app.ico"
cp "${ROOT_DIR}/package.json" "${ROOT_DIR}/package-lock.json" "${ROOT_DIR}/server.js" \
   "${ROOT_DIR}/db.js" "${ROOT_DIR}/gameEngine.js" "${ROOT_DIR}/games.json" \
   "${ROOT_DIR}/.env.example" "${ROOT_DIR}/README.md" "${STAGE_DIR}/"
cp -r "${ROOT_DIR}/public" "${STAGE_DIR}/public"
cp -r "${ROOT_DIR}/games" "${STAGE_DIR}/games"
rm -rf "${STAGE_DIR}/games/skull/tests" "${STAGE_DIR}/games/ticket-to-ride/tests" "${STAGE_DIR}/games/ticket-to-ride/client"

# Console debug fallback launcher
cat > "${STAGE_DIR}/start-console.bat" <<'EOF'
@echo off
chcp 65001 >nul
cd /d "%~dp0"
set DATA_DIR=%LOCALAPPDATA%\BoardGameHub\data
set CLOUDFLARED_PATH=%~dp0runtime\cloudflared.exe
echo Starting Board Game Hub (Console Debug Mode)...
"%~dp0runtime\node.exe" "%~dp0server.js"
pause
EOF

# Extract node.exe only (portable runtime)
unzip -j -q "${NODE_ZIP}" "node-v${NODE_VERSION}-win-x64/node.exe" -d "${STAGE_DIR}/runtime"
cp "${CLOUDFLARED_EXE}" "${STAGE_DIR}/runtime/cloudflared.exe"

# Install production node_modules (skip native scripts since we inject the exact Windows x64 better_sqlite3.node!)
npm --prefix "${STAGE_DIR}" ci --omit=dev --ignore-scripts --no-audit --no-fund

# Inject exact Windows x64 ABI 127 native addon for better-sqlite3
rm -rf "${STAGE_DIR}/node_modules/better-sqlite3/build"
tar -xzf "${BSQLITE_TGZ}" -C "${STAGE_DIR}/node_modules/better-sqlite3"

echo "=== [5/6] Verifying Windows PE32+ x86-64 binaries ==="
for bin in \
  "${STAGE_DIR}/BoardGameHub.exe" \
  "${STAGE_DIR}/runtime/node.exe" \
  "${STAGE_DIR}/runtime/cloudflared.exe" \
  "${STAGE_DIR}/node_modules/better-sqlite3/build/Release/better_sqlite3.node"; do
  INFO="$(file -b "${bin}")"
  echo "  OK: $(basename "${bin}") -> ${INFO}"
  echo "${INFO}" | grep -q "PE32+" || { echo "ERROR: ${bin} is not a Windows x64 PE32+ binary!"; exit 1; }
done

echo "=== [6/6] Building NSIS installer (${OUT_EXE}) ==="
makensis -V2 \
  -DAPP_VERSION="${APP_VERSION}" \
  -DSTAGE_DIR="${STAGE_DIR}" \
  -DOUT_FILE="${OUT_EXE}" \
  "${WIN_DIR}/installer.nsi"

ls -lh "${OUT_EXE}"
file -b "${OUT_EXE}"
echo "✅ Successfully built Windows installer: ${OUT_EXE}"
