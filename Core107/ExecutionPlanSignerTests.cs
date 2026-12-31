using System;
using System.Collections.Generic;
using System.Linq;
using Core107.Workload;
using Xunit;

namespace Core107.Tests;

public sealed class ExecutionPlanSignerTests
{
    private static ExecutionPlan CreatePlan() => new(
        "workload-1",
        "node-1",
        new ResolvedResults(
            Array.Empty<ResolvedDependency>(),
            new CapabilityResolution(Array.Empty<string>(), Array.Empty<string>(), true),
            new ResourceResolution(4096, 1024, 4, 2, true)),
        new AuthorizationResult(Array.Empty<string>(), true, null),
        true,
        null,
        new ExecutionSpec(
            "/usr/bin/true",
            Array.Empty<string>(),
            new Dictionary<string, string>(),
            "/",
            new ExecutionConstraints(1024, 2, 30)),
        "plan-1",
        DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
        null,
        null);

    [Fact]
    public void Sign_ProducesSignatureThatVerifies()
    {
        var secret = Enumerable.Range(0, 32).Select(value => (byte)value).ToArray();
        var signed = ExecutionPlanSigner.Sign(CreatePlan(), secret);

        Assert.False(string.IsNullOrWhiteSpace(signed.Signature));
        Assert.True(ExecutionPlanSigner.Verify(signed, secret));
    }

    [Fact]
    public void Verify_RejectsModifiedPlan()
    {
        var secret = Enumerable.Range(0, 32).Select(value => (byte)value).ToArray();
        var signed = ExecutionPlanSigner.Sign(CreatePlan(), secret);

        Assert.False(ExecutionPlanSigner.Verify(signed with { WorkloadId = "other-workload" }, secret));
    }

    [Fact]
    public void Sign_RejectsWeakSharedSecret()
    {
        Assert.Throws<ArgumentException>(() => ExecutionPlanSigner.Sign(CreatePlan(), new byte[16]));
    }
}
