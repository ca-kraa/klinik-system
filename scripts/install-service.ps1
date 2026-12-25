# Pasang dermave.exe sebagai Windows Service auto-start lewat nssm (Run as Administrator).
# Unduh nssm dari https://nssm.cc/download lalu taruh nssm.exe di folder yang sama
# dengan script ini (atau di PATH).
param(
  [string]$InstallDir = "C:\DermaVe",
  [string]$ServiceName = "DermaVeLocal"
)
$ErrorActionPreference = "Stop"

$exe = Join-Path $InstallDir "dermave.exe"
if (-not (Test-Path $exe)) {
  throw "dermave.exe tidak ditemukan di $exe. Salin dermave.exe dan dist\ ke $InstallDir dulu."
}
$nssm = Get-Command nssm.exe -ErrorAction SilentlyContinue
if (-not $nssm) {
  $local = Join-Path $PSScriptRoot "nssm.exe"
  if (Test-Path $local) { $nssm = $local } else { throw "nssm.exe tidak ditemukan. Unduh dari https://nssm.cc/download dan letakkan di folder script ini." }
} else {
  $nssm = $nssm.Source
}

if (Get-Service -Name $ServiceName -ErrorAction SilentlyContinue) {
  Write-Host "Service $ServiceName sudah ada. Menghentikan dan memperbarui..."
  & $nssm stop $ServiceName
  & $nssm set $ServiceName Application $exe
} else {
  & $nssm install $ServiceName $exe
}
& $nssm set $ServiceName AppDirectory $InstallDir
& $nssm set $ServiceName Start SERVICE_AUTO_START
& $nssm set $ServiceName AppStdout (Join-Path $InstallDir "dermave.log")
& $nssm set $ServiceName AppStderr (Join-Path $InstallDir "dermave.err.log")
& $nssm start $ServiceName
Write-Host "Service $ServiceName terpasang dan berjalan. Buka http://localhost:3000"
