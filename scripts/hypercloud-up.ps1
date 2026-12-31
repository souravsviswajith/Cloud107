$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot

function New-Cloud107Secret {
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
}

function Protect-EnvFile([string]$Path) {
    if ($env:OS -ne "Windows_NT") { return }
    $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
    $acl = Get-Acl -LiteralPath $Path
    $acl.SetAccessRuleProtection($true, $false)
    $rule = [System.Security.AccessControl.FileSystemAccessRule]::new(
        $identity,
        [System.Security.AccessControl.FileSystemRights]::FullControl,
        [System.Security.AccessControl.AccessControlType]::Allow
    )
    $acl.SetAccessRule($rule)
    Set-Acl -LiteralPath $Path -AclObject $acl
}

function Read-EnvValues([string]$Text) {
    $result = @{}
    foreach ($line in ($Text -split "\r?\n")) {
        if ($line -match '^([A-Za-z_][A-Za-z0-9_]*)=(.*)$') {
            $result[$matches[1]] = $matches[2]
        }
    }
    return $result
}

function Set-EnvValue([hashtable]$Values, [string]$Key, [string]$Value) {
    $Values[$Key] = $Value
}

try {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        throw "Docker is not installed. Install Docker Desktop, start it, and run setup again."
    }
    docker info *> $null
    if ($LASTEXITCODE -ne 0) { throw "Docker Engine is not running. Start Docker Desktop and run setup again." }

    $envPath = Join-Path $repoRoot ".env"
    if (Test-Path -LiteralPath $envPath) {
        $envItem = Get-Item -LiteralPath $envPath -Force
        if (($envItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) { throw ".env must be a regular file, not a symlink or reparse point." }
    }
    $values = @{}
    if (Test-Path -LiteralPath $envPath) {
        $values = Read-EnvValues (Get-Content -Raw -LiteralPath $envPath)
    } else {
        $values.SQL_ADMIN_PASSWORD = New-Cloud107Secret
    }

    if (-not $values.SQL_ADMIN_PASSWORD -or
        $values.SQL_ADMIN_PASSWORD -notmatch '^[A-Za-z0-9_-]{32,}$' -or
        $values.SQL_ADMIN_PASSWORD -match '^(?i:change-this|replace-with|your_)') {
        throw "SQL_ADMIN_PASSWORD must be a valid 32-character-or-longer URL-safe secret. Existing database installations must keep their current admin password."
    }

    $firebaseConfigPath = Join-Path $repoRoot "firebase-applet-config.json"
    if ((-not $values.FIREBASE_API_KEY -or -not $values.FIREBASE_PROJECT_ID) -and (Test-Path -LiteralPath $firebaseConfigPath)) {
        $firebaseConfig = Get-Content -Raw -LiteralPath $firebaseConfigPath | ConvertFrom-Json
        if (-not $values.FIREBASE_API_KEY) { $values.FIREBASE_API_KEY = [string]$firebaseConfig.apiKey }
        if (-not $values.FIREBASE_PROJECT_ID) { $values.FIREBASE_PROJECT_ID = [string]$firebaseConfig.projectId }
        if (-not $values.FIREBASE_AUTH_DOMAIN) { $values.FIREBASE_AUTH_DOMAIN = [string]$firebaseConfig.authDomain }
    }
    if (-not $values.FIREBASE_API_KEY) { $values.FIREBASE_API_KEY = Read-Host "Firebase Web API key" }
    if (-not $values.FIREBASE_PROJECT_ID) { $values.FIREBASE_PROJECT_ID = Read-Host "Firebase Project ID" }
    if (-not $values.FIREBASE_AUTH_DOMAIN) {
        $values.FIREBASE_AUTH_DOMAIN = Read-Host "Firebase Auth domain [$($values.FIREBASE_PROJECT_ID).firebaseapp.com]"
    }
    if (-not $values.FIREBASE_AUTH_DOMAIN) { $values.FIREBASE_AUTH_DOMAIN = "$($values.FIREBASE_PROJECT_ID).firebaseapp.com" }

    if ($values.FIREBASE_API_KEY -notmatch '^[A-Za-z0-9_-]{20,}$' -or
        $values.FIREBASE_PROJECT_ID -notmatch '^[a-z][a-z0-9-]{4,62}$' -or
        $values.FIREBASE_AUTH_DOMAIN -notmatch '^[A-Za-z0-9.-]+$') {
        throw "Firebase API key, Project ID, or Auth domain format is invalid."
    }

    if (-not $values.SQL_MIGRATION_PASSWORD -or
        $values.SQL_MIGRATION_PASSWORD -notmatch '^[A-Za-z0-9_-]{32,}$' -or
        $values.SQL_MIGRATION_PASSWORD -match '^(?i:change-this|replace-with|your_)' -or
        $values.SQL_MIGRATION_PASSWORD -eq $values.SQL_ADMIN_PASSWORD) {
        $values.SQL_MIGRATION_PASSWORD = New-Cloud107Secret
    }
    if (-not $values.SQL_PASSWORD -or
        $values.SQL_PASSWORD -notmatch '^[A-Za-z0-9_-]{32,}$' -or
        $values.SQL_PASSWORD -match '^(?i:change-this|replace-with|your_)' -or
        $values.SQL_PASSWORD -eq $values.SQL_ADMIN_PASSWORD -or
        $values.SQL_PASSWORD -eq $values.SQL_MIGRATION_PASSWORD) {
        $values.SQL_PASSWORD = New-Cloud107Secret
    }
    if (-not $values.C107_PLANNER_SHARED_SECRET -or
        $values.C107_PLANNER_SHARED_SECRET -notmatch '^[A-Za-z0-9_-]{32,}$' -or
        $values.C107_PLANNER_SHARED_SECRET -match '^(?i:change-this|replace-with|your_)' -or
        $values.C107_PLANNER_SHARED_SECRET -eq $values.SQL_ADMIN_PASSWORD -or
        $values.C107_PLANNER_SHARED_SECRET -eq $values.SQL_MIGRATION_PASSWORD -or
        $values.C107_PLANNER_SHARED_SECRET -eq $values.SQL_PASSWORD) {
        $values.C107_PLANNER_SHARED_SECRET = New-Cloud107Secret
    }

    if (-not $values.SQL_DB_NAME) { $values.SQL_DB_NAME = "cloud107" }
    if ($values.SQL_DB_NAME -notmatch '^[A-Za-z0-9_]{1,63}$') { throw "SQL_DB_NAME must contain only letters, numbers, and underscores." }
    Set-EnvValue $values "SQL_ADMIN_USER" "postgres"
    Set-EnvValue $values "SQL_USER" "cloud107_app"
    Set-EnvValue $values "SQL_HOST" "postgres"
    Set-EnvValue $values "C107_PLANNER_ENDPOINT" "http://core107-planner:5107"
    if (-not $values.APP_URL) { $values.APP_URL = "http://localhost:3000" }
    if (-not $values.C107_ALLOWED_ORIGINS) { $values.C107_ALLOWED_ORIGINS = $values.APP_URL }

    $lines = @("# Generated by Cloud107 setup. Do not commit or share this file.")
    foreach ($key in ($values.Keys | Sort-Object)) {
        $value = [string]$values[$key]
        if ($value.Contains("`n") -or $value.Contains("`r")) { throw "Invalid newline in .env value: $key" }
        $lines += "$key=$value"
    }
    $content = ($lines -join "`n") + "`n"
    $encoding = New-Object System.Text.UTF8Encoding($false)
    $temporaryPath = $envPath + "." + [Guid]::NewGuid().ToString("N") + ".tmp"
    [System.IO.File]::WriteAllText($temporaryPath, $content, $encoding)
    Move-Item -LiteralPath $temporaryPath -Destination $envPath -Force
    Protect-EnvFile -Path $envPath

    Write-Host "Validating Docker Compose configuration..."
    docker compose config --quiet
    if ($LASTEXITCODE -ne 0) { throw "Docker Compose configuration is invalid. Review .env and docker-compose.yml." }

    Write-Host "Building and starting Cloud107, PostgreSQL, least-privilege roles, migrations, and Core107..."
    docker compose up --build -d
    if ($LASTEXITCODE -ne 0) { throw "Cloud107 could not start. Inspect logs with: docker compose logs --tail=200" }

    $ready = $false
    for ($attempt = 1; $attempt -le 30; $attempt++) {
        try {
            $response = Invoke-WebRequest -Uri "http://127.0.0.1:3000/api/v1/health" -TimeoutSec 3 -UseBasicParsing
            if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 300) { $ready = $true; break }
        } catch { Start-Sleep -Seconds 2 }
    }
    if (-not $ready) {
        Write-Warning "Inspect logs with: docker compose logs --tail=200 cloud107 core107-planner postgres cloud107-db-bootstrap cloud107-migrate"
        throw "Cloud107 startup health check failed."
    }

    Write-Host "Cloud107 is running at http://localhost:3000"
    Start-Process "http://localhost:3000"
}
finally {
    Pop-Location
}
