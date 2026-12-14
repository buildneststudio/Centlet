@echo off
setlocal
cd /d "%~dp0.." || exit /b 1
if exist "%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin\docker.exe" set "PATH=%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin;%PATH%"
docker info >nul 2>&1
if errorlevel 1 (
  echo Start Docker Desktop, wait for it to be ready, then try again.
  pause
  exit /b 1
)
if exist "centlet.tar" (
  docker image load -i "centlet.tar"
  if errorlevel 1 goto failed
)
docker compose up -d --build --wait --remove-orphans --wait-timeout 900
if errorlevel 1 goto failed
docker compose exec -T --user node web node server/configure.js
docker compose exec -T --user node web node -e "process.exit(process.env.SITE==='http://localhost:4175'?0:1)"
if not errorlevel 1 start "" "http://localhost:4175/"
pause
exit /b 0
:failed
echo Centlet could not start. Check Docker, your private folder and available ports.
echo Run docker compose logs --tail 30 web db from the project folder for details.
pause
exit /b 1
