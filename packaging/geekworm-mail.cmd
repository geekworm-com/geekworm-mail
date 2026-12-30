@echo off
setlocal DisableDelayedExpansion
set "MAIL_NODE="
pushd "%~dp0" || exit /b 1
for /f "delims=" %%I in ('.\install.exe --node-path') do set "MAIL_NODE=%%I"
popd
if not defined MAIL_NODE (
  echo Geekworm Mail needs Windows x64 Node.js 22.23.4+ with SQLite and FTS5. Run install.exe for help or see INSTALL.md. 1>&2
  if "%~1"=="" pause
  exit /b 1
)
"%MAIL_NODE%" "%~dp0geekworm-mail.cjs" %*
set "MAIL_CODE=%errorlevel%"
if not "%MAIL_CODE%"=="0" if "%~1"=="" pause
exit /b %MAIL_CODE%
