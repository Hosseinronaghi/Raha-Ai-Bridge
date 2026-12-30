@echo off
setlocal EnableExtensions DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
set "KIT=Raha-AI-Bridge-1.2.0-Windows-x64"
if exist "%KIT%" goto exists
if exist "%KIT%.zip" goto verify
copy /b Raha.zip.part00+Raha.zip.part01+Raha.zip.part02+Raha.zip.part03+Raha.zip.part04+Raha.zip.part05+Raha.zip.part06+Raha.zip.part07+Raha.zip.part08+Raha.zip.part09+Raha.zip.part10+Raha.zip.part11 "%KIT%.zip" >nul || goto failed
:verify
echo Verifying the portable kit...
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $p=$env:KIT+'.zip'; if ((Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash -ne 'a6d48e0b3b580c248911c1123d69733e92bee6b6c285b5a219346004dd0711a3') {throw 'Checksum mismatch'}; Expand-Archive -LiteralPath $p -DestinationPath '.'" || goto failed
if not exist "%KIT%\Raha.exe" goto failed
echo Done. Open %KIT%\Raha.exe
start "" "%SystemRoot%\explorer.exe" "%CD%\%KIT%"
popd
exit /b 0
:exists
echo The destination exists. To unpack again, use an empty folder.
goto end
:failed
echo Verification or extraction failed. Extract the entire download to a short new folder.
:end
popd
pause
exit /b 1
