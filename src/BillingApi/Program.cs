using System.Text.Json.Serialization;
using Quillmere.BillingApi;
using Quillmere.Platform;

var builder = Service.Create("billing-api", args);
builder.AddDatabase();
builder.AddServiceClient("sync-worker", TimeSpan.FromSeconds(60)).AddHttpMessageHandler<ServiceTokenHandler>();
builder.AddServiceClient("rules-service").AddHttpMessageHandler<ServiceTokenHandler>().AddStandardResilienceHandler();
builder.Services.AddHttpContextAccessor();
builder.Services.AddSingleton<SyncClient>();
builder.Services.AddSingleton<RulesClient>();
builder.Services.AddScoped<Access>();
builder.Services.AddScoped<Bills>();
builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
    o.SerializerOptions.Converters.Add(new UtcTime());
});
var app = builder.BuildService();
var api = app.MapGroup(string.Empty).RequireAuthorization(Policies.User).AddEndpointFilter(Errors.Handle);

api.MapGet("/me", (Access access, CancellationToken stop) => access.PersonAsync(stop));

// web-bff calls this when someone signs in, so a new project shows at once.
api.MapPost("/me/signed-in", async (Access access, SyncClient sync, CancellationToken stop) =>
{
    await sync.AssignmentsAsync((await access.PersonAsync(stop)).UserId, stop);
    return Results.NoContent();
});

api.MapGet("/projects", async (Access access, Database database, CancellationToken stop) =>
{
    var me = await access.PersonAsync(stop);
    await access.FreshAsync(stop);
    return await database.QueryAsync<ProjectRow>(
        """
        SELECT a.ProjectId, p.ProjectName, p.CustomerName, p.Currency, p.SyncedAt AS DataAsOf,
          ISNULL((SELECT SUM(e.OpenAmount) FROM sap.BillingElement el JOIN sap.OpenEntry e ON e.BillingElementId = el.BillingElementId WHERE el.ProjectId = a.ProjectId AND e.IsDeleted = 0), 0) AS OpenAmount,
          b.BillId, b.Status AS BillStatus
        FROM (SELECT DISTINCT ProjectId FROM sec.ProjectAssignment WHERE UserId = @UserId AND ValidTo IS NULL) a
        LEFT JOIN sap.Project p ON p.ProjectId = a.ProjectId AND p.IsDeleted = 0
        OUTER APPLY (SELECT TOP (1) BillId, Status FROM bill.Bill WHERE ProjectId = a.ProjectId ORDER BY BillId DESC) b
        ORDER BY a.ProjectId
        """,
        me, stop);
});

// 200 when the project is here, 202 while it is being loaded, 403 when it is not theirs.
api.MapPost("/projects/{projectId}/open", async (string projectId, Access access, CancellationToken stop) => await access.OpenProjectAsync(projectId, stop) switch
{
    "Ready" => Results.Ok(new { state = "Ready" }),
    "Syncing" => Results.Accepted(value: new { state = "Syncing" }),
    _ => throw StopException.NotAvailable(),
});

api.MapPost("/projects/{projectId}/bill", async (string projectId, Access access, Database database, CancellationToken stop) =>
{
    if (await access.OpenProjectAsync(projectId, stop) != "Ready")
    {
        throw StopException.NotAvailable();
    }

    var me = await access.PersonAsync(stop);
    return new { billId = await database.CallAsync<int>("bill.OpenBill", new { ProjectId = projectId, me.UserId }, "BillId", stop) };
});

api.MapGet("/bills/{billId:int}", (int billId, Bills bills, CancellationToken stop) => bills.ViewAsync(billId, stop));
api.MapPut("/bills/{billId:int}", async (int billId, SaveBill save, Bills bills, CancellationToken stop) => new { version = await bills.SaveAsync(billId, save, stop) });
api.MapPost("/bills/{billId:int}/submit", async (int billId, SubmitBill submit, Bills bills, CancellationToken stop) =>
{
    await bills.SubmitAsync(billId, submit, stop);
    return Results.NoContent();
});
api.MapPost("/bills/{billId:int}/decision", async (int billId, DecideBill decide, Bills bills, CancellationToken stop) =>
{
    await bills.DecideAsync(billId, decide, stop);
    return Results.NoContent();
});

// For the assistant. Without names of people, and without history.
api.MapGet("/bills/{billId:int}/facts", async (int billId, Bills bills, CancellationToken stop) =>
{
    var v = await bills.ViewAsync(billId, stop);
    return new
    {
        v.Bill.ProjectId, v.Bill.ProjectName, v.Bill.Currency, v.Bill.PurchaseOrder, v.Bill.Status, v.WriteOffLimit,
        TotalOpen = v.Lines.Sum(l => l.OpenAmount), TotalToBill = v.Lines.Sum(l => l.Bill), TotalPostponed = v.Lines.Sum(l => l.Postpone), TotalWrittenOff = v.Lines.Sum(l => l.WriteOff),
        Lines = v.Lines.Select(l => new { l.EntryId, l.Type, l.Text, l.Grade, l.Quantity, l.AppliedRate, l.AgreedRate, l.OpenAmount, l.Bill, l.Postpone, l.WriteOff, l.Reason }),
        Findings = v.Findings.Select(f => new { f.Severity, f.Message, f.EntryId }),
    };
});

api.MapGet("/approvals", async (Access access, Database database, CancellationToken stop) =>
{
    var me = await access.PersonAsync(stop);
    return me.IsApprover
        ? await database.QueryAsync<ApprovalRow>(
            """
            SELECT b.BillId, p.ProjectName, p.CustomerName, p.Currency, v.BillAmount, v.PostponeAmount, v.WriteOffAmount, u.DisplayName AS PreparedBy, v.SavedAt AS PreparedAt
            FROM bill.Bill b JOIN bill.BillVersion v ON v.BillId = b.BillId AND v.VersionNo = b.CurrentVersion JOIN sap.Project p ON p.ProjectId = b.ProjectId JOIN sec.AppUser u ON u.UserId = v.SavedBy
            WHERE b.Status = N'Submitted' ORDER BY v.SavedAt
            """,
            null, stop)
        : throw StopException.NotAvailable();
});

app.Run();

internal sealed record ProjectRow(string ProjectId, string? ProjectName, string? CustomerName, string? Currency, DateTime? DataAsOf, decimal OpenAmount, int? BillId, string? BillStatus);

internal sealed record ApprovalRow(int BillId, string ProjectName, string? CustomerName, string Currency, decimal BillAmount, decimal PostponeAmount, decimal WriteOffAmount, string PreparedBy, DateTime PreparedAt);
