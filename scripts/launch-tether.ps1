$ErrorActionPreference = 'Stop'
$rootDir = Split-Path -Parent $PSScriptRoot
$serverPython = Join-Path $rootDir 'server\.venv\Scripts\python.exe'
$certFile = Join-Path $rootDir 'certs\tether-cert.pem'
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')

$lanIp = (& $serverPython -c "import sys; sys.path.insert(0, r'$rootDir\server'); from app.core.network import discover_lan_ipv4; print(discover_lan_ipv4(8765)[0])").Trim()

if (Test-Path $certFile) {
    $certText = (& $serverPython -c "import ssl, json; print(json.dumps(ssl._ssl._test_decode_cert(r'$certFile')))")
    if ($certText -notmatch [regex]::Escape($lanIp)) {
        Write-Host "LAN IP changed to $lanIp — regenerating local TLS certificate..."
        & (Join-Path $PSScriptRoot 'setup-https.ps1') -LanIp $lanIp
    }
}

$url = if (Test-Path $certFile) { 'https://localhost:8765/host' } else { 'http://localhost:8765/host' }
Start-Job -ScriptBlock {
    param($target)
    Start-Sleep -Seconds 2
    Start-Process $target
} -ArgumentList $url | Out-Null

Write-Host "Launching Tether Host ($url)..."
& (Join-Path $PSScriptRoot 'start-host.ps1')
