@echo off
title MangAI Translator - Dev Runner
cd /d "%~dp0"
set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"

if not exist "node_modules" (
  echo [1/2] Instalando dependencias do Frontend...
  call npm ci
) else (
  echo [1/2] Dependencias prontas.
)

echo.
echo [2/2] Iniciando o MangAI Translator (Tauri Dev)...
echo A janela do app abrira em instantes.
echo.

call npx tauri dev

if errorlevel 1 (
  echo.
  echo [ERRO] O ambiente encerrou com falha. Veja a mensagem acima.
  pause
)
