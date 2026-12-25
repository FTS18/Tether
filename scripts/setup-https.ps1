param(
    [string]$LanIp
)

$ErrorActionPreference = 'Stop'
$rootDir = Split-Path -Parent $PSScriptRoot
$certsDir = Join-Path $rootDir 'certs'
$serverPython = Join-Path $rootDir 'server\.venv\Scripts\python.exe'

if (-not (Get-Command mkcert -ErrorAction SilentlyContinue)) {
    Write-Host 'Installing mkcert via winget...'
    winget install --id FiloSottile.mkcert --exact --accept-package-agreements --accept-source-agreements
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Failed to install mkcert (exit $LASTEXITCODE)."
        exit $LASTEXITCODE
    }
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}

if (-not $LanIp) {
    if (Test-Path $serverPython) {
        $LanIp = (& $serverPython -c "import sys; sys.path.insert(0, r'$rootDir\server'); from app.core.network import discover_lan_ipv4; print(discover_lan_ipv4(8765)[0])").Trim()
    } else {
        $LanIp = '127.0.0.1'
    }
}

New-Item -ItemType Directory -Path $certsDir -Force | Out-Null

$certFile = Join-Path $certsDir 'tether-cert.pem'
$keyFile = Join-Path $certsDir 'tether-key.pem'

Write-Host "Generating TLS certificate for localhost, 127.0.0.1, and $LanIp..."
mkcert -cert-file $certFile -key-file $keyFile localhost 127.0.0.1 $LanIp
if ($LASTEXITCODE -ne 0) {
    Write-Error "mkcert certificate generation failed (exit $LASTEXITCODE)."
    exit $LASTEXITCODE
}

$caroot = (mkcert -CAROOT).Trim()
$rootCaSrc = Join-Path $caroot 'rootCA.pem'
$rootCaPublicCopy = Join-Path $certsDir 'tether-rootCA.pem'
if (Test-Path $rootCaSrc) {
    Copy-Item -Path $rootCaSrc -Destination $rootCaPublicCopy -Force
}

Write-Host ''
Write-Host "Created TLS cert: $certFile"
Write-Host "Created TLS key : $keyFile"
if (Test-Path $rootCaPublicCopy) {
    Write-Host "Public CA cert  : $rootCaPublicCopy (install ONLY this file on your phone for a green lock; never share rootCA-key.pem)"
}
Write-Host ''
Write-Host 'Optional on this PC (approve Windows trust prompt): run "mkcert -install".'
Write-Host 'Then launch with .\scripts\start-host.ps1 to serve over HTTPS automatically.'
