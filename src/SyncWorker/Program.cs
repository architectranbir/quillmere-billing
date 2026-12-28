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
app.MapPost("/assignments/{userId:int}/refresh", async (int userId, ProjectSync sync, CancellationToken stop) =>
    await sync.CopyAssignmentsAsync(userId, stop) ? Results.NoContent() : Results.NotFound()).RequireAuthorization(Policies.Service);
app.MapPost("/projects/{projectId}/refresh", async (string projectId, ProjectSync sync, CancellationToken stop) =>
    await sync.CopyProjectAsync(projectId, stop) ? Results.NoContent() : Results.NotFound()).RequireAuthorization(Policies.Service);
app.Run();
