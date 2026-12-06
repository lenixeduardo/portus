# Run as the Windows user that opens PORTUS; does not touch the central config.
$ErrorActionPreference = 'Stop'
$secret = Read-Host 'Dedicated SELECT-only PostgreSQL URL' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
try {
  $url = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  if ($url -notmatch '^postgres(ql)?://') { throw 'Invalid PostgreSQL URL' }
  [Environment]::SetEnvironmentVariable('PORTUS_COLOR_DASHBOARD_URL', $url, 'User')
  Write-Host 'Dedicated connection saved for this Windows user. Restart PORTUS.'
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  Remove-Variable url -ErrorAction SilentlyContinue
}
