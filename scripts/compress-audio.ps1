# Compress WAV files in ./audio to high-quality 64kbps mono MP3 (ideal for voice / Divrei Torah)
# Requires ffmpeg installed in PATH (e.g. winget install Gyan.FFmpeg)
$ErrorActionPreference = "Stop"

if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
    Write-Host "ffmpeg לא נמצא במחשב. ניתן להתקין בקלות עם:" -ForegroundColor Yellow
    Write-Host "  winget install Gyan.FFmpeg" -ForegroundColor Cyan
    exit 1
}

$audioDir = Join-Path $PSScriptRoot "..\audio"
$wavs = Get-ChildItem -Path $audioDir -Filter "*.wav"
if ($wavs.Count -eq 0) {
    Write-Host "לא נמצאו קובצי WAV בתיקיית audio." -ForegroundColor Yellow
    exit 0
}

$before = ($wavs | Measure-Object -Property Length -Sum).Sum
foreach ($wav in $wavs) {
    $mp3 = [System.IO.Path]::ChangeExtension($wav.FullName, ".mp3")
    Write-Host "ממיר: $($wav.Name) -> $([System.IO.Path]::GetFileName($mp3))"
    & ffmpeg -y -i $wav.FullName -ac 1 -b:a 64k -ar 44100 $mp3 -loglevel error
}

$after = (Get-ChildItem -Path $audioDir -Filter "*.mp3" | Measure-Object -Property Length -Sum).Sum
Write-Host ("הסתיים! לפני: {0:N1}MB | אחרי (MP3): {1:N1}MB" -f ($before / 1MB), ($after / 1MB)) -ForegroundColor Green
