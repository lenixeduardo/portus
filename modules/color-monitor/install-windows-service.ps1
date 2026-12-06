# Run elevated on the PORTUS server, after applying migrations. No database creation.
[CmdletBinding()]
param([switch]$Remove)
$ErrorActionPreference='Stop'
$principal=New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if(-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Execute como administrador.'}
$name='PortusColorMonitor'
$root=Join-Path $env:ProgramData 'PORTUS-ColorService'
$existing=Get-Service -Name $name -ErrorAction SilentlyContinue
if($Remove){
 if($existing){Stop-Service $name -ErrorAction Stop; & sc.exe delete $name | Out-Null;if($LASTEXITCODE -ne 0){throw 'Falha ao remover serviço.'}}
 Write-Host 'Serviço removido. Pasta protegida preservada para revisão administrativa.';return
}
if($existing){throw 'Serviço já instalado. Remova explicitamente antes de reinstalar/atualizar.'}
$runtime=Split-Path -Parent $PSScriptRoot
foreach($path in @('node.exe','color-monitor/service.mjs','color-monitor/PortusColorService.exe','node_modules/pg/package.json')){
 if(-not(Test-Path (Join-Path $runtime $path))){throw "Runtime ausente: $path"}
}
if(Test-Path $root){throw 'Pasta de instalação anterior existe. Revise e mova/remova manualmente antes de reinstalar.'}
$secret=Read-Host 'URL PostgreSQL existente (credencial exclusiva do serviço, mesmo banco)' -AsSecureString
$ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
try{
 $url=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
 if($url -notmatch '^postgres(ql)?://'){throw 'URL inválida.'}
 New-Item -ItemType Directory -Path $root | Out-Null
 & icacls.exe $root /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' '*S-1-5-19:(OI)(CI)RX' | Out-Null
 if($LASTEXITCODE -ne 0){throw 'Falha nas ACLs; não iniciar serviço.'}
 Add-Type -AssemblyName System.Security
 $bytes=[Text.Encoding]::UTF8.GetBytes($url)
 $encrypted=[Security.Cryptography.ProtectedData]::Protect($bytes,$null,[Security.Cryptography.DataProtectionScope]::LocalMachine)
 [Array]::Clear($bytes,0,$bytes.Length)
 [IO.File]::WriteAllBytes((Join-Path $root 'connection.dpapi'),$encrypted)
 Copy-Item -LiteralPath $runtime -Destination (Join-Path $root 'runtime') -Recurse
 Copy-Item (Join-Path $PSScriptRoot 'PortusColorService.exe') (Join-Path $root 'PortusColorService.exe')
 New-Item -ItemType File -Path (Join-Path $root 'status.txt') | Out-Null
 & icacls.exe (Join-Path $root 'status.txt') /grant:r '*S-1-5-19:M' | Out-Null
 if($LASTEXITCODE -ne 0){throw 'Falha ACL status.'}
 $exe=Join-Path $root 'PortusColorService.exe'
 & sc.exe create $name binPath= ('"'+$exe+'"') start= delayed-auto obj= 'NT AUTHORITY\LocalService' | Out-Null
 if($LASTEXITCODE -ne 0){throw 'Falha ao registrar serviço.'}
 & sc.exe failure $name reset= 86400 actions= restart/15000/restart/30000/restart/60000 | Out-Null
 if($LASTEXITCODE -ne 0){throw 'Falha ao configurar recuperação.'}
 Start-Service $name
 Get-Service $name
} finally {[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr);Remove-Variable url -ErrorAction SilentlyContinue}
