# Optional WorkBuddy 5.9.3 bundled CLI smoke test. Keep its settings isolated.
$ErrorActionPreference='Stop'
$wb='C:\Program Files\WorkBuddy\resources\app.asar.unpacked\cli\dist\codebuddy-lite-wb.mjs'
if (!(Test-Path -LiteralPath $wb)) {throw 'Bundled CLI not found'}
$exe=(Resolve-Path "$PSScriptRoot\dist\geekworm-mail.exe").Path
$tmp=(New-Item -ItemType Directory -Path "$PSScriptRoot\runs\wb-$([guid]::NewGuid())" -Force).FullName
$node=(Get-Command node.exe).Source
$prev=@{}
Push-Location $tmp
try {
  foreach($key in 'LOCALAPPDATA','USERPROFILE','HOME','APPDATA'){
    $prev[$key]=[Environment]::GetEnvironmentVariable($key)
    [Environment]::SetEnvironmentVariable($key,$tmp)
  }
  & $node $wb mcp add -s local mailp0 -- $node "$PSScriptRoot\monitor.cjs" $exe 2>add-errors.txt
  if($LASTEXITCODE -ne 0){throw 'Cannot add test connection'}
  & $node $wb mcp list 2>list-errors.txt
  if($LASTEXITCODE -ne 0){throw 'Connection failed'}
  $trace=Get-Content methods.txt
  if($trace -notcontains 'tools/list' -or $trace -notcontains 'mail_search,mail_get,mail_thread,mail_media,mail_send,mail_sync'){throw 'Discovery incomplete'}
  'PASS WorkBuddy CLI discovery'
} finally {
  Pop-Location
  foreach($key in $prev.Keys){[Environment]::SetEnvironmentVariable($key,$prev[$key])}
}
