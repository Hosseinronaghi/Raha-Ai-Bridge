@echo off
setlocal
pushd "%~dp0"
where node >nul 2>&1
if errorlevel 1 goto neednode
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
if errorlevel 1 goto neednode
node app.mjs
goto finish
:neednode
echo Install Node.js LTS version 24 or newer, then reopen Start-Windows.cmd.
echo https://nodejs.org/en/download
start "" "https://nodejs.org/en/download"
:finish
popd
pause
