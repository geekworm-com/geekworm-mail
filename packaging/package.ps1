# Run from the project root with PowerShell 7, after regression testing.
$ErrorActionPreference = 'Stop'
$version = (Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json).version
[void][IO.Directory]::CreateDirectory((Join-Path (Get-Location).Path 'dist'))
foreach ($variant in 'standalone','lite') {
  $archive = Join-Path (Resolve-Path dist).Path "Geekworm-Mail-$version-$variant-win-x64.zip"
  if (Test-Path -LiteralPath $archive) { throw 'Version already packaged. Keep previous builds immutable.' }
  $stage = node packaging/stage.cjs $variant
  if ($LASTEXITCODE -ne 0 -or !$stage) { throw 'Staging failed' }
  $temp = Join-Path $stage '../' -AdditionalChildPath "$([guid]::NewGuid()).zip"
  $test = Join-Path $stage '../' -AdditionalChildPath "unpack-$([guid]::NewGuid())"
  [IO.Compression.ZipFile]::CreateFromDirectory($stage,$temp)
  [IO.Compression.ZipFile]::ExtractToDirectory($temp,$test)
  $files = Get-ChildItem -LiteralPath $stage -File
  if ($files.Count -ne $(if ($variant -eq 'lite') {9} else {8}) -or (Get-ChildItem -LiteralPath $test -Recurse -Force).Count -ne $files.Count) { throw 'Unexpected package contents' }
  foreach ($file in $files) {
    $actual = Get-FileHash -LiteralPath (Join-Path $test $file.Name)
    if ($actual.Hash -ne (Get-FileHash -LiteralPath $file.FullName).Hash) { throw "Mismatch: $($file.Name)" }
  }
  $bin = Join-Path $test 'geekworm-mail.exe'
  $prefix = @()
  if ($variant -eq 'lite') {
    if (Test-Path -LiteralPath $bin) { throw 'Unexpected bundled runtime' }
    $bin = (Get-Command node.exe).Source
    $prefix = @(Join-Path $test 'geekworm-mail.cjs')
    $wrapper = Join-Path $test 'geekworm-mail.cmd'
    if ((& $wrapper --version | ConvertFrom-Json).data.version -ne $version) { throw 'Launcher failed' }
  }
  $info = & $bin @prefix --version | ConvertFrom-Json
  if ($info.data.version -ne $version) { throw 'Version mismatch' }
  $help = & $bin @prefix --help | ConvertFrom-Json
  if ($help.status -ne 'ok' -or $help.data.disabled.Count -ne 0) { throw 'Help check failed' }
  [IO.File]::Move($temp,$archive)
  $hash = (Get-FileHash -LiteralPath $archive).Hash.ToLowerInvariant()
  Set-Content -LiteralPath "$archive.sha256" -Value "$hash  $([IO.Path]::GetFileName($archive))" -Encoding ascii
  Write-Output "PASS verified $($files.Count) files and executable $version"
  Write-Output "$archive $hash"
}
