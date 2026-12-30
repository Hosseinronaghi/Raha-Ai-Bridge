@echo off
pushd "%~dp0.."
python -m venv .voice && .voice\Scripts\python.exe -m pip install -r voice\requirements.txt && .voice\Scripts\python.exe -I voice\local.py install
if errorlevel 1 echo Check Python 3.11 or 3.12, disk space and internet access.
popd
pause
