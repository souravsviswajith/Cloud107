// -----------------------------------------------------------------------
// <copyright file="SignedArtifactSource.cs" company="Cloud107">
// Copyright (c) Cloud107 contributors. All rights reserved.
// Licensed under the AGPL-3.0-or-later license.
// </copyright>
// -----------------------------------------------------------------------

using System.Text.Json;

namespace Cloud107.CLI.Updates;

public sealed class SignedArtifactSource : IUpdateSource
{
    private const int MaxManifestBytes = 1024 * 1024;
    private const int MaxSignatureBytes = 64;
    private readonly HttpClient _httpClient;

    public string SourceScheme => "signed-artifact";
    public Uri CanonicalOrigin { get; }

    public SignedArtifactSource(Uri canonicalOrigin, HttpClient? httpClient = null)
    {
        ArgumentNullException.ThrowIfNull(canonicalOrigin);
        if (!canonicalOrigin.IsAbsoluteUri ||
            (canonicalOrigin.Scheme != Uri.UriSchemeHttps &&
             !(canonicalOrigin.Scheme == Uri.UriSchemeHttp && canonicalOrigin.IsLoopback)))
        {
            throw new ArgumentException("Update source must use HTTPS; HTTP is permitted only for loopback development.", nameof(canonicalOrigin));
        }

        CanonicalOrigin = new Uri(canonicalOrigin.AbsoluteUri.TrimEnd('/') + "/", UriKind.Absolute);
        _httpClient = httpClient ?? new HttpClient();
    }

    public async Task<UpdateManifest?> DiscoverUpdateAsync(
        Version currentVersion,
        string targetChannel,
        CancellationToken cancellationToken = default)
    {
        UpdateManifestValidator.ValidateChannel(targetChannel);
        var manifestUri = new Uri(CanonicalOrigin, "manifests/" + Uri.EscapeDataString(targetChannel) + "/latest.json");
        using var response = await _httpClient.GetAsync(
            manifestUri,
            HttpCompletionOption.ResponseHeadersRead,
            cancellationToken);
        if (response.StatusCode == System.Net.HttpStatusCode.NotFound) return null;
        response.EnsureSuccessStatusCode();

        await using var jsonStream = await response.Content.ReadAsStreamAsync(cancellationToken);
        var manifestBytes = await ReadBoundedAsync(jsonStream, MaxManifestBytes, cancellationToken);
        using var manifestStream = new MemoryStream(manifestBytes, writable: false);
        var manifest = await JsonSerializer.DeserializeAsync<UpdateManifest>(
            manifestStream,
            new JsonSerializerOptions { PropertyNameCaseInsensitive = true },
            cancellationToken);

        if (manifest != null && manifest.Version > currentVersion)
        {
            UpdateManifestValidator.Validate(manifest, targetChannel);
            return manifest;
        }
        return null;
    }

    public async Task<byte[]> FetchSignatureAsync(
        UpdateManifest manifest,
        CancellationToken cancellationToken = default)
    {
        UpdateManifestValidator.Validate(manifest, manifest.ReleaseChannel);
        var sigUri = new Uri(CanonicalOrigin, "signatures/v" + manifest.Version + ".sig");
        using var response = await _httpClient.GetAsync(
            sigUri,
            HttpCompletionOption.ResponseHeadersRead,
            cancellationToken);
        response.EnsureSuccessStatusCode();

        await using var signatureStream = await response.Content.ReadAsStreamAsync(cancellationToken);
        var signature = await ReadBoundedAsync(signatureStream, MaxSignatureBytes, cancellationToken);
        if (signature.Length != MaxSignatureBytes)
            throw new InvalidDataException("Ed25519 signature must be exactly 64 bytes.");
        return signature;
    }

    public async Task FetchAndStageArtifactsAsync(
        UpdateManifest manifest,
        string stagingPath,
        IProgress<UpdateProgressReport>? progress = default,
        CancellationToken cancellationToken = default)
    {
        UpdateManifestValidator.Validate(manifest, manifest.ReleaseChannel);
        var fullStagingPath = Path.GetFullPath(stagingPath);
        Directory.CreateDirectory(fullStagingPath);

        int completedArtifacts = 0;
        foreach (var artifact in manifest.Artifacts)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var destinationFile = UpdateManifestValidator.ResolveContainedPath(fullStagingPath, artifact.RelativeFilePath);
            var parentDir = Path.GetDirectoryName(destinationFile)
                ?? throw new InvalidDataException("Artifact destination directory is invalid.");
            Directory.CreateDirectory(parentDir);

            var escapedPath = string.Join(
                "/",
                artifact.RelativeFilePath.Split('/').Select(Uri.EscapeDataString));
            var artifactUri = new Uri(CanonicalOrigin, "artifacts/v" + manifest.Version + "/" + escapedPath);
            using var response = await _httpClient.GetAsync(
                artifactUri,
                HttpCompletionOption.ResponseHeadersRead,
                cancellationToken);
            response.EnsureSuccessStatusCode();

            if (response.Content.Headers.ContentLength is long contentLength &&
                contentLength != artifact.FileSizeBytes)
            {
                throw new InvalidDataException("Artifact size mismatch for " + artifact.RelativeFilePath + ".");
            }

            await using var remoteStream = await response.Content.ReadAsStreamAsync(cancellationToken);
            await using var localStream = new FileStream(
                destinationFile,
                FileMode.CreateNew,
                FileAccess.Write,
                FileShare.None,
                81920,
                FileOptions.Asynchronous | FileOptions.WriteThrough);

            var buffer = new byte[81920];
            long bytesWritten = 0;
            int bytesRead;
            while ((bytesRead = await remoteStream.ReadAsync(buffer.AsMemory(), cancellationToken)) > 0)
            {
                bytesWritten += bytesRead;
                if (bytesWritten > artifact.FileSizeBytes)
                    throw new InvalidDataException("Artifact exceeds declared size: " + artifact.RelativeFilePath + ".");

                await localStream.WriteAsync(buffer.AsMemory(0, bytesRead), cancellationToken);
            }

            if (bytesWritten != artifact.FileSizeBytes)
                throw new InvalidDataException("Artifact size mismatch for " + artifact.RelativeFilePath + ".");

            completedArtifacts++;
            var pct = (double)completedArtifacts / manifest.Artifacts.Count * 100.0;
            progress?.Report(new UpdateProgressReport(pct, "Staged " + artifact.RelativeFilePath, bytesWritten, artifact.FileSizeBytes));
        }
    }

    private static async Task<byte[]> ReadBoundedAsync(
        Stream input,
        int maxBytes,
        CancellationToken cancellationToken)
    {
        using var output = new MemoryStream();
        var buffer = new byte[81920];
        int bytesRead;
        while ((bytesRead = await input.ReadAsync(buffer.AsMemory(), cancellationToken)) > 0)
        {
            if (output.Length + bytesRead > maxBytes)
                throw new InvalidDataException("Remote update response exceeds its permitted size.");
            await output.WriteAsync(buffer.AsMemory(0, bytesRead), cancellationToken);
        }
        return output.ToArray();
    }
}
