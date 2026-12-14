@echo off
setlocal
cd /d "%~dp0.." || exit /b 1
if exist "%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin\docker.exe" set "PATH=%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin;%PATH%"
title Centlet local test inbox
:read
cls
docker compose exec -T --user node web node server/inbox.js
echo.
choice /C RQ /N /M "R to refresh or Q to close "
if errorlevel 2 goto done
goto read
:done
cls
