@echo off
setlocal
echo Choose the same model in the Raha panel when installation finishes.
choice /C 1234 /N /M "1 Base, 2 Small (default), 3 Medium, 4 Large-v3-turbo: " /T 25 /D 2
if errorlevel 5 exit /b 1
set RAHA_WHISPER=base
if errorlevel 2 set RAHA_WHISPER=small
if errorlevel 3 set RAHA_WHISPER=medium
if errorlevel 4 set RAHA_WHISPER=large-v3-turbo
pushd "%~dp0.."
python -m venv .voice && .voice\Scripts\python.exe -m pip install -r voice\requirements.txt && .voice\Scripts\python.exe -I voice\local.py install
if errorlevel 1 echo Check Python 3.11 or 3.12, disk space and internet access.
popd
pause
