$ErrorActionPreference = 'Stop'
$rootDir = Split-Path -Parent $PSScriptRoot
$exePath = Join-Path $rootDir 'Tether.exe'
if (-not (Test-Path $exePath)) {
    throw "Tether.exe not found at $exePath. Run cargo build --release in desktop/src-tauri first."
}
Write-Host "Launching Tether native host ($exePath)..."
Start-Process -FilePath $exePath -WorkingDirectory $rootDir
