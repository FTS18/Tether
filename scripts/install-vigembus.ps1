$ErrorActionPreference = 'Stop'

if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    Write-Error 'winget is not available. Install ViGEmBus manually from https://github.com/nefarius/ViGEmBus/releases.'
    exit 1
}

Write-Host 'Checking for existing ViGEmBus driver...'
$existing = Get-CimInstance Win32_SystemDriver -ErrorAction SilentlyContinue | Where-Object { $_.Name -match 'ViGEm' }
if ($existing) {
    Write-Host "ViGEmBus is already installed (State: $($existing.State))."
    exit 0
}

Write-Host 'Installing ViGEmBus driver (approve the Windows UAC prompt if shown)...'
winget install --id ViGEm.ViGEmBus --exact --accept-package-agreements --accept-source-agreements
if ($LASTEXITCODE -ne 0) {
    Write-Error "winget exited with code $LASTEXITCODE. You can download the installer from https://github.com/nefarius/ViGEmBus/releases."
    exit $LASTEXITCODE
}

Write-Host 'ViGEmBus installed. Restart the Tether host server to enable real virtual controllers.'
