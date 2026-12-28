# Optional per-user installation. Pass a SHA-256 obtained from a trusted source.
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][ValidatePattern('^[A-Fa-f0-9]{64}$')][string]$ExpectedHash,
  [string]$Source = (Join-Path $PSScriptRoot 'geekworm-mail.exe')
)
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:LOCALAPPDATA 'Programs\Geekworm\Mail'
$dest = Join-Path $root 'geekworm-mail.exe'
$sourceFile = Get-Item -LiteralPath $Source
if ($sourceFile.PSIsContainer -or $sourceFile.FullName -eq $dest) { throw 'Invalid source' }
if ((Get-FileHash -LiteralPath $Source -Algorithm SHA256).Hash -ne $ExpectedHash) { throw 'HASH_MISMATCH' }
[void][IO.Directory]::CreateDirectory($root)
$free = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($root)).AvailableFreeSpace
if ($free -lt $sourceFile.Length + 1MB) { throw 'INSUFFICIENT_SPACE' }
$ticket = [guid]::NewGuid().ToString()
$stage = Join-Path $root "stage-$ticket.exe"
$backup = Join-Path $root "previous-$ticket.exe"
# Windows may briefly retain a sharing lock after the stage version check exits.
function Wait-StageRelease {
  for ($i = 0; $i -lt 21; $i++) {
    try { [IO.File]::Open($stage,'Open','ReadWrite','None').Dispose(); return }
    catch {
      if (($_.Exception.GetBaseException().HResult -band 65535) -ne 32 -or $i -eq 20) { throw }
      Start-Sleep -Milliseconds 100
    }
  }
}
$lock = [IO.File]::Open((Join-Path $root 'install.lock'),'OpenOrCreate','ReadWrite','None')
try {
  if (Test-Path -LiteralPath $dest) {
    if (Get-Process -Name 'geekworm-mail' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $dest }) { throw 'EXE_BUSY' }
    try { [IO.File]::Open($dest,'Open','ReadWrite','None').Dispose() } catch { throw 'EXE_BUSY' }
  }
  [IO.File]::Copy($sourceFile.FullName,$stage,$false)
  if ((Get-FileHash -LiteralPath $stage -Algorithm SHA256).Hash -ne $ExpectedHash) { throw 'HASH_MISMATCH' }
  $v = & $stage --version --json | ConvertFrom-Json
  if ($LASTEXITCODE -ne 0 -or $v.status -ne 'ok' -or !$v.data.version) { throw 'INVALID_BUILD' }
  Wait-StageRelease
  if (Test-Path -LiteralPath $dest) {
    $old = (Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash
    [IO.File]::Replace($stage,$dest,$backup)
    Write-Output "Previous EXE: $backup"
    Write-Output "Previous SHA256: $old"
  } else { [IO.File]::Move($stage,$dest) }
  Write-Output "Installed $($v.data.version) at $dest"
} finally {
  $lock.Dispose()
  if (Test-Path -LiteralPath $stage) { Wait-StageRelease; Remove-Item -LiteralPath $stage }
}
