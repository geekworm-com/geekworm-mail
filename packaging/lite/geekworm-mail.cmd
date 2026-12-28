@echo off
setlocal
for %%I in (node.exe) do set "MAIL_NODE=%%~$PATH:I"
if not defined MAIL_NODE (
  echo Install Windows x64 Node.js 24+ on PATH or use the standalone package. 1>&2
  if "%~1"=="" pause
  exit /b 1
)
"%MAIL_NODE%" "%~dp0geekworm-mail.cjs" %*
if errorlevel 1 if "%~1"=="" pause
exit /b %errorlevel%
