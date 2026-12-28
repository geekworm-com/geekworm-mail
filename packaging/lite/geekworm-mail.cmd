@echo off
setlocal
where.exe node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js x64 required. Install Node.js 24.14.1 or use the standalone package.
  if "%~1"=="" pause
  exit /b 1
)
node.exe "%~dp0geekworm-mail.cjs" %*
exit /b %errorlevel%
