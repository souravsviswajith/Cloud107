using System.Security.Cryptography;
using System.Text;
using Core107.Workload;

var plannerSecret = Environment.GetEnvironmentVariable("C107_PLANNER_SHARED_SECRET");
if (string.IsNullOrWhiteSpace(plannerSecret) || Encoding.UTF8.GetByteCount(plannerSecret) < 32)
{
    throw new InvalidOperationException("C107_PLANNER_SHARED_SECRET must contain at least 32 UTF-8 bytes.");
}

var builder = WebApplication.CreateBuilder(args);
// The planner is an internal control-plane service. Bind to loopback by default;
// remote deployments must expose it through an authenticated TLS reverse proxy.
builder.WebHost.UseUrls(Environment.GetEnvironmentVariable("C107_PLANNER_BIND") ?? "http://127.0.0.1:5107");
builder.Services.AddSingleton<ExecutionPlanner>();

var app = builder.Build();

app.Use(async (context, next) =>
{
    if (context.Request.Path == "/health" && HttpMethods.IsGet(context.Request.Method))
    {
        await next();
        return;
    }

    var authorization = context.Request.Headers.Authorization.ToString();
    if (!authorization.StartsWith("Bearer ", StringComparison.Ordinal))
    {
        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        return;
    }

    var supplied = Encoding.UTF8.GetBytes(authorization["Bearer ".Length..]);
    var expected = Encoding.UTF8.GetBytes(plannerSecret);
    if (supplied.Length != expected.Length || !CryptographicOperations.FixedTimeEquals(supplied, expected))
    {
        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        return;
    }

    await next();
});

app.MapGet("/health", () => Results.Ok(new { status = "ok" }));

app.MapPost("/plan", (PlanRequest request, ExecutionPlanner planner) =>
{
    var plan = planner.PlanWorkload(request.Workload, request.Node);
    return Results.Ok(ExecutionPlanSigner.Sign(plan, Encoding.UTF8.GetBytes(plannerSecret)));
});

app.Run();

public sealed record PlanRequest(
    WorkloadRepresentation Workload,
    NodeCapabilities Node
);
