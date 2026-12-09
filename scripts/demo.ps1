# Single idempotent entry point for the offline demo package:
# prepares the database, seeds the places, builds the web bundle and the API,
# starts the server (SPA + assets + API on :8080) and waits for /api/ready.
#
# Usage: pnpm demo
#        powershell -NoProfile -ExecutionPolicy Bypass -File scripts/demo.ps1 [-SkipBuild]
param([switch]$SkipBuild)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not (Test-Path 'data/processed/spatial_config.json')) {
    throw 'Missing data/processed generation. Restore the packaged data/processed folder first.'
}

Write-Host '[1/5] Starting PostGIS (idempotent)...'
docker compose -f infra/docker-compose.yml up -d --wait
if ($LASTEXITCODE -ne 0) { throw 'Could not start PostGIS.' }

Write-Host '[2/5] Seeding places (idempotent)...'
$container = (docker compose -f infra/docker-compose.yml ps -q db).Trim()
docker cp infra/seed_places.sql "${container}:/tmp/seed_places.sql"
if ($LASTEXITCODE -ne 0) { throw 'Could not copy the seed into the database container.' }
docker exec $container psql -U ojo_del_valle -d ojo_del_valle -v ON_ERROR_STOP=1 -f /tmp/seed_places.sql
if ($LASTEXITCODE -ne 0) { throw 'Seed failed.' }

if (-not $SkipBuild) {
    Write-Host '[3/5] Building web and API...'
    pnpm --filter web build
    if ($LASTEXITCODE -ne 0) { throw 'Web build failed.' }
    go -C apps/api build -o ../../bin/api.exe ./cmd/server
    if ($LASTEXITCODE -ne 0) { throw 'API build failed.' }
} else {
    Write-Host '[3/5] Build skipped.'
}

Write-Host '[4/5] Starting the API (SPA + assets + API on :8080)...'
$env:WEB_DIST = 'apps/web/dist'
$env:ASSETS_DIR = 'data/processed'
$alreadyRunning = $false
try {
    Invoke-RestMethod -Uri 'http://127.0.0.1:8080/api/health' -TimeoutSec 1 | Out-Null
    $alreadyRunning = $true
} catch {
    $alreadyRunning = $false
}
if ($alreadyRunning) {
    Write-Host '     Port 8080 already serving; reusing the running API.'
} else {
    Start-Process -FilePath (Join-Path $root 'bin/api.exe') -WorkingDirectory $root -WindowStyle Hidden
}

Write-Host '[5/5] Waiting for /api/ready...'
for ($attempt = 0; $attempt -lt 60; $attempt++) {
    try {
        $ready = Invoke-RestMethod -Uri 'http://127.0.0.1:8080/api/ready' -TimeoutSec 2
        Write-Host ('     Ready: ' + ($ready | ConvertTo-Json -Compress))
        Write-Host 'Open http://localhost:8080'
        exit 0
    } catch {
        Start-Sleep -Milliseconds 500
    }
}
throw 'The API did not become ready in time.'
