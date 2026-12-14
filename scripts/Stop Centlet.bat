@echo off
setlocal
cd /d "%~dp0.." || exit /b 1
if exist "%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin\docker.exe" set "PATH=%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin;%PATH%"
docker compose stop
if errorlevel 1 pause
