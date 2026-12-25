#!/usr/bin/env bash
# Backup database SQLite DERMA VE lokal (Linux/macOS/Git Bash).
# Pemakaian: bash scripts/backup.sh [folder-tujuan]
set -euo pipefail

if [ -n "${APPDATA:-}" ] && [ -d "${APPDATA}/DermaVe/data" ]; then
  DATA_DIR="${DERMAVE_DATA_DIR:-${APPDATA}/DermaVe/data}"
else
  DATA_DIR="${DERMAVE_DATA_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/data}"
fi

DEST="${1:-${BACKUP_DIR:-$HOME/DermaVeBackups}}"
STAMP="$(date +%Y-%m-%d_%H-%M-%S)"
TARGET="${DEST}/${STAMP}"
mkdir -p "$TARGET"

DB="${DATA_DIR}/dermave.db"
if [ ! -f "$DB" ]; then
  echo "Database belum ada di $DB. Jalankan dermave.exe minimal sekali dulu."
  exit 1
fi

cp "$DB" "$TARGET/"
# Salin WAL & SHM bila ada agar transaksi terakhir ikut tersimpan.
[ -f "${DB}-wal" ] && cp "${DB}-wal" "$TARGET/"
[ -f "${DB}-shm" ] && cp "${DB}-shm" "$TARGET/"
if [ -d "${DATA_DIR}/media" ]; then
  cp -r "${DATA_DIR}/media" "$TARGET/"
fi
if [ -f "${DATA_DIR}/session-secret" ]; then
  cp "${DATA_DIR}/session-secret" "$TARGET/"
fi

echo "Backup selesai: $TARGET"
