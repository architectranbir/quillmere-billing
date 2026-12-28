using System.ClientModel;
using System.ClientModel.Primitives;
using System.Net;
using System.Net.Http.Headers;
using Microsoft.Agents.AI;
using OpenAI;
using OpenAI.Chat;
using Quillmere.AgentHost;
using Quillmere.Platform;

var builder = Service.Create("agent-host", args);
builder.AddServiceClient("billing-api");
var ai = builder.Configuration.GetSection("Ai");
builder.Services.AddSingleton<AIAgent>(_ => new OpenAIClient(
        new ApiKeyCredential(ai["Key"] is { Length: > 0 } key ? key : "local"),
        new OpenAIClientOptions { Endpoint = new Uri(ai["BaseUrl"]!), NetworkTimeout = TimeSpan.FromSeconds(120), RetryPolicy = new ClientRetryPolicy(0) })
    .GetChatClient(ai["Model"]!)
    .AsAIAgent(instructions: Answer.Instructions, name: "bill-assistant"));
var app = builder.BuildService();

app.MapPost("/ask", async (Ask ask, HttpContext http, IHttpClientFactory clients, AIAgent agent, ILogger<Program> log, CancellationToken stop) =>
{
    if (ask.Question is not { Length: > 0 and <= 500 })
    {
        return Results.Problem("Please ask a question of up to 500 characters.", statusCode: StatusCodes.Status400BadRequest);
    }

    // The facts are read with the person's own token, so the assistant can never see more than the person.
    using var request = new HttpRequestMessage(HttpMethod.Get, $"bills/{ask.BillId}/facts");
    request.Headers.Authorization = AuthenticationHeaderValue.Parse(http.Request.Headers.Authorization.ToString());
    using var response = await clients.CreateClient("billing-api").SendAsync(request, stop);
    if (!response.IsSuccessStatusCode)
    {
        return Results.Problem("Not available.", statusCode: response.StatusCode == HttpStatusCode.Forbidden ? StatusCodes.Status403Forbidden : StatusCodes.Status503ServiceUnavailable);
    }

    var facts = await response.Content.ReadAsStringAsync(stop);
    try
    {
        var answer = await agent.RunAsync(Answer.Question(facts, ask.Question), cancellationToken: stop);
        return Results.Ok(new { answer = Answer.Checked(facts, answer.Text) });
    }
    catch (Exception e) when (e is ClientResultException or HttpRequestException or AggregateException || (e is TaskCanceledException && !stop.IsCancellationRequested))
    {
        Log.ModelFailed(log, e);
        return Results.Problem("The assistant is not available. Billing works without it.", statusCode: StatusCodes.Status503ServiceUnavailable);
    }
}).RequireAuthorization(Policies.User);
app.Run();

internal sealed record Ask(int BillId, string? Question);

internal static partial class Log
{
    [LoggerMessage(Level = LogLevel.Warning, Message = "The model did not answer")]
    public static partial void ModelFailed(ILogger logger, Exception e);
}
