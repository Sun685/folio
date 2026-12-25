@echo off
rem Double-click this on Windows. It starts Folio and opens it in your browser.
cd /d "%~dp0"
set PORT=8123
set SCHEME=http
if exist "folio-cert.pem" if exist "folio-key.pem" set SCHEME=https
where node >nul 2>nul
if %errorlevel%==0 (
  start "" "%SCHEME%://localhost:%PORT%"
  node server.mjs %PORT%
  goto :end
)
where py >nul 2>nul
if %errorlevel%==0 (
  start "" "%SCHEME%://localhost:%PORT%"
  py -3 server.py %PORT%
  goto :end
)
echo.
echo  Folio needs Node.js or Python 3 to hand the files to your browser.
echo  Node.js: https://nodejs.org    Python: https://python.org
echo.
pause
:end
