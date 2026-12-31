<#
.SYNOPSIS
GPU driver and AI runtime provisioning is intentionally disabled until exact
vendor URLs, SHA-256 digests, publisher checks, and supported driver versions
are pinned for the target GPU and Windows image.
#>
$ErrorActionPreference = "Stop"
Write-Warning "GPU and AI tool provisioning skipped. No unverified driver, CUDA, cuDNN, Ollama, or Python installer will be executed."
Write-Warning "Add vendor-published hashes and Authenticode publisher checks for the selected GPU image before enabling this stage."
return
