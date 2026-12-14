@echo off
setlocal
cd /d "%~dp0"
set "PYTHON_CMD=python"
if exist ".venv\Scripts\python.exe" set "PYTHON_CMD=.venv\Scripts\python.exe"
"%PYTHON_CMD%" -c "import urllib.request as u; assert u.urlopen('http://127.0.0.1:8096/api/bootstrap',timeout=2).status==200" >nul 2>&1
if not errorlevel 1 (
  start "" http://127.0.0.1:8096
  exit /b
)
set "PORT=8096"
"%PYTHON_CMD%" start.py --open
if errorlevel 1 pause
