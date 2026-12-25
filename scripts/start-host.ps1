param(
    [switch]$RebuildClient,
    [switch]$HttpOnly
)

$ErrorActionPreference = 'Stop'
$rootDir = Split-Path -Parent $PSScriptRoot
$serverDir = Join-Path $rootDir 'server'
$clientDir = Join-Path $rootDir 'client'
$certsDir = Join-Path $rootDir 'certs'
$venvPython = Join-Path $serverDir '.venv\Scripts\python.exe'
$clientDist = Join-Path $clientDir 'dist\index.html'

if (-not (Test-Path $venvPython)) {
    Write-Error "Python virtual environment not found at $venvPython. Run setup first."
    exit 1
}

if ($RebuildClient -or -not (Test-Path $clientDist)) {
    Write-Host 'Building client bundle...'
    Push-Location $clientDir
    try {
        npm run build
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } finally {
        Pop-Location
    }
}

$envFile = Join-Path $rootDir '.env'
if (Test-Path $envFile) {
    Get-Content $envFile | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith('#') -and $line.Contains('=')) {
            $parts = $line.Split('=', 2)
            [Environment]::SetEnvironmentVariable($parts[0].Trim(), $parts[1].Trim(), 'Process')
        }
    }
}

$bindHost = if ($env:HOST) { $env:HOST } else { '0.0.0.0' }
$bindPort = if ($env:PORT) { $env:PORT } else { '8765' }
$certFile = if ($env:TLS_CERT_FILE) { $env:TLS_CERT_FILE } else { Join-Path $certsDir 'tether-cert.pem' }
$keyFile = if ($env:TLS_KEY_FILE) { $env:TLS_KEY_FILE } else { Join-Path $certsDir 'tether-key.pem' }

$uvicornArgs = @('-m', 'uvicorn', 'app.main:app', '--host', $bindHost, '--port', $bindPort)
if (-not $HttpOnly -and (Test-Path $certFile) -and (Test-Path $keyFile)) {
    $env:TLS_CERT_FILE = $certFile
    $env:TLS_KEY_FILE = $keyFile
    $uvicornArgs += @('--ssl-certfile', $certFile, '--ssl-keyfile', $keyFile)
    Write-Host "TLS enabled using $certFile"
}

Push-Location $serverDir
try {
    & $venvPython @uvicornArgs
} finally {
    Pop-Location
}
