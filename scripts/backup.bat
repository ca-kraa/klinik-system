@echo off
rem Backup database SQLite DERMA VE lokal ke folder tujuan.
rem Pemakaian: scripts\backup.bat D:\Backups\DermaVe
setlocal
set "DATA_DIR=%APPDATA%\DermaVe\data"
if not "%~1"=="" (set "BACKUP_ROOT=%~1") else (set "BACKUP_ROOT=D:\Backups\DermaVe")
for /f %%I in ('powershell -NoProfile -Command "Get-Date -Format yyyy-MM-dd_HH-mm-ss"') do set "STAMP=%%I"
set "TARGET=%BACKUP_ROOT%\%STAMP%"

if not exist "%DATA_DIR%\dermave.db" (
  echo Database belum ada di "%DATA_DIR%\dermave.db". Jalankan dermave.exe dulu.
  exit /b 1
)
mkdir "%TARGET%" 2>nul
copy /y "%DATA_DIR%\dermave.db" "%TARGET%\" >nul
if exist "%DATA_DIR%\dermave.db-wal" copy /y "%DATA_DIR%\dermave.db-wal" "%TARGET%\" >nul
if exist "%DATA_DIR%\dermave.db-shm" copy /y "%DATA_DIR%\dermave.db-shm" "%TARGET%\" >nul
if exist "%DATA_DIR%\media" xcopy /e /i /y "%DATA_DIR%\media" "%TARGET%\media" >nul
if exist "%DATA_DIR%\session-secret" copy /y "%DATA_DIR%\session-secret" "%TARGET%\" >nul
echo Backup selesai: %TARGET%
endlocal
