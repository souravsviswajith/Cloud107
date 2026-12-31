<#
.SYNOPSIS
Developer toolchain provisioning is intentionally disabled until the project
ships a reviewed, version-pinned package manifest with verified package hashes.
#>
$ErrorActionPreference = "Stop"
Write-Warning "Developer toolchain provisioning skipped. Unpinned Chocolatey package installation is not permitted in the golden-image build."
Write-Warning "Add a reviewed package lock with exact versions and integrity metadata before enabling this stage."
return
