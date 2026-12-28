#!/usr/bin/env bash
# Build aplikasi desktop Tauri (MSI + NSIS) lengkap: frontend, sidecar, lalu bundle.
# Prasyarat: Rust (rustup), Node.js 24+, dan toolchain C (MSVC Build Tools, atau
# MinGW-w64/GNU untuk lingkungan tanpa Windows SDK).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

export PATH="$HOME/.cargo/bin:$ROOT/.tools/w64devkit/bin:$PATH"
if ! command -v cargo >/dev/null 2>&1; then
  echo "cargo tidak ditemukan. Pasang Rust lewat https://rustup.rs terlebih dahulu." >&2
  exit 1
fi

echo "[1/3] Build frontend Astro..."
npm run build

echo "[1b/3] Buat gambar wizard installer + daftar berkas dist untuk WiX..."
node scripts/gen-wix-images.mjs
node scripts/gen-wix.mjs

echo "[2/3] Build sidecar Node..."
npm run build:sidecar

echo "[3/3] Build Tauri (MSI + NSIS)..."
HOST_TRIPLE="$(rustc -vV 2>/dev/null | sed -n 's/^host: //p' | tr -d '\r')"
BUILD_ROOT="$ROOT"
SUBST_DRIVE=""
cleanup() {
  if [ -n "$SUBST_DRIVE" ]; then
    powershell.exe -NoProfile -Command "subst ${SUBST_DRIVE}: /D" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

# windres/mingw gagal bila path proyek mengandung spasi; pakai drive sementara.
if [ "${HOST_TRIPLE%-gnu}" != "$HOST_TRIPLE" ] && [[ "$ROOT" == *" "* ]]; then
  for letter in V W X Y Z; do
    if [ ! -d "/$letter" ]; then
      SUBST_DRIVE="$letter"
      break
    fi
  done
  if [ -n "$SUBST_DRIVE" ]; then
    ROOT_WIN="$(pwd -W)"
    powershell.exe -NoProfile -Command "subst ${SUBST_DRIVE}: '$ROOT_WIN'"
    BUILD_ROOT="/$SUBST_DRIVE"
    cd "$BUILD_ROOT"
  fi
fi

npx tauri build "$@"
