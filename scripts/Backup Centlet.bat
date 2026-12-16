@echo off
setlocal
cd /d "%~dp0.." || exit /b 1
if exist "%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin\docker.exe" set "PATH=%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin;%PATH%"
docker compose exec -T --user node web node -e "process.exit(process.env.CENTLET_DB_HOST?0:1)" 2>nul
if not errorlevel 1 (
  echo External PostgreSQL is enabled. Back up that database and the complete storage folder. See docs/self-hosting.md.
  if /i not "%~1"=="--quiet" pause
  exit /b 1
)
set "stamp="
for /f %%T in ('powershell.exe -NoProfile -Command "Get-Date -Format yyyyMMdd-HHmmss-fffffff"') do set "stamp=%%T"
if not defined stamp goto failed
if not defined CENTLET_BACKUP_DIR set "CENTLET_BACKUP_DIR=%USERPROFILE%\.centlet\backups"
set "folder=%CENTLET_BACKUP_DIR%\centlet-%stamp%"
mkdir "%folder%" || goto failed
docker compose exec -T db pg_dump -U postgres -d centlet -Fc > "%folder%\database.partial"
if errorlevel 1 goto failed
docker compose exec -T db pg_restore --exit-on-error --file=/dev/null < "%folder%\database.partial"
if errorlevel 1 goto failed
ren "%folder%\database.partial" database.dump || goto failed
echo Saved PostgreSQL backup to "%folder%\database.dump"
echo Also save your storage folder and original private keys separately. Attachments are outside the database.
if /i not "%~1"=="--quiet" pause
exit /b 0
:failed
echo Backup failed. Check Docker, the database and available disk space. Do not use a partial file.
if /i not "%~1"=="--quiet" pause
exit /b 1
