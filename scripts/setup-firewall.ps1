param(
    [int]$Port = 8765
)

$ErrorActionPreference = 'Stop'
$ruleName = "Tether LAN Port $Port"

$existing = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
if ($existing) {
    Write-Host "Firewall rule '$ruleName' already exists."
    exit 0
}

Write-Host "Adding Windows Firewall inbound rule for TCP $Port on Private profile (requires Administrator)..."
New-NetFirewallRule `
    -DisplayName $ruleName `
    -Direction Inbound `
    -Protocol TCP `
    -LocalPort $Port `
    -Profile Private `
    -Action Allow
Write-Host "Done."
