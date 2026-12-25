# Alternatif tanpa service: buat shortcut dermave.exe di folder Startup Windows.
param([string]$InstallDir = "C:\DermaVe")
$ErrorActionPreference = "Stop"

$exe = Join-Path $InstallDir "dermave.exe"
if (-not (Test-Path $exe)) {
  throw "dermave.exe tidak ditemukan di $exe. Salin dermave.exe dan dist\ ke $InstallDir dulu."
}
$startup = [Environment]::GetFolderPath("Startup")
$shortcutPath = Join-Path $startup "DERMA VE Local.lnk"
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $exe
$shortcut.WorkingDirectory = $InstallDir
$shortcut.Description = "DERMA VE Local Server"
$shortcut.Save()
Write-Host "Shortcut startup dibuat: $shortcutPath"
Write-Host "dermave.exe akan berjalan otomatis saat user Windows login."
