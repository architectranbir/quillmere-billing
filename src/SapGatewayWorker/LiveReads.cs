using Polly;
using Quillmere.Platform;
using Quillmere.Sap;

namespace Quillmere.SapGatewayWorker;

/// <summary>billing-app asks for a live read before it shows, submits or approves something. Nobody outside can reach this.</summary>
public static class LiveReads
{
    public static void MapLiveReads(this WebApplication app)
    {
        ArgumentNullException.ThrowIfNull(app);
        app.MapPost("/assignments/{userId:int}/refresh", (int userId, ProjectSync sync, CancellationToken stop) =>
            AnswerAsync(() => sync.CopyAssignmentsAsync(userId, stop), stop)).RequireAuthorization(Policies.Service);
        app.MapPost("/projects/{projectId}/refresh", (string projectId, ProjectSync sync, CancellationToken stop) =>
            AnswerAsync(() => sync.CopyProjectAsync(projectId, stop), stop)).RequireAuthorization(Policies.Service);
    }

    private static async Task<IResult> AnswerAsync(Func<Task<bool>> copy, CancellationToken stop)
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
}

/// <summary>Loads projects that somebody is waiting for.</summary>
public sealed class WaitingProjects(IServiceScopeFactory scopes, Database database, ILogger<WaitingProjects> log) : Loop(TimeSpan.FromSeconds(2), log)
{
    protected override async Task<bool> RunOnceAsync(CancellationToken stop)
    {
        var waiting = await database.QueryAsync<string>("SELECT TOP (20) ProjectId FROM ops.ProjectLoad WHERE FinishedAt IS NULL ORDER BY RequestedAt", null, stop);
        foreach (var projectId in waiting)
        {
            using var scope = scopes.CreateScope();
            if (!await scope.ServiceProvider.GetRequiredService<ProjectSync>().CopyProjectAsync(projectId, stop))
            {
                await database.ExecuteAsync(
                    "UPDATE ops.ProjectLoad SET FinishedAt = SYSUTCDATETIME(), Error = N'SAP does not have this project.' WHERE ProjectId = @projectId AND FinishedAt IS NULL", new { projectId }, stop);
            }
        }

        return false;
    }
}
