# Start in a dedicated server account; configure its environment securely first.
$ErrorActionPreference = 'Stop'
foreach ($key in @('PORTUS_COLOR_DATABASE_URL','PORTUS_COLOR_STORE_URL','PORTUS_COLOR_POLL_SECONDS')) {
  if (-not [Environment]::GetEnvironmentVariable($key,'Process')) {
    $value = [Environment]::GetEnvironmentVariable($key,'User')
    if ($value) { [Environment]::SetEnvironmentVariable($key,$value,'Process') }
  }
}
$node = Join-Path (Split-Path -Parent $PSScriptRoot) 'node.exe'
if (-not (Test-Path -LiteralPath $node)) { throw 'Packaged Node runtime not found' }
& $node (Join-Path $PSScriptRoot 'service.mjs')
exit $LASTEXITCODE
