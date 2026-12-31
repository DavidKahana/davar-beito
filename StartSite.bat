@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo מפעיל את שרת האתר "דבר בעתו"...
start "" "http://127.0.0.1:4173"
node dev-server.mjs
pause
