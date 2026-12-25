#!/usr/bin/env bash
# Build dermave.exe (Windows x64) dari server/index.js.
# Jalankan dari root repo: bash scripts/build-exe.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

echo "[1/5] Build frontend Astro..."
npm run build

echo "[2/5] Bundle server + modul TypeScript ke satu berkas CJS..."
mkdir -p build
npx esbuild server/index.js \
  --bundle \
  --platform=node \
  --format=cjs \
  --target=node24 \
  --packages=external \
  --outfile=build/server.cjs

echo "[3/5] Compile server ke dermave.exe (pkg)..."
npx @yao-pkg/pkg build/server.cjs \
  --targets node24-win-x64 \
  --output dermave.exe \
  --public

echo "[4/5] Pasang icon aplikasi dari logo (favicon)..."
node scripts/set-exe-icon.mjs dermave.exe

echo "[5/5] Siapkan paket distribusi di build/..."
cp dermave.exe build/dermave.exe
rm -rf build/dist
cp -r dist build/dist
rm -rf build/scripts
cp -r scripts build/scripts

echo
echo "Selesai: $ROOT/build/dermave.exe + $ROOT/build/dist"
echo "Salin seluruh isi folder build/ ke C:\\DermaVe\\ di PC klinik."
