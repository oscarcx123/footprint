@echo off
cd /d "%~dp0"
start cmd /k npm run editor
timeout /t 3 /nobreak >nul
start http://127.0.0.1:3000/editor.html
