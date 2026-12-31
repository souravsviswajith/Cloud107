// -----------------------------------------------------------------------
// <copyright file="GitRepositorySource.cs" company="Cloud107">
// Copyright (c) Cloud107 contributors. All rights reserved.
// Licensed under the AGPL-3.0-or-later license.
// </copyright>
// -----------------------------------------------------------------------

using System.Formats.Tar;
using System.IO.Compression;
using System.Text.Json;

namespace Cloud107.CLI.Updates;

/// <summary>
/// Git-hosted source provider. The release manifest and detached signature
/// are verified by UpdateEngine; archive entries are extracted only when
/// their paths and sizes exactly match the signed manifest.
/// </summary>
public sealed class GitRepositorySource : IUpdateSource
{
    private const int MaxManifestBytes = 1024 * 1024;
    private const int MaxSignatureBytes = 64;
    private const long MaxArchiveBytes = 2L * 1024 * 1024 * 1024;
    private readonly HttpClient _httpClient;

    public string SourceScheme => "git";
    public Uri CanonicalOrigin { get; }

    public GitRepositorySource(Uri canonicalOrigin, HttpClient? httpClient = null)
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
        var manifestUri = new Uri(CanonicalOrigin, "releases/" + Uri.EscapeDataString(targetChannel) + "/manifest.json");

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
        var sigUri = new Uri(CanonicalOrigin, "releases/v" + manifest.Version + "/manifest.json.sig");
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
        var archiveUri = new Uri(CanonicalOrigin, "releases/v" + manifest.Version + "/cloud107-v" + manifest.Version + "-source.tar.gz");
        using var response = await _httpClient.GetAsync(
            archiveUri,
            HttpCompletionOption.ResponseHeadersRead,
            cancellationToken);
        response.EnsureSuccessStatusCode();

        if (response.Content.Headers.ContentLength is long archiveLength && archiveLength > MaxArchiveBytes)
            throw new InvalidDataException("Source archive exceeds the maximum permitted compressed size.");

        var fullStagingPath = Path.GetFullPath(stagingPath);
        Directory.CreateDirectory(fullStagingPath);
        var expected = manifest.Artifacts.ToDictionary(item => item.RelativeFilePath, StringComparer.Ordinal);
        var extracted = new HashSet<string>(StringComparer.Ordinal);
        long totalExtractedBytes = 0;

        await using var responseStream = await response.Content.ReadAsStreamAsync(cancellationToken);
        await using var gzipStream = new GZipStream(responseStream, CompressionMode.Decompress, leaveOpen: false);
        using var tarReader = new TarReader(gzipStream, leaveOpen: false);

        TarEntry? entry;
        while ((entry = tarReader.GetNextEntry(copyData: false)) is not null)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var entryName = NormalizeArchiveEntryName(entry.Name);
            if (entry.EntryType == TarEntryType.Directory)
            {
                if (entryName.Length > 0)
                {
                    var directoryPath = UpdateManifestValidator.ResolveContainedPath(fullStagingPath, entryName);
                    Directory.CreateDirectory(directoryPath);
                }
                continue;
            }

            if (entry.EntryType != TarEntryType.RegularFile && entry.EntryType != TarEntryType.V7RegularFile)
                throw new InvalidDataException("Source archive contains a link or unsupported filesystem entry.");

            if (!expected.TryGetValue(entryName, out var artifact))
                throw new InvalidDataException("Source archive contains an unlisted artifact: " + entryName);
            if (!extracted.Add(entryName))
                throw new InvalidDataException("Source archive contains a duplicate artifact: " + entryName);
            if (entry.Length != artifact.FileSizeBytes)
                throw new InvalidDataException("Source archive entry size does not match the signed manifest: " + entryName);

            totalExtractedBytes = checked(totalExtractedBytes + entry.Length);
            if (totalExtractedBytes > MaxArchiveBytes)
                throw new InvalidDataException("Expanded source archive exceeds the maximum permitted size.");

            var destination = UpdateManifestValidator.ResolveContainedPath(fullStagingPath, entryName);
            Directory.CreateDirectory(Path.GetDirectoryName(destination)!);
            await using var output = new FileStream(
                destination,
                FileMode.CreateNew,
                FileAccess.Write,
                FileShare.None,
                81920,
                FileOptions.Asynchronous | FileOptions.WriteThrough);

            var input = entry.DataStream ?? Stream.Null;
            var buffer = new byte[81920];
            long written = 0;
            int read;
            while ((read = await input.ReadAsync(buffer.AsMemory(), cancellationToken)) > 0)
            {
                written += read;
                if (written > artifact.FileSizeBytes)
                    throw new InvalidDataException("Archive entry exceeded its signed size: " + entryName);
                await output.WriteAsync(buffer.AsMemory(0, read), cancellationToken);
            }

            if (written != artifact.FileSizeBytes)
                throw new InvalidDataException("Archive entry was truncated: " + entryName);

            progress?.Report(new UpdateProgressReport(
                (double)extracted.Count / expected.Count * 100.0,
                "Extracted " + entryName,
                written,
                artifact.FileSizeBytes));
        }

        if (extracted.Count != expected.Count)
        {
            var missing = expected.Keys.Except(extracted, StringComparer.Ordinal);
            throw new InvalidDataException("Source archive is missing signed artifacts: " + string.Join(", ", missing));
        }
    }

    private static string NormalizeArchiveEntryName(string name)
    {
        if (string.IsNullOrWhiteSpace(name)) throw new InvalidDataException("Archive entry has an empty path.");
        var normalized = name.Replace('\\', '/');
        while (normalized.StartsWith("./", StringComparison.Ordinal))
            normalized = normalized[2..];
        normalized = normalized.TrimEnd('/');
        if (normalized.Length == 0) return string.Empty;
        UpdateManifestValidator.ResolveContainedPath(Path.GetTempPath(), normalized);
        return normalized;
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
