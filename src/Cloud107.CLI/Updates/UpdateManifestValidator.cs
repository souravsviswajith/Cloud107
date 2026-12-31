using System.Text.RegularExpressions;

namespace Cloud107.CLI.Updates;

internal static class UpdateManifestValidator
{
    private const long MaxArtifactBytes = 512L * 1024 * 1024;
    private const long MaxReleaseBytes = 2L * 1024 * 1024 * 1024;
    private static readonly Regex SafeChannel = new("^[a-zA-Z0-9][a-zA-Z0-9._-]{0,31}$", RegexOptions.CultureInvariant);
    private static readonly Regex SafeHash = new("^[0-9a-fA-F]{64}$", RegexOptions.CultureInvariant);
    private static readonly Regex SafeSignature = new("^[0-9a-fA-F]{128}$", RegexOptions.CultureInvariant);

    public static void ValidateChannel(string channel)
    {
        if (string.IsNullOrWhiteSpace(channel) || !SafeChannel.IsMatch(channel))
            throw new InvalidDataException("Update release channel is invalid.");
    }

    public static void Validate(UpdateManifest manifest, string expectedChannel)
    {
        ArgumentNullException.ThrowIfNull(manifest);
        ValidateChannel(expectedChannel);
        if (!SafeChannel.IsMatch(expectedChannel) ||
            !string.Equals(manifest.ReleaseChannel, expectedChannel, StringComparison.Ordinal))
        {
            throw new InvalidDataException("Update release channel is invalid or does not match the requested channel.");
        }

        if (string.IsNullOrWhiteSpace(manifest.SignatureKeyId) ||
            manifest.SignatureKeyId.Length > 128 ||
            !SafeSignature.IsMatch(manifest.ManifestSignatureHex) ||
            !Regex.IsMatch(manifest.GitCommitHash, "^(?:[0-9a-fA-F]{40}|[0-9a-fA-F]{64})$", RegexOptions.CultureInvariant))
        {
            throw new InvalidDataException("Update manifest signature metadata is invalid.");
        }

        if (manifest.Artifacts is null || manifest.Artifacts.Count == 0 || manifest.Artifacts.Count > 1000)
        {
            throw new InvalidDataException("Update manifest artifact count is invalid.");
        }

        long totalBytes = 0;
        var paths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var artifact in manifest.Artifacts)
        {
            ValidateRelativePath(artifact.RelativeFilePath);
            if (!SafeHash.IsMatch(artifact.Sha256HashHex) ||
                artifact.FileSizeBytes <= 0 ||
                artifact.FileSizeBytes > MaxArtifactBytes ||
                !paths.Add(artifact.RelativeFilePath))
            {
                throw new InvalidDataException("Update manifest contains an invalid or duplicate artifact entry.");
            }

            totalBytes = checked(totalBytes + artifact.FileSizeBytes);
            if (totalBytes > MaxReleaseBytes)
            {
                throw new InvalidDataException("Update release exceeds the maximum permitted size.");
            }
        }

        if (manifest.Compatibility is null ||
            manifest.Compatibility.SupportedArchitectures is null ||
            manifest.Compatibility.SupportedOperatingSystems is null)
        {
            throw new InvalidDataException("Update compatibility metadata is missing.");
        }
    }

    public static string ResolveContainedPath(string root, string relativePath)
    {
        ValidateRelativePath(relativePath);
        var fullRoot = Path.GetFullPath(root);
        var fullPath = Path.GetFullPath(Path.Combine(fullRoot, relativePath));
        var relative = Path.GetRelativePath(fullRoot, fullPath);
        if (relative == "." ||
            relative == ".." ||
            relative.StartsWith($"..{Path.DirectorySeparatorChar}", StringComparison.Ordinal) ||
            relative.StartsWith($"..{Path.AltDirectorySeparatorChar}", StringComparison.Ordinal) ||
            Path.IsPathRooted(relative))
        {
            throw new InvalidDataException("Artifact path escapes the staging root.");
        }

        return fullPath;
    }

    private static void ValidateRelativePath(string path)
    {
        if (string.IsNullOrWhiteSpace(path) ||
            path.Length > 512 ||
            Path.IsPathRooted(path) ||
            path.Contains(':') ||
            path.Contains('\\') ||
            path.Split('/').Any(segment => segment.Length == 0 || segment == "." || segment == ".."))
        {
            throw new InvalidDataException("Artifact path must be a normalized relative path.");
        }
    }
}
