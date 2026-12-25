param(
    [string]$HostUrl = 'http://10.147.38.37:8765/play'
)

$ErrorActionPreference = 'Stop'
$rootDir = Split-Path -Parent $PSScriptRoot
$clientDir = Join-Path $rootDir 'client'
$androidDir = Join-Path $clientDir 'android'

$jbrHome = 'C:\Program Files\Android\Android Studio\jbr'
if (Test-Path $jbrHome) {
    $env:JAVA_HOME = $jbrHome
}
$defaultSdk = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
if (-not $env:ANDROID_HOME -and (Test-Path $defaultSdk)) {
    $env:ANDROID_HOME = $defaultSdk
    $env:ANDROID_SDK_ROOT = $defaultSdk
}

$env:CAP_SERVER_URL = $HostUrl

Push-Location $clientDir
try {
    npm run build
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    if (-not (Test-Path $androidDir)) {
        npx cap add android
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } else {
        npx cap sync android
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }

    $rootCa = Join-Path $rootDir 'certs\tether-rootCA.pem'
    if (Test-Path $rootCa) {
        $rawDir = Join-Path $androidDir 'app\src\main\res\raw'
        New-Item -ItemType Directory -Path $rawDir -Force | Out-Null
        Copy-Item -Path $rootCa -Destination (Join-Path $rawDir 'tether_ca.pem') -Force
    }

    Push-Location $androidDir
    try {
        .\gradlew.bat assembleDebug
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } finally {
        Pop-Location
    }

    $apk = Join-Path $androidDir 'app\build\outputs\apk\debug\app-debug.apk'
    if (Test-Path $apk) {
        Write-Host ''
        Write-Host "Built APK: $apk"
        Write-Host "Server URL embedded: $HostUrl"
    }
} finally {
    Pop-Location
}
