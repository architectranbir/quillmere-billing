using Polly;
using Quillmere.Platform;
using Quillmere.Sap;
using Quillmere.SyncWorker;

var builder = Service.Create("sync-worker", args);
builder.AddDatabase();
builder.AddSap(readOnly: true);
builder.Services.AddScoped<ProjectSync>();
builder.Services.AddHostedService<WaitingProjects>();
builder.Services.AddHostedService<ScheduledSync>();
var app = builder.BuildService();

// billing-api asks for a live check before it shows, submits or approves something.
app.MapPost("/assignments/{userId:int}/refresh", (int userId, ProjectSync sync, CancellationToken stop) =>
    AnswerAsync(() => sync.CopyAssignmentsAsync(userId, stop), stop)).RequireAuthorization(Policies.Service);
app.MapPost("/projects/{projectId}/refresh", (string projectId, ProjectSync sync, CancellationToken stop) =>
    AnswerAsync(() => sync.CopyProjectAsync(projectId, stop), stop)).RequireAuthorization(Policies.Service);
app.Run();

static async Task<IResult> AnswerAsync(Func<Task<bool>> copy, CancellationToken stop)
{
    try
    {
        return await copy() ? Results.NoContent() : Results.NotFound();
    }
    catch (Exception e) when (e is HttpRequestException or ExecutionRejectedException || (e is TaskCanceledException && !stop.IsCancellationRequested))
    {
        return Results.Problem("SAP is not available.", statusCode: StatusCodes.Status503ServiceUnavailable);
    }
}
