@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Запуск игры «Орки и рубка»...
start "" http://localhost:5173
npm run dev
