@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist "dist\index.html" (
  echo 최초 빌드를 진행합니다...
  call npm run build
)
echo TripFlow 출장관리 PC 데스크톱 앱을 실행합니다...
call npm run pc:dev
