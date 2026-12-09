# Exports the catalog (places + scenarios) as a logical dump for another CPU.
# The base schema and PostGIS come from `pnpm db:up`; this dump carries the
# demo data so a target machine can restore it without regenerating the ETL.
#
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts/export-db.ps1
param(
    [string]$Container = 'ojo-del-valle-db-1',
    [string]$Database = 'ojo_del_valle',
    [string]$User = 'ojo_del_valle',
    [string]$OutFile = 'dist/ojo-del-valle.dump'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$outPath = if ([System.IO.Path]::IsPathRooted($OutFile)) { $OutFile } else { Join-Path $root $OutFile }
$outDir = Split-Path -Parent $outPath
if ($outDir -and -not (Test-Path $outDir)) {
    New-Item -ItemType Directory -Path $outDir | Out-Null
}

Write-Host "Exporting $Database from $Container..."
docker exec $Container pg_dump -U $User -d $Database -Fc --no-owner --no-acl `
    -t categories -t places -t place_seed_registry -t scenarios -t scenario_towers `
    -f /tmp/ojo-del-valle.dump
if ($LASTEXITCODE -ne 0) { throw 'pg_dump failed. Is the database container running?' }

docker cp "${Container}:/tmp/ojo-del-valle.dump" $outPath
if ($LASTEXITCODE -ne 0) { throw 'Could not copy the dump out of the container.' }
docker exec $Container rm -f /tmp/ojo-del-valle.dump | Out-Null

$size = (Get-Item $outPath).Length
Write-Host "Exported $outPath ($([math]::Round($size / 1KB, 1)) KiB)."
