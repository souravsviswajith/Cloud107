using System.Buffers;
using System.Security.Cryptography;
using System.Text.Encodings.Web;
using System.Text.Json;

namespace Core107.Workload;

public static class ExecutionPlanSigner
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public static ExecutionPlan Sign(ExecutionPlan plan, byte[] sharedSecret)
    {
        ArgumentNullException.ThrowIfNull(plan);
        if (sharedSecret is null || sharedSecret.Length < 32)
            throw new ArgumentException("Planner shared secret must contain at least 32 bytes.", nameof(sharedSecret));

        var unsignedPlan = plan with { Signature = null };
        using var document = JsonDocument.Parse(JsonSerializer.Serialize(unsignedPlan, JsonOptions));
        var canonicalPayload = Canonicalize(document.RootElement);
        var signature = HMACSHA256.HashData(sharedSecret, canonicalPayload);
        return unsignedPlan with { Signature = Convert.ToBase64String(signature) };
    }

    public static bool Verify(ExecutionPlan plan, byte[] sharedSecret)
    {
        if (plan is null || sharedSecret is null || sharedSecret.Length < 32 ||
            string.IsNullOrWhiteSpace(plan.Signature))
            return false;

        try
        {
            var signature = Convert.FromBase64String(plan.Signature);
            if (signature.Length != 32) return false;
            var unsignedPlan = plan with { Signature = null };
            using var document = JsonDocument.Parse(JsonSerializer.Serialize(unsignedPlan, JsonOptions));
            var canonicalPayload = Canonicalize(document.RootElement);
            var expected = HMACSHA256.HashData(sharedSecret, canonicalPayload);
            return CryptographicOperations.FixedTimeEquals(expected, signature);
        }
        catch (FormatException)
        {
            return false;
        }
        catch (JsonException)
        {
            return false;
        }
    }

    private static byte[] Canonicalize(JsonElement element)
    {
        var buffer = new ArrayBufferWriter<byte>();
        using (var writer = new Utf8JsonWriter(buffer, new JsonWriterOptions
        {
            Indented = false,
            Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        }))
        {
            WriteCanonical(writer, element);
        }
        return buffer.WrittenSpan.ToArray();
    }

    private static void WriteCanonical(Utf8JsonWriter writer, JsonElement element)
    {
        switch (element.ValueKind)
        {
            case JsonValueKind.Object:
                writer.WriteStartObject();
                foreach (var property in element.EnumerateObject()
                    .Where(item => !string.Equals(item.Name, "signature", StringComparison.Ordinal))
                    .OrderBy(item => item.Name, StringComparer.Ordinal))
                {
                    writer.WritePropertyName(property.Name);
                    WriteCanonical(writer, property.Value);
                }
                writer.WriteEndObject();
                break;
            case JsonValueKind.Array:
                writer.WriteStartArray();
                foreach (var item in element.EnumerateArray())
                    WriteCanonical(writer, item);
                writer.WriteEndArray();
                break;
            default:
                element.WriteTo(writer);
                break;
        }
    }
}
