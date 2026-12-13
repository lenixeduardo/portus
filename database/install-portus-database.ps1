[CmdletBinding()]
param(
  [string]$PostgresBin = "$env:ProgramFiles\PostgreSQL\18\bin",
  [Alias("Host")]
  [string]$DatabaseHost = "127.0.0.1",
  [int]$Port = 5432,
  [string]$AdminUser = "postgres",
  [string]$DatabaseName = "portus",
  [string]$AppUser = "portus_admin",
  [switch]$MigrationsOnly,
  [switch]$SeedDevAdmin,
  [switch]$ResetDevAdminPassword,
  [switch]$SkipTests,
  [switch]$SkipAppConfiguration
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$psql = Join-Path $PostgresBin "psql.exe"
. (Join-Path $PSScriptRoot "portus-psql-preflight.ps1")

function Assert-Identifier([string]$Value, [string]$Label) {
  if ($Value -notmatch '^[A-Za-z][A-Za-z0-9_]{0,62}$') {
    throw "$Label deve começar com letra e conter somente letras, números ou _."
  }
}

function Read-PlainPassword([string]$Prompt) {
  $secure = Read-Host $Prompt -AsSecureString
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}

function Write-Utf8NoBom([string]$Path, [string]$Value) {
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [IO.File]::WriteAllText($Path, $Value, $utf8NoBom)
}

function Invoke-Psql([string]$User, [string]$Password, [string]$Database, [string[]]$Arguments) {
  $env:PGPASSWORD = $Password
  & $psql -h $DatabaseHost -p $Port -U $User -d $Database -v ON_ERROR_STOP=1 @Arguments
  if ($LASTEXITCODE -ne 0) { throw "psql falhou (código $LASTEXITCODE)." }
}

try {
  $psqlProblem = Get-PortusPsqlValidationError -BinPath $PostgresBin -CheckVersion
  if ($psqlProblem) { throw $psqlProblem }
  Assert-Identifier $DatabaseName "Nome do banco"
  Assert-Identifier $AppUser "Usuário da aplicação"

  if ($SeedDevAdmin -and $DatabaseHost -notin @("127.0.0.1", "localhost", "::1", "[::1]")) {
    throw "-SeedDevAdmin está restrito ao PostgreSQL local. Não habilite a senha admin/admin em servidor remoto."
  }
  if ($ResetDevAdminPassword -and -not $SeedDevAdmin) {
    throw "-ResetDevAdminPassword exige -SeedDevAdmin. Isso evita alterações acidentais na conta Master."
  }

  Write-Host "Instalação do banco central PORTUS" -ForegroundColor Cyan
  $adminPassword = if ($env:PORTUS_SETUP_ADMIN_PASSWORD) {
    $env:PORTUS_SETUP_ADMIN_PASSWORD
  } else {
    Read-PlainPassword "Senha do administrador PostgreSQL ($AdminUser)"
  }
  if ([string]::IsNullOrWhiteSpace($adminPassword)) { throw "A senha do administrador PostgreSQL não pode ser vazia." }
  $appPassword = $null
  if (-not $MigrationsOnly) {
    $appPassword = if ($env:PORTUS_SETUP_APP_PASSWORD) {
      $env:PORTUS_SETUP_APP_PASSWORD
    } else {
      Read-PlainPassword "Senha para o usuário $AppUser"
    }
    if ([string]::IsNullOrWhiteSpace($appPassword)) { throw "A senha do usuário da aplicação não pode ser vazia." }
    if (-not $env:PORTUS_SETUP_APP_PASSWORD) {
      $confirm = Read-PlainPassword "Confirme a senha para $AppUser"
      if ($appPassword -cne $confirm) { throw "As senhas do usuário da aplicação não coincidem." }
    }
  }

  # Cria role e banco somente se ausentes. O comando é seguro contra SQL injection
  # porque os identificadores são validados e os valores são enviados pelo psql.
  if (-not $MigrationsOnly) {
  $bootstrapSql = @'
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'app_user', :'app_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app_user') \gexec
ALTER ROLE :"app_user" LOGIN PASSWORD :'app_password';
SELECT format('CREATE DATABASE %I', :'db_name')
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'db_name') \gexec
'@
  $bootstrapFile = Join-Path ([IO.Path]::GetTempPath()) ("portus-bootstrap-" + [guid]::NewGuid() + ".sql")
  Write-Utf8NoBom $bootstrapFile $bootstrapSql
  try {
    Invoke-Psql $AdminUser $adminPassword "postgres" @("-v", "app_user=$AppUser", "-v", "app_password=$appPassword", "-v", "db_name=$DatabaseName", "-f", $bootstrapFile)
  } finally { Remove-Item $bootstrapFile -Force -ErrorAction SilentlyContinue }
  }

  # As migrations precisam do administrador: a migration de segurança revoga os
  # privilégios implícitos e a credencial operacional jamais é usada para instalar.
  $migrationState = "CREATE TABLE IF NOT EXISTS portus_schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());"
  Invoke-Psql $AdminUser $adminPassword $DatabaseName @("-c", $migrationState)
  Get-ChildItem (Join-Path $PSScriptRoot "migrations") -Filter "*.sql" | Sort-Object Name | ForEach-Object {
    $name = $_.Name
    $exists = & $psql -h $DatabaseHost -p $Port -U $AdminUser -d $DatabaseName -tA -v ON_ERROR_STOP=1 -c "SELECT EXISTS (SELECT 1 FROM portus_schema_migrations WHERE name = '$name');"
    if ($LASTEXITCODE -ne 0) { throw "Não foi possível consultar o estado da migration $name." }
    if ($exists.Trim() -eq "t") { Write-Host "Migration já aplicada: $name"; return }
    Invoke-Psql $AdminUser $adminPassword $DatabaseName @("-f", $_.FullName)
    Invoke-Psql $AdminUser $adminPassword $DatabaseName @("-c", "INSERT INTO portus_schema_migrations (name) VALUES ('$name');")
    Write-Host "Migration aplicada: $name" -ForegroundColor Green
  }

  # Falha explicitamente se o registro de migrations divergir do schema físico.
  # Não exige credenciais administrativas no aplicativo cliente.
  $schemaCheck = @'
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'batches'
       AND column_name = 'completed'
  ) THEN
    RAISE EXCEPTION 'PORTUS: batches.completed ausente. Atualize a migration 012 no servidor.';
  END IF;

  IF to_regprocedure('public.set_batch_completed(bigint,bigint,bigint,bigint,boolean)') IS NULL
     OR to_regprocedure('public.supervisor_finalize_batch(bigint,bigint,bigint,bigint)') IS NULL
     OR to_regprocedure('public.ensure_station(text,text,text)') IS NULL THEN
    RAISE EXCEPTION 'PORTUS: funcoes da migration 012 ausentes na base central.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'active'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'barcode_value'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'sector_code'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'laboratory_profile'
  ) OR to_regprocedure('public.portus_save_product(bigint,text,text,text)') IS NULL
    OR to_regprocedure('public.portus_delete_product(bigint,text)') IS NULL THEN
    RAISE EXCEPTION 'PORTUS: cadastro central incompleto; aplique a migration 013.';
  END IF;

  IF to_regclass('public.portus_station_settings') IS NULL
     OR to_regclass('public.portus_station_equipment_profiles') IS NULL
     OR to_regclass('public.portus_audit_log') IS NULL
     OR to_regclass('public.portus_auto_exports') IS NULL
     OR to_regclass('public.portus_legacy_import_ledger') IS NULL THEN
    RAISE EXCEPTION 'PORTUS: esquema de estacoes/auditoria incompleto; aplique a migration 014.';
  END IF;
END;
$$;
'@
  Invoke-Psql $AdminUser $adminPassword $DatabaseName @("-c", $schemaCheck)

  # Os setores e aplicações também precisam ser semeados quando o operador
  # pede explicitamente um usuário de desenvolvimento ao atualizar migrations.
  if (-not $MigrationsOnly -or $SeedDevAdmin) {
    Invoke-Psql $AdminUser $adminPassword $DatabaseName @("-f", (Join-Path $PSScriptRoot "seed\reference.sql"))
  }

  if ($SeedDevAdmin) {
    Write-Warning "DESENVOLVIMENTO SOMENTE: senha admin/admin. Não utilize este usuário em produção ou PostgreSQL exposto à rede."
    Invoke-Psql $AdminUser $adminPassword $DatabaseName @("-f", (Join-Path $PSScriptRoot "seed\development_admin.sql"))
    Write-Host "Usuário de desenvolvimento admin criado se estava ausente; credenciais preexistentes não foram alteradas." -ForegroundColor Yellow
    if ($ResetDevAdminPassword) {
      Invoke-Psql $AdminUser $adminPassword $DatabaseName @("-f", (Join-Path $PSScriptRoot "seed\development_admin_reset.sql"))
      Write-Warning "Senha do Master local admin redefinida explicitamente para admin. Troque-a antes de qualquer implantação real."
    }
  }

  # Credencial de runtime: leitura e captura técnica estritamente necessárias;
  # alterações de lote passam somente pelas funções de domínio. A sincronização
  # de identidade precisa inserir/atualizar usuários e suas permissões centrais.
  if (-not $MigrationsOnly) {
  $grantSql = @'
GRANT USAGE ON SCHEMA public TO :"app_user";
GRANT SELECT ON ALL TABLES IN SCHEMA public TO :"app_user";
GRANT INSERT ON TABLE portus_audit_log TO :"app_user";
GRANT INSERT, UPDATE ON TABLE capture_sessions TO :"app_user";
GRANT INSERT, UPDATE ON TABLE users, user_sector_permissions, application_sector_permissions TO :"app_user";
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :"app_user";
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO :"app_user";
'@
  $grantFile = Join-Path ([IO.Path]::GetTempPath()) ("portus-grants-" + [guid]::NewGuid() + ".sql")
  Write-Utf8NoBom $grantFile $grantSql
  try { Invoke-Psql $AdminUser $adminPassword $DatabaseName @("-v", "app_user=$AppUser", "-f", $grantFile) }
  finally { Remove-Item $grantFile -Force -ErrorAction SilentlyContinue }
  }

  # Apply monitor grants on both existing and new installations; no new DB or password.
  $colorGrantSql = @'
GRANT USAGE ON SCHEMA portus_color, color_monitor TO :"app_user";
GRANT SELECT ON portus_color.open_batch_readings TO :"app_user";
GRANT SELECT ON portus_color.completed_batch_readings TO :"app_user";
GRANT SELECT ON ALL TABLES IN SCHEMA color_monitor TO :"app_user";
GRANT INSERT ON color_monitor.profiles, color_monitor.stage_profiles, color_monitor.stage_predictions, color_monitor.stage_alarms, color_monitor.stage_attendance TO :"app_user";
GRANT INSERT ON color_monitor.snapshots, color_monitor.predictions, color_monitor.alarms, color_monitor.attendance TO :"app_user";
-- pg_dump reads sequence values; USAGE alone does not authorize SELECT.
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA color_monitor TO :"app_user";
-- Migrations run as the administrative role; cover its future sequences.
ALTER DEFAULT PRIVILEGES IN SCHEMA color_monitor GRANT USAGE, SELECT ON SEQUENCES TO :"app_user";
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO :"app_user";
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON SEQUENCES TO :"app_user";
GRANT INSERT, DELETE ON color_monitor.simulation_runs TO :"app_user";
GRANT SELECT ON caramel_cycle, caramel_point, caramel_request, caramel_reference TO :"app_user";
GRANT EXECUTE ON FUNCTION portus_save_product_with_color(bigint,text,text,text,numeric,numeric) TO :"app_user";
GRANT SELECT ON caramelo_batch_stages, caramelo_stage_completions TO :"app_user";
GRANT EXECUTE ON FUNCTION portus_advance_caramelo_stage(BIGINT, BIGINT, INTEGER) TO :"app_user";
'@
  $colorGrantFile = Join-Path ([IO.Path]::GetTempPath()) ("portus-color-grants-" + [guid]::NewGuid() + ".sql")
  Write-Utf8NoBom $colorGrantFile $colorGrantSql
  try { Invoke-Psql $AdminUser $adminPassword $DatabaseName @("-v", "app_user=$AppUser", "-f", $colorGrantFile) }
  finally { Remove-Item $colorGrantFile -Force -ErrorAction SilentlyContinue }

  if (-not $MigrationsOnly) {
    Invoke-Psql $AppUser $appPassword $DatabaseName @("-c", "SELECT current_database() AS database, current_user AS user;")
  }
  if (-not $SkipTests -and -not $MigrationsOnly) {
    Get-ChildItem (Join-Path $PSScriptRoot "tests") -Filter "00[12]_*.sql" | Sort-Object Name | ForEach-Object {
      Invoke-Psql $AdminUser $adminPassword $DatabaseName @("-f", $_.FullName)
    }
  }
  if ($MigrationsOnly) {
    Write-Host "Migrations do PORTUS atualizadas com sucesso." -ForegroundColor Green
  } else {
    if (-not $SkipAppConfiguration) {
      $encodedUser = [Uri]::EscapeDataString($AppUser)
      $encodedPassword = [Uri]::EscapeDataString($appPassword)
      $uriHost = if ($DatabaseHost.Contains(":")) { "[$DatabaseHost]" } else { $DatabaseHost }
      $connectionString = "postgresql://${encodedUser}:${encodedPassword}@${uriHost}:${Port}/${DatabaseName}"
      [Environment]::SetEnvironmentVariable("PORTUS_DATABASE_URL", $connectionString, "User")
      [Environment]::SetEnvironmentVariable("PORTUS_DATABASE_MODE", "central", "User")
      $env:PORTUS_DATABASE_URL = $connectionString
      $env:PORTUS_DATABASE_MODE = "central"
      $configDirectory = Join-Path $env:LOCALAPPDATA "PORTUS"
      $configPath = Join-Path $configDirectory "database-config.json"
      New-Item -ItemType Directory -Path $configDirectory -Force | Out-Null
      $configJson = @{
        PORTUS_DATABASE_URL = $connectionString
        PORTUS_DATABASE_MODE = "central"
      } | ConvertTo-Json
      Write-Utf8NoBom $configPath $configJson
      Write-Host "Configuração do PORTUS salva para o usuário atual do Windows." -ForegroundColor Green
      Write-Host "Arquivo de conexão salvo em $configPath." -ForegroundColor Green
      # Registrar apenas no primeiro provisionamento o IP IPv4 do servidor,
      # sem credenciais e sem sobrescrever a referencia de outra instalacao.
      $ipCheck = $null
      if ([System.Net.IPAddress]::TryParse($DatabaseHost, [ref]$ipCheck) -and
          $ipCheck.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork -and
          -not (Test-Path -LiteralPath (Join-Path $configDirectory "server-endpoint.json"))) {
        try {
          & (Join-Path $PSScriptRoot "check-portus-server-network.ps1") -ServerIp $DatabaseHost -Port $Port -DatabaseName $DatabaseName -RegisterFirstInstallation
          if ($LASTEXITCODE -ne 0 -and $null -ne $LASTEXITCODE) { throw "Verificacao de IP falhou." }
        } catch { Write-Warning ("IP do servidor ainda nao registrado: " + $_.Exception.Message) }
      }

      Write-Host "Feche e reabra o PORTUS caso ele já estivesse em execução." -ForegroundColor Yellow
    }
    Write-Host "Banco PORTUS pronto para uso em $DatabaseHost`:$Port/$DatabaseName." -ForegroundColor Green
  }
} finally {
  Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:PORTUS_SETUP_ADMIN_PASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:PORTUS_SETUP_APP_PASSWORD -ErrorAction SilentlyContinue
}
