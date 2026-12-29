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

echo "[1/3] Build frontend Astro (desktop target)..."
npm run build:desktop

echo "[1b/3] Buat gambar wizard installer + daftar berkas dist untuk WiX..."
node scripts/gen-wix-images.mjs
node scripts/gen-wix.mjs

echo "[2/3] Build sidecar Node..."
npm run build:sidecar

echo "[3/3] Build Tauri (MSI + NSIS)..."
HOST_TRIPLE="$(rustc -vV 2>/dev/null | sed -n 's/^host: //p' | tr -d '\r')"

# windres (MinGW) tidak menangani spasi pada path. Jangan gunakan subst: pindahkan
# proyek ke path tanpa spasi (mis. E:\\CakweTeam\\klinik-system) lalu build ulang.
if [ "${HOST_TRIPLE%-gnu}" != "$HOST_TRIPLE" ] && [[ "$ROOT" == *" "* ]]; then
  echo "ERROR: path proyek mengandung spasi: $ROOT" >&2
  echo "Pindahkan proyek ke path tanpa spasi (mis. E:\\CakweTeam\\klinik-system) lalu jalankan build lagi." >&2
  exit 1
fi

npx tauri build "$@"
