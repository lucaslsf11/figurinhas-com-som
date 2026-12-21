@echo off
chcp 65001 >nul
title Figurinhas com Som
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo O Node.js nao esta instalado. Instale em https://nodejs.org ^(versao LTS^) e rode de novo.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Instalando dependencias pela primeira vez...
  call npm install
  call npm install-scripts approve ffmpeg-static >nul 2>nul
  call npm rebuild ffmpeg-static
)
node src\server.js
pause
