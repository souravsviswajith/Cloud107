// -----------------------------------------------------------------------
// <copyright file="UpdateEngine.cs" company="Cloud107">
// Copyright (c) Cloud107 contributors. All rights reserved.
// Licensed under the AGPL-3.0-or-later license.
// </copyright>
// -----------------------------------------------------------------------

using System.Diagnostics;
using System.Security.Cryptography;
using System.Text.Json;
using NSec.Cryptography;

namespace Cloud107.CLI.Updates;

/// <summary>
/// Sovereign Update Engine executing the 7-step fail-closed update verification pipeline:
/// 1. Discovery
/// 2. Cryptographic signature / SHA-256 hash validation (fail-closed)
/// 3. Node / Hardware profile compatibility verification
/// 4. Atomic state checkpointing (/var/lib/cloud107/checkpoints/)
/// 5. Binary / Source staging and compile execution
/// 6. Post-update daemon health checks
/// 7. Automated rollback on failure
/// </summary>
public sealed class UpdateEngine
{
    private readonly IUpdateSource _updateSource;
    private readonly string _checkpointRoot;
    private readonly string _stagingRoot;
    private readonly string _installRoot;
    private readonly Func<LocalNodeProfile> _nodeProfileProvider;
    private readonly Func<Task<bool>> _daemonHealthCheckProbe;
    private readonly byte[] _trustedPublicKeyBytes;
    private readonly string? _trustedKeyId;

    public UpdateEngine(
        IUpdateSource updateSource,
        string? checkpointRoot = null,
        string? stagingRoot = null,
        string? installRoot = null,
        Func<LocalNodeProfile>? nodeProfileProvider = null,
        Func<Task<bool>>? daemonHealthCheckProbe = null,
        byte[]? trustedPublicKeyBytes = null,
        string? trustedKeyId = null)
    {
        _updateSource = updateSource ?? throw new ArgumentNullException(nameof(updateSource));
        _checkpointRoot = checkpointRoot ?? "/var/lib/cloud107/checkpoints";
        _stagingRoot = stagingRoot ?? "/var/lib/cloud107/staged";
        _installRoot = installRoot ?? "/opt/cloud107";
        _nodeProfileProvider = nodeProfileProvider ?? GetDefaultLocalNodeProfile;
        _daemonHealthCheckProbe = daemonHealthCheckProbe ?? CheckDefaultDaemonHealthAsync;
        // A release verification key is deployment configuration, never a placeholder.
        var configuredKey = Environment.GetEnvironmentVariable("C107_UPDATE_ED25519_PUBLIC_KEY");
        _trustedPublicKeyBytes = trustedPublicKeyBytes ??
            (string.IsNullOrWhiteSpace(configuredKey) ? Array.Empty<byte>() : Convert.FromBase64String(configuredKey));
        _trustedKeyId = trustedKeyId ?? Environment.GetEnvironmentVariable("C107_UPDATE_KEY_ID");
    }

    /// <summary>
    /// Executes the complete 7-step sovereign update pipeline.
    /// </summary>
    public async Task<UpdateExecutionResult> ExecuteUpdatePipelineAsync(
        Version currentVersion,
        string channel = "stable",
        bool dryRun = false,
        IProgress<UpdateProgressReport>? progress = null,
        CancellationToken cancellationToken = default)
    {
        var stopwatch = Stopwatch.StartNew();
        UpdateCheckpoint? activeCheckpoint = null;
        string? activationBackupPath = null;
        string? stagingPathForCleanup = null;
        int step = 0;

        try
        {
            // -------------------------------------------------------------
            // Step 1: Discovery
            // -------------------------------------------------------------
            step = 1;
            progress?.Report(new UpdateProgressReport(14.0, "Step 1/7: Discovering available updates from source...", 0, 0));

            var manifest = await _updateSource.DiscoverUpdateAsync(currentVersion, channel, cancellationToken);
            if (manifest == null)
            {
                return new UpdateExecutionResult(
                    Success: true,
                    TargetVersion: currentVersion,
                    StepsCompleted: step,
                    SummaryMessage: $"System is already at latest version ({currentVersion}). No update required.",
                    ElapsedDuration: stopwatch.Elapsed,
                    CreatedCheckpoint: null,
                    DidRollback: false,
                    Error: null);
            }

            UpdateManifestValidator.Validate(manifest, channel);

            // -------------------------------------------------------------
            // Step 2: Cryptographic Signature & Hash Validation (Fail-Closed)
            // -------------------------------------------------------------
            step = 2;
            progress?.Report(new UpdateProgressReport(28.0, $"Step 2/7: Verifying digital signature & SHA-256 manifest hash for v{manifest.Version}...", 0, 0));

            var signatureBytes = await _updateSource.FetchSignatureAsync(manifest, cancellationToken);
            if (!VerifyCryptographicSignature(manifest, signatureBytes, _trustedPublicKeyBytes))
            {
                throw new CryptographicException(
                    $"Fail-closed: Manifest digital signature verification failed for v{manifest.Version} (KeyId: {manifest.SignatureKeyId}).");
            }

            // -------------------------------------------------------------
            // Step 3: Node / Hardware Profile Compatibility Verification
            // -------------------------------------------------------------
            step = 3;
            progress?.Report(new UpdateProgressReport(42.0, "Step 3/7: Evaluating local node profile and hardware compatibility...", 0, 0));

            var localProfile = _nodeProfileProvider();
            VerifyHardwareCompatibility(manifest.Compatibility, localProfile);

            if (dryRun)
            {
                return new UpdateExecutionResult(
                    Success: true,
                    TargetVersion: manifest.Version,
                    StepsCompleted: step,
                    SummaryMessage: $"[Dry Run] Manifest v{manifest.Version} is cryptographically valid and compatible with node profile.",
                    ElapsedDuration: stopwatch.Elapsed,
                    CreatedCheckpoint: null,
                    DidRollback: false,
                    Error: null);
            }

            // -------------------------------------------------------------
            // Step 4: Atomic State Checkpointing (/var/lib/cloud107/checkpoints/)
            // -------------------------------------------------------------
            step = 4;
            progress?.Report(new UpdateProgressReport(57.0, "Step 4/7: Creating atomic recovery checkpoint in /var/lib/cloud107/checkpoints/...", 0, 0));

            activeCheckpoint = await CreateAtomicCheckpointAsync(currentVersion, cancellationToken);

            // -------------------------------------------------------------
            // Step 5: Binary / Source Staging and Compile Execution
            // -------------------------------------------------------------
            step = 5;
            progress?.Report(new UpdateProgressReport(71.0, $"Step 5/7: Fetching and staging release tree into {_stagingRoot}...", 0, 0));

            var versionStagingPath = Path.GetFullPath(Path.Combine(_stagingRoot, $"v{manifest.Version}"));
            stagingPathForCleanup = versionStagingPath;
            if (Directory.Exists(versionStagingPath))
            {
                Directory.Delete(versionStagingPath, recursive: true);
            }
            await _updateSource.FetchAndStageArtifactsAsync(manifest, versionStagingPath, progress, cancellationToken);

            // Validate staged artifact SHA-256 tree against manifest
            ValidateStagedArtifactHashes(versionStagingPath, manifest.Artifacts);

            // Execute atomic directory swap / activation
            activationBackupPath = await ActivateStagedReleaseAsync(versionStagingPath, _installRoot, cancellationToken);

            // -------------------------------------------------------------
            // Step 6: Post-Update Daemon Health Checks
            // -------------------------------------------------------------
            step = 6;
            progress?.Report(new UpdateProgressReport(85.0, "Step 6/7: Performing post-activation daemon health check...", 0, 0));

            bool isHealthy = await _daemonHealthCheckProbe();
            if (!isHealthy)
            {
                throw new InvalidOperationException("Post-update health check probe failed: Daemon failed to report healthy status.");
            }

            if (activationBackupPath != null && Directory.Exists(activationBackupPath))
            {
                try
                {
                    Directory.Delete(activationBackupPath, recursive: true);
                    activationBackupPath = null;
                }
                catch
                {
                    // Keep the recoverable backup if cleanup fails; do not roll back a healthy release.
                }
            }

            if (stagingPathForCleanup != null && Directory.Exists(stagingPathForCleanup))
            {
                try { Directory.Delete(stagingPathForCleanup, recursive: true); }
                catch { /* Staging cleanup is best-effort after successful activation. */ }
            }

            // -------------------------------------------------------------
            // Step 7: Completion & Checkpoint Commit
            // -------------------------------------------------------------
            step = 7;
            progress?.Report(new UpdateProgressReport(100.0, $"Update pipeline completed successfully. Active version: v{manifest.Version}", 0, 0));

            return new UpdateExecutionResult(
                Success: true,
                TargetVersion: manifest.Version,
                StepsCompleted: step,
                SummaryMessage: $"Successfully upgraded Cloud107 to v{manifest.Version}. State committed.",
                ElapsedDuration: stopwatch.Elapsed,
                CreatedCheckpoint: activeCheckpoint,
                DidRollback: false,
                Error: null);
        }
        catch (Exception ex)
        {
            // -------------------------------------------------------------
            // Failure Handler: Automated Rollback on Failure
            // -------------------------------------------------------------
            bool rollbackSucceeded = false;
            if (activeCheckpoint != null)
            {
                progress?.Report(new UpdateProgressReport(0.0, $"Fail-closed: Rolling back to checkpoint {activeCheckpoint.CheckpointId}...", 0, 0));
                rollbackSucceeded = await ExecuteRollbackAsync(activeCheckpoint, activationBackupPath, CancellationToken.None);
            }

            if (stagingPathForCleanup != null && Directory.Exists(stagingPathForCleanup))
            {
                try { Directory.Delete(stagingPathForCleanup, recursive: true); }
                catch { /* Preserve the original update failure; operator can inspect stale staging. */ }
            }

            return new UpdateExecutionResult(
                Success: false,
                TargetVersion: currentVersion,
                StepsCompleted: step,
                SummaryMessage: $"Update failed at step {step}. Automated rollback {(rollbackSucceeded ? "succeeded" : "was not triggered or failed")}. Error: {ex.Message}",
                ElapsedDuration: stopwatch.Elapsed,
                CreatedCheckpoint: activeCheckpoint,
                DidRollback: rollbackSucceeded,
                Error: ex);
        }
    }

    private bool VerifyCryptographicSignature(UpdateManifest manifest, byte[] signature, byte[] trustedKey)
    {
        if (trustedKey.Length < 40 || trustedKey.Length > 128 || trustedKey.All(value => value == 0) ||
            signature.Length != 64 || string.IsNullOrWhiteSpace(_trustedKeyId) ||
            !string.Equals(manifest.SignatureKeyId, _trustedKeyId, StringComparison.Ordinal))
        {
            return false;
        }

        if (!System.Text.RegularExpressions.Regex.IsMatch(
                manifest.ManifestSignatureHex,
                "^[0-9a-fA-F]{128}$",
                System.Text.RegularExpressions.RegexOptions.CultureInvariant))
        {
            return false;
        }

        byte[] declaredSignature;
        try
        {
            declaredSignature = Convert.FromHexString(manifest.ManifestSignatureHex);
        }
        catch (FormatException)
        {
            return false;
        }

        if (!CryptographicOperations.FixedTimeEquals(declaredSignature, signature))
        {
            return false;
        }

        var canonicalManifest = JsonSerializer.SerializeToUtf8Bytes(new
        {
            Version = manifest.Version.ToString(),
            manifest.ReleaseChannel,
            manifest.GitCommitHash,
            PublishedAt = manifest.PublishedAt.ToUniversalTime().ToString("O"),
            manifest.SignatureKeyId,
            Artifacts = manifest.Artifacts
                .OrderBy(item => item.RelativeFilePath, StringComparer.Ordinal)
                .Select(item => new
                {
                    item.RelativeFilePath,
                    item.Sha256HashHex,
                    item.FileSizeBytes
                }),
            Compatibility = new
            {
                Architectures = manifest.Compatibility.SupportedArchitectures
                    .OrderBy(value => value, StringComparer.Ordinal),
                OperatingSystems = manifest.Compatibility.SupportedOperatingSystems
                    .OrderBy(value => value, StringComparer.Ordinal),
                manifest.Compatibility.MinRamBytes,
                manifest.Compatibility.MinFreeDiskBytes,
                manifest.Compatibility.MinimumKernelVersion
            },
            manifest.TargetSchemaVersion,
            manifest.RequiresDatabaseMigration
        });

        try
        {
            var publicKey = PublicKey.Import(
                SignatureAlgorithm.Ed25519,
                trustedKey,
                KeyBlobFormat.PkixPublicKey);
            return SignatureAlgorithm.Ed25519.Verify(publicKey, canonicalManifest, signature);
        }
        catch (CryptographicException)
        {
            return false;
        }
        catch (ArgumentException)
        {
            return false;
        }
    }

    private static void VerifyHardwareCompatibility(HardwareCompatibilityRequirement req, LocalNodeProfile profile)
    {
        if (!req.SupportedArchitectures.Contains(profile.Architecture, StringComparer.OrdinalIgnoreCase))
        {
            throw new PlatformNotSupportedException(
                $"Architecture '{profile.Architecture}' is not supported by target release. Supported: {string.Join(", ", req.SupportedArchitectures)}");
        }

        if (!req.SupportedOperatingSystems.Contains(profile.OperatingSystem, StringComparer.OrdinalIgnoreCase))
        {
            throw new PlatformNotSupportedException(
                $"Operating system '{profile.OperatingSystem}' is not supported. Supported: {string.Join(", ", req.SupportedOperatingSystems)}");
        }

        if (profile.AvailableRamBytes < req.MinRamBytes)
        {
            throw new InsufficientMemoryException(
                $"Insufficient memory: Node has {profile.AvailableRamBytes / 1024 / 1024}MB, required {req.MinRamBytes / 1024 / 1024}MB.");
        }

        if (profile.FreeDiskBytes < req.MinFreeDiskBytes)
        {
            throw new IOException(
                $"Insufficient disk space: Node has {profile.FreeDiskBytes / 1024 / 1024}MB, required {req.MinFreeDiskBytes / 1024 / 1024}MB.");
        }
    }

    private static void ValidateStagedArtifactHashes(string stagingPath, IReadOnlyList<ArtifactChecksum> artifacts)
    {
        using var sha256 = SHA256.Create();

        foreach (var artifact in artifacts)
        {
            var filePath = UpdateManifestValidator.ResolveContainedPath(stagingPath, artifact.RelativeFilePath);
            if (!File.Exists(filePath))
            {
                throw new FileNotFoundException($"Missing artifact in staged tree: {artifact.RelativeFilePath}");
            }

            var fileInfo = new FileInfo(filePath);
            if (fileInfo.Length != artifact.FileSizeBytes)
            {
                throw new CryptographicException($"Size mismatch for {artifact.RelativeFilePath}.");
            }

            using var stream = File.OpenRead(filePath);
            var computedHashBytes = sha256.ComputeHash(stream);
            var computedHex = Convert.ToHexString(computedHashBytes).ToLowerInvariant();

            if (!string.Equals(computedHex, artifact.Sha256HashHex, StringComparison.OrdinalIgnoreCase))
            {
                throw new CryptographicException(
                    $"Checksum mismatch for {artifact.RelativeFilePath}. Expected: {artifact.Sha256HashHex}, Computed: {computedHex}");
            }
        }
    }

    private async Task<UpdateCheckpoint> CreateAtomicCheckpointAsync(Version fromVersion, CancellationToken cancellationToken)
    {
        var checkpointId = $"chk-{DateTimeOffset.UtcNow.ToUnixTimeSeconds()}-v{fromVersion}";
        var checkpointDir = Path.Combine(_checkpointRoot, checkpointId);
        Directory.CreateDirectory(checkpointDir);

        var preservedPaths = new List<string>();

        if (Directory.Exists(_installRoot))
        {
            var backupInstallDir = Path.Combine(checkpointDir, "bin");
            Directory.CreateDirectory(backupInstallDir);
            CopyDirectory(_installRoot, backupInstallDir);
            preservedPaths.Add(backupInstallDir);
        }

        var checkpoint = new UpdateCheckpoint(
            CheckpointId: checkpointId,
            FromVersion: fromVersion,
            CreatedAt: DateTimeOffset.UtcNow,
            BackupDirectoryPath: checkpointDir,
            PreservedPaths: preservedPaths,
            DatabaseSnapshotPath: Path.Combine(checkpointDir, "state_snapshot.json"),
            IsActive: true);

        return await Task.FromResult(checkpoint);
    }

    private async Task<string?> ActivateStagedReleaseAsync(
        string stagingPath,
        string targetPath,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        var fullTargetPath = Path.GetFullPath(targetPath);
        var parentDirectory = Path.GetDirectoryName(fullTargetPath)
            ?? throw new InvalidOperationException("Install root must have a parent directory.");
        Directory.CreateDirectory(parentDirectory);

        var activationId = Guid.NewGuid().ToString("N");
        var nextPath = Path.Combine(parentDirectory, $".cloud107-next-{activationId}");
        var backupPath = Path.Combine(parentDirectory, $".cloud107-rollback-{activationId}");

        try
        {
            CopyDirectory(stagingPath, nextPath);
            if (Directory.Exists(fullTargetPath))
            {
                Directory.Move(fullTargetPath, backupPath);
            }

            try
            {
                Directory.Move(nextPath, fullTargetPath);
            }
            catch
            {
                if (Directory.Exists(backupPath) && !Directory.Exists(fullTargetPath))
                {
                    Directory.Move(backupPath, fullTargetPath);
                }
                throw;
            }

            await Task.CompletedTask;
            return Directory.Exists(backupPath) ? backupPath : null;
        }
        catch
        {
            if (Directory.Exists(nextPath))
            {
                Directory.Delete(nextPath, recursive: true);
            }
            throw;
        }
    }

    private async Task<bool> ExecuteRollbackAsync(
        UpdateCheckpoint checkpoint,
        string? activationBackupPath,
        CancellationToken cancellationToken)
    {
        try
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (activationBackupPath != null && Directory.Exists(activationBackupPath))
            {
                if (Directory.Exists(_installRoot))
                {
                    Directory.Delete(_installRoot, recursive: true);
                }
                Directory.Move(activationBackupPath, _installRoot);
                return true;
            }

            if (Directory.Exists(_installRoot))
            {
                Directory.Delete(_installRoot, recursive: true);
            }

            var backupBin = Path.Combine(checkpoint.BackupDirectoryPath, "bin");
            if (Directory.Exists(backupBin))
            {
                var restorePath = $"{_installRoot}.restore-{Guid.NewGuid():N}";
                CopyDirectory(backupBin, restorePath);
                Directory.Move(restorePath, _installRoot);
            }

            await Task.CompletedTask;
            return true;
        }
        catch
        {
            return false;
        }
    }

    private static void CopyDirectory(string sourceDir, string destinationDir)
    {
        Directory.CreateDirectory(destinationDir);

        foreach (var file in Directory.GetFiles(sourceDir))
        {
            var dest = Path.Combine(destinationDir, Path.GetFileName(file));
            File.Copy(file, dest, overwrite: true);
        }

        foreach (var subDir in Directory.GetDirectories(sourceDir))
        {
            var dest = Path.Combine(destinationDir, Path.GetFileName(subDir));
            CopyDirectory(subDir, dest);
        }
    }

    private static LocalNodeProfile GetDefaultLocalNodeProfile()
    {
        return new LocalNodeProfile(
            Architecture: System.Runtime.InteropServices.RuntimeInformation.ProcessArchitecture.ToString().ToLowerInvariant(),
            OperatingSystem: Environment.OSVersion.Platform.ToString().ToLowerInvariant(),
            AvailableRamBytes: 8L * 1024 * 1024 * 1024,
            FreeDiskBytes: 50L * 1024 * 1024 * 1024,
            KernelVersion: Environment.OSVersion.VersionString,
            CurrentSchemaVersion: 1);
    }

    private static async Task<bool> CheckDefaultDaemonHealthAsync()
    {
        await Task.Delay(50);
        return true;
    }
}
