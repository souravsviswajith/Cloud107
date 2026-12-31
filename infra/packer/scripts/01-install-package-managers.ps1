<#
.SYNOPSIS
Optional package-manager bootstrap. Disabled unless an operator supplies a
trusted SHA-256 digest for the exact upstream installer script.
#>
$ErrorActionPreference = "Stop"

$expectedSha256 = $env:CLOUD107_CHOCOLATEY_INSTALL_SCRIPT_SHA256
if ([string]::IsNullOrWhiteSpace($expectedSha256)) {
    Write-Warning "Chocolatey bootstrap skipped: no pinned installer SHA-256 was supplied."
    return
}
if ($expectedSha256 -notmatch '^[A-Fa-f0-9]{64}$') {
    throw "CLOUD107_CHOCOLATEY_INSTALL_SCRIPT_SHA256 must be a 64-character SHA-256 hex digest."
}

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$installerPath = Join-Path $env:TEMP "cloud107-chocolatey-install.ps1"
Invoke-WebRequest -Uri "https://community.chocolatey.org/install.ps1" -OutFile $installerPath
$actualSha256 = (Get-FileHash -Path $installerPath -Algorithm SHA256).Hash
if (-not [string]::Equals($actualSha256, $expectedSha256, [StringComparison]::OrdinalIgnoreCase)) {
    Remove-Item -LiteralPath $installerPath -Force
    throw "Chocolatey installer SHA-256 mismatch. Installer was not executed."
}

# Execute the locally verified file; never pipe remote content into IEX.
& $installerPath
if ($LASTEXITCODE -ne 0) {
    throw "Verified Chocolatey installer returned a non-zero exit code."
}
$env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" +
    [Environment]::GetEnvironmentVariable("Path", "User")

Write-Host "Verified package-manager bootstrap completed."
