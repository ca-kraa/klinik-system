# Izinkan akses LAN ke DERMA VE lokal pada port 3000 (WAJIB Run as Administrator).
$ErrorActionPreference = "Stop"
$ruleName = "DERMA VE Local"
$existing = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
if ($existing) {
  Write-Host "Aturan firewall '$ruleName' sudah ada."
  exit 0
}
New-NetFirewallRule `
  -DisplayName $ruleName `
  -Direction Inbound `
  -LocalPort 3000 `
  -Protocol TCP `
  -Action Allow
Write-Host "Aturan firewall '$ruleName' ditambahkan (TCP 3000 inbound)."
