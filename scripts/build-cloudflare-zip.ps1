# יוצר חבילת ZIP נקייה להעלאה ישירה ל-Cloudflare Pages
# שימוש: .\scripts\build-cloudflare-zip.ps1 [-IncludeAudio]
param(
    [switch]$IncludeAudio
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = Split-Path -Parent $PSScriptRoot
$distDir = Join-Path $root "dist"
$stageDir = Join-Path $distDir "cloudflare-pages"
$zipPath = Join-Path $distDir "davar-beito-cloudflare.zip"

if (Test-Path $stageDir) { Remove-Item $stageDir -Recurse -Force }
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
New-Item -ItemType Directory -Force -Path $stageDir | Out-Null

$rootFiles = @("index.html", "_worker.js", "manifest.webmanifest", "robots.txt", "sitemap.xml", "sw.js")
foreach ($f in $rootFiles) {
    $src = Join-Path $root $f
    if (Test-Path $src) { Copy-Item $src -Destination $stageDir -Force }
}

foreach ($dir in @("assets", "icons")) {
    Copy-Item (Join-Path $root $dir) -Destination (Join-Path $stageDir $dir) -Recurse -Force
}

if ($IncludeAudio -and (Test-Path (Join-Path $root "audio"))) {
    Copy-Item (Join-Path $root "audio") -Destination (Join-Path $stageDir "audio") -Recurse -Force
}

[System.IO.Compression.ZipFile]::CreateFromDirectory($stageDir, $zipPath)
$sizeMB = [math]::Round((Get-Item $zipPath).Length / 1MB, 2)
Write-Host "נוצרה חבילת Cloudflare Pages נקייה:" -ForegroundColor Green
Write-Host "  $zipPath ($sizeMB MB)" -ForegroundColor Cyan
if (-not $IncludeAudio) {
    Write-Host "טיפ: ההקלטות כבר נמצאות ב-R2 או שניתן לכלול אותן עם הדגל -IncludeAudio" -ForegroundColor Yellow
}
