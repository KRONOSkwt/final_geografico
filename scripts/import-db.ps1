# Restores the exported catalog on another CPU. Refuses to replace a database
# that already has places unless -Force is given on purpose.
#
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts/import-db.ps1
#        powershell -NoProfile -ExecutionPolicy Bypass -File scripts/import-db.ps1 -Force
param(
    [string]$Container = 'ojo-del-valle-db-1',
    [string]$Database = 'ojo_del_valle',
    [string]$User = 'ojo_del_valle',
    [string]$InFile = 'dist/ojo-del-valle.dump',
    [switch]$Force
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$inPath = if ([System.IO.Path]::IsPathRooted($InFile)) { $InFile } else { Join-Path $root $InFile }
if (-not (Test-Path $inPath)) {
    throw "Missing dump: $inPath. Run scripts/export-db.ps1 on the source machine and copy it here."
}

$countText = docker exec $Container psql -U $User -d $Database -tAc 'SELECT count(*) FROM places' 2>$null
if ($LASTEXITCODE -ne 0) { throw 'Could not query the database. Run pnpm db:up first.' }
$existing = [int](($countText | Select-Object -First 1).Trim())
if ($existing -gt 0 -and -not $Force) {
    Write-Host "The database already has $existing places; nothing to restore. Use -Force to replace it."
    exit 0
}

Write-Host "Restoring $inPath into $Database..."
docker cp $inPath "${Container}:/tmp/ojo-del-valle.dump"
if ($LASTEXITCODE -ne 0) { throw 'Could not copy the dump into the container.' }

docker exec $Container pg_restore -U $User -d $Database --clean --if-exists --no-owner /tmp/ojo-del-valle.dump
if ($LASTEXITCODE -ne 0) { throw 'pg_restore failed.' }

docker exec $Container rm -f /tmp/ojo-del-valle.dump | Out-Null
$restoredText = docker exec $Container psql -U $User -d $Database -tAc 'SELECT count(*) FROM places'
$restored = [int](($restoredText | Select-Object -First 1).Trim())
Write-Host "Restored $restored places."
