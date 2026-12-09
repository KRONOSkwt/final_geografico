# Restores the exported catalog on another CPU. Refuses to replace a database
# that already has catalog data unless -Force is given on purpose. The target
# must carry the SAME packaged data/processed generation: dataset_state is
# compared verbatim by /api/ready.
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

# Any catalog data counts as non-empty, not only places.
$nonEmptySql = 'SELECT (SELECT count(*) FROM places) + (SELECT count(*) FROM scenarios) + (SELECT count(*) FROM place_seed_registry) + (SELECT count(*) FROM dataset_state)'
$countText = docker exec $Container psql -U $User -d $Database -tAc $nonEmptySql 2>$null
if ($LASTEXITCODE -ne 0) { throw 'Could not query the database. Run pnpm db:up first.' }
$existing = [int](($countText | Select-Object -First 1).Trim())
if ($existing -gt 0 -and -not $Force) {
    Write-Host "The database already has $existing catalog rows; nothing to restore. Use -Force to replace it."
    exit 0
}

Write-Host "Restoring $inPath into $Database..."
docker cp $inPath "${Container}:/tmp/ojo-del-valle.dump"
if ($LASTEXITCODE -ne 0) { throw 'Could not copy the dump into the container.' }

# --single-transaction keeps a failed restore from leaving a half-loaded DB.
docker exec $Container pg_restore -U $User -d $Database --clean --if-exists --no-owner --single-transaction --exit-on-error /tmp/ojo-del-valle.dump
if ($LASTEXITCODE -ne 0) { throw 'pg_restore failed; the database was left untouched.' }

docker exec $Container rm -f /tmp/ojo-del-valle.dump | Out-Null

$checkSql = 'SELECT (SELECT count(*) FROM categories) || '' categories, '' || (SELECT count(*) FROM places) || '' places, '' || (SELECT count(*) FROM place_seed_registry) || '' registry, '' || (SELECT count(*) FROM scenarios) || '' scenarios, '' || (SELECT count(*) FROM scenario_towers) || '' scenario towers, '' || (SELECT count(*) FROM dataset_state) || '' dataset_state'''
$restoredText = docker exec $Container psql -U $User -d $Database -tAc $checkSql
if ($LASTEXITCODE -ne 0) { throw 'Could not verify the restored data.' }
$restored = ($restoredText | Select-Object -First 1).Trim()
Write-Host "Restored: $restored"
Write-Host 'Start the API and confirm /api/ready returns 200 (dataset_state must match data/processed).'
