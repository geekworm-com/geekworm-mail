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
  $test = Join-Path (Split-Path -Parent $stage) "unpack-$([guid]::NewGuid())"
  [IO.Compression.ZipFile]::CreateFromDirectory($stage,$temp)
  [IO.Compression.ZipFile]::ExtractToDirectory($temp,$test)
  $files = Get-ChildItem -LiteralPath $stage -File
  if ($files.Count -ne $(if ($variant -eq 'lite') {5} else {4}) -or (Get-ChildItem -LiteralPath $test -Recurse -Force).Count -ne $files.Count) { throw 'Unexpected package contents' }
  if ((Get-FileHash (Join-Path $test 'INSTALL.md')).Hash -ne (Get-FileHash packaging/INSTALL.md).Hash) { throw 'Wrong installation guide' }
  foreach ($file in $files) {
    $actual = Get-FileHash -LiteralPath (Join-Path $test $file.Name)
    if ($actual.Hash -ne (Get-FileHash -LiteralPath $file.FullName).Hash) { throw "Mismatch: $($file.Name)" }
  }
  $bin = Join-Path $test 'geekworm-mail.exe'
  $installer = Start-Process -FilePath (Join-Path $test 'install.exe') -ArgumentList '--check' -Wait -PassThru -WindowStyle Hidden
  if ($installer.ExitCode -ne 0) { throw 'Installer preflight failed' }
  $prefix = @()
  if ($variant -eq 'lite') {
    if (Test-Path -LiteralPath $bin) { throw 'Unexpected bundled runtime' }
    $bin = (Get-Command node.exe).Source
    $prefix = @(Join-Path $test 'geekworm-mail.cjs')
    $wrapper = Join-Path $test 'geekworm-mail.cmd'
    if ((& $wrapper --version --json | ConvertFrom-Json).data.version -ne $version) { throw 'Launcher failed' }
  }
  $licenses = & $bin @prefix --licenses
  if ($LASTEXITCODE -or !($licenses -match '@modelcontextprotocol/sdk') -or !($licenses -match 'Anthropic')) { throw 'Missing license notices' }
  $info = & $bin @prefix --version --json | ConvertFrom-Json
  if ($info.data.version -ne $version) { throw 'Version mismatch' }
  $help = & $bin @prefix --help --json | ConvertFrom-Json
  if ($help.status -ne 'ok' -or $help.data.disabled.Count -ne 0) { throw 'Help check failed' }
  $server = (& $bin @prefix --mcp-config | ConvertFrom-Json).mcpServers.geekworm_mail
  if ($LASTEXITCODE -or $server.command -ne $bin -or ($server.args -join '|') -ne (($prefix + 'mcp') -join '|')) { throw 'MCP config mismatch' }
  [IO.File]::Move($temp,$archive)
  $hash = (Get-FileHash -LiteralPath $archive).Hash.ToLowerInvariant()
  Write-Output "PASS verified $($files.Count) files and executable $version"
  Write-Output "$archive $hash"
}
