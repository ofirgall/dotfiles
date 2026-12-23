# Reset the CS2 (app 730) Steam Workshop cache so Steam re-downloads every subscribed item.
# Same steps as the manual fix on 2026-12-19, but with timestamped backups instead of " - Copy" / "_Bak".
#   reset-cs2-workshop.ps1            # back up, reset, restart Steam
#   reset-cs2-workshop.ps1 -NoBackup  # delete instead of backing up
#   reset-cs2-workshop.ps1 -PruneBackups  # also delete older backups, keep the newest one
param(
    [string]$Workshop = "C:\Program Files (x86)\Steam\steamapps\workshop",
    [switch]$NoBackup,
    [switch]$PruneBackups,
    [switch]$NoRestart
)
$ErrorActionPreference = 'Stop'
$app   = '730'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$acf     = Join-Path $Workshop "appworkshop_$app.acf"
$content = Join-Path $Workshop "content\$app"
$backups = Join-Path $Workshop "_cs2-backups"

if (-not (Test-Path $Workshop)) { throw "Workshop folder not found: $Workshop" }

# 1. Steam must be closed, or it rewrites the manifest from memory on exit.
$steamExe = (Get-Process steam -ErrorAction SilentlyContinue | Select-Object -First 1).Path
if (Get-Process steam, cs2 -ErrorAction SilentlyContinue) {
    Write-Host "Closing Steam..."
    if ($steamExe) { & $steamExe -shutdown } else { Stop-Process -Name steam -Force }
    $deadline = (Get-Date).AddSeconds(60)
    while (Get-Process steam, steamwebhelper, cs2 -ErrorAction SilentlyContinue) {
        if ((Get-Date) -gt $deadline) { throw "Steam did not exit within 60s; close it and run again." }
        Start-Sleep -Milliseconds 500
    }
}
if (-not $steamExe) { $steamExe = Join-Path (Split-Path (Split-Path $Workshop)) 'steam.exe' }

# 2. Back up (or delete) the manifest and the downloaded content.
if (-not $NoBackup) {
    $dest = Join-Path $backups $stamp
    New-Item -ItemType Directory -Force $dest | Out-Null
    if (Test-Path $acf)     { Move-Item $acf (Join-Path $dest "appworkshop_$app.acf") }
    if (Test-Path $content) { Move-Item $content (Join-Path $dest "content_$app") }
    Write-Host "Backed up to $dest"
} else {
    Remove-Item $acf, $content -Recurse -Force -ErrorAction SilentlyContinue
}

# 3. Leftovers: stale manifest temp files and half-finished downloads.
Get-ChildItem $Workshop -Filter "appworkshop_$app.acf.*.tmp" -ErrorAction SilentlyContinue | Remove-Item -Force
foreach ($d in 'downloads', 'temp') {
    $p = Join-Path $Workshop "$d\$app"
    if (Test-Path $p) { Remove-Item $p -Recurse -Force }
}

# 4. Optionally drop older backups (keeps the one just made).
if ($PruneBackups -and (Test-Path $backups)) {
    Get-ChildItem $backups -Directory | Sort-Object Name -Descending | Select-Object -Skip 1 |
        ForEach-Object { Write-Host "Removing old backup $($_.Name)"; Remove-Item $_.FullName -Recurse -Force }
}

Write-Host "CS2 workshop cache reset. Steam re-downloads subscribed items when CS2 starts (or via Library > CS2 > Properties > Workshop)."
if (-not $NoRestart -and (Test-Path $steamExe)) { Start-Process $steamExe }
