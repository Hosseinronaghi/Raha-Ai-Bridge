@echo off
setlocal
pushd "%~dp0"
if exist Raha.exe (
  Raha.exe
  goto finish
)
where node >nul 2>&1
if errorlevel 1 goto neednode
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
if errorlevel 1 goto neednode
if not exist node_modules\saxes\package.json call npm ci --ignore-scripts --omit=dev --no-audit --no-fund
if errorlevel 1 goto finish
node app.mjs
goto finish
:neednode
echo Install Node.js LTS version 24 or newer, then reopen Start-Windows.cmd.
echo https://nodejs.org/en/download
start "" "https://nodejs.org/en/download"
:finish
popd
pause
