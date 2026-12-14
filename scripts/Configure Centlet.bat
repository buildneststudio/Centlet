@echo off
setlocal
cd /d "%~dp0.." || exit /b 1
title Centlet settings
if not exist ".env" copy /Y ".env.example" ".env" >nul
if not exist ".env" (
  echo Could not create .env. Check write access to the Centlet folder.
  pause
  exit /b 1
)
echo Save .env and run Start Centlet.bat to apply the changes.
start "" notepad.exe "%CD%\.env"
