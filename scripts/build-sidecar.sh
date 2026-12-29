#!/usr/bin/env bash
# Build sidecar Node.js (Express + SQLite) untuk aplikasi desktop Tauri.
# Output: src-tauri/binaries/dermave-server-<target-triple>.exe
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

export PATH="$HOME/.cargo/bin:$ROOT/.tools/w64devkit/bin:$PATH"
TRIPLE="${SIDECAR_TRIPLE:-$(rustc -vV 2>/dev/null | sed -n 's/^host: //p' | tr -d '\r')}"
TRIPLE="${TRIPLE:-x86_64-pc-windows-msvc}"

echo "[sidecar 1/3] Bundle server + semua dependensi JS ke satu berkas CJS..."
mkdir -p build src-tauri/binaries
npx esbuild server/index.js \
  --bundle \
  --platform=node \
  --format=cjs \
  --target=node24 \
  --external:sharp \
  --outfile=build/server-bundle.cjs

echo "[sidecar 2/3] Compile ke Node SEA ($TRIPLE)..."
OUT="src-tauri/binaries/dermave-server-$TRIPLE.exe"
npx @yao-pkg/pkg --sea \
  --targets node24-win-x64 \
  --output "$OUT" \
  build/server-bundle.cjs

echo "[sidecar 3/3] Pasang icon DERMA VE ke sidecar..."
node scripts/set-sidecar-icon.mjs "$OUT"

echo "[sidecar 4/4] Set nama metadata sidecar..."
"$ROOT/scripts/rcedit.exe" "$OUT" \
  --set-version-string ProductName "DERMA VE Server" \
  --set-version-string FileDescription "DERMA VE Server" \
  --set-version-string CompanyName "Cakwe Team"
echo "[sidecar 4/4] Selesai: $OUT"
