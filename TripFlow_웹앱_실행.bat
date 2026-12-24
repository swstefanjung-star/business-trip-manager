@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo TripFlow 출장관리 웹앱을 시작합니다... (브라우저: http://localhost:5173)
start "" http://localhost:5173
npm run dev
