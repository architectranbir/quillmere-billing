using System.ClientModel;
using System.ClientModel.Primitives;
using System.Net;
using System.Net.Http.Headers;
using System.Threading.RateLimiting;
using Microsoft.Agents.AI;
using Microsoft.Extensions.AI;
using OpenAI;
using OpenAI.Chat;
using Quillmere.AgentHost;
using Quillmere.Platform;

var builder = Service.Create("agent-host", args);
builder.AddDatabase();
builder.AddServiceClient("billing-api");

// The same code talks to the local model and to Azure OpenAI. Only these settings differ.
var ai = builder.Configuration.GetSection("Ai");
var client = new OpenAIClient(
    new ApiKeyCredential(ai["Key"] is { Length: > 0 } key ? key : "local"),
    new OpenAIClientOptions { Endpoint = new Uri(ai["BaseUrl"]!), NetworkTimeout = TimeSpan.FromSeconds(120), RetryPolicy = new ClientRetryPolicy(0) });

// Short explanations need no long reasoning. It would only make people wait. The limit stops an answer that never ends.
builder.Services.AddSingleton<AIAgent>(_ => client.GetChatClient(ai["Model"]!).AsAIAgent(new ChatClientAgentOptions
{
    Name = "bill-assistant",
    ChatOptions = new()
    {
        Instructions = Answer.Instructions,
        MaxOutputTokens = ai.GetValue("MaxOutputTokens", 400),
        Temperature = ai.GetValue<float?>("Temperature"),
        Reasoning = new() { Effort = ReasoningEffort.None },
    },
}));
builder.Services.AddSingleton(new Embedder(client.GetEmbeddingClient(ai["EmbeddingModel"]!), ai["EmbeddingModel"]!, ai["EmbeddingQuestionPrefix"] ?? string.Empty));
builder.Services.AddSingleton<PolicySearch>();
builder.Services.AddSingleton<Assistant>();
builder.Services.AddHostedService<IndexPolicies>();
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.AddPolicy("PerPerson", c => RateLimitPartition.GetFixedWindowLimiter(
        c.User.Identity?.Name ?? string.Empty, _ => new FixedWindowRateLimiterOptions { PermitLimit = builder.Configuration.GetValue("Ai:QuestionsPerMinute", 20), Window = TimeSpan.FromMinutes(1) }));
});
var app = builder.BuildService();
app.UseRateLimiter();

app.MapPost("/ask", async (Ask ask, HttpContext http, IHttpClientFactory clients, Assistant assistant, ILogger<Program> log, CancellationToken stop) =>
{
    if (ask.Question?.Trim() is not { Length: > 0 and <= 500 } question)
    {
        return Results.Problem("Please ask a question of up to 500 characters.", statusCode: StatusCodes.Status400BadRequest);
    }

    // The data is read with the person's own token, so the assistant can never see more than the person.
    using var request = new HttpRequestMessage(HttpMethod.Get, ask.BillId is { } id ? $"bills/{id}/facts" : "projects/facts");
    request.Headers.Authorization = AuthenticationHeaderValue.Parse(http.Request.Headers.Authorization.ToString());
    using var response = await clients.CreateClient("billing-api").SendAsync(request, stop);
    if (!response.IsSuccessStatusCode)
    {
        return Results.Problem("This is not available to you.", statusCode: response.StatusCode == HttpStatusCode.Forbidden ? StatusCodes.Status403Forbidden : StatusCodes.Status503ServiceUnavailable);
    }

    try
    {
        return Results.Ok(await assistant.AskAsync(http.User.Identity!.Name!, ask.BillId, await response.Content.ReadAsStringAsync(stop), question, stop));
    }
    catch (Exception e) when (ModelErrors.IsModelError(e, stop))
    {
        Log.ModelFailed(log, e);
        return Results.Problem("The assistant is not available. Billing works without it.", statusCode: StatusCodes.Status503ServiceUnavailable);
    }
}).RequireAuthorization(Policies.User).RequireRateLimiting("PerPerson");

// The search on its own: for people who want to read the policy, and for measuring how good the search is.
app.MapGet("/policies", async (string question, bool? rerank, Assistant assistant, CancellationToken stop) =>
    question is { Length: > 0 and <= 500 } ? Results.Ok(await assistant.FindAsync(question, rerank ?? false, stop)) : Results.BadRequest())
    .RequireAuthorization(Policies.User).RequireRateLimiting("PerPerson");
app.Run();

internal sealed record Ask(int? BillId, string? Question);

internal static partial class Log
{
    [LoggerMessage(Level = LogLevel.Warning, Message = "The model did not answer")]
    public static partial void ModelFailed(ILogger logger, Exception e);
}
