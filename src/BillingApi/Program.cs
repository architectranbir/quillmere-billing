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
builder.Services.AddSingleton<Facts>();
builder.Services.AddScoped<Access>();
builder.Services.AddScoped<Bills>();
builder.Services.AddScoped<Queue>();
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

api.MapGet("/projects", (Queue queue, CancellationToken stop) => queue.MineAsync(stop));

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
    return new { needsApproval = await bills.SubmitAsync(billId, submit, stop) };
});
api.MapPost("/bills/{billId:int}/accruals", async (int billId, AccrueItem item, Bills bills, CancellationToken stop) =>
{
    await bills.AccrueAsync(billId, item.ItemId, stop);
    return Results.Accepted();
});
api.MapPost("/bills/{billId:int}/refresh", async (int billId, Bills bills, CancellationToken stop) =>
{
    await bills.RefreshAsync(billId, stop);
    return Results.NoContent();
});
api.MapPost("/bills/{billId:int}/decision", async (int billId, DecideBill decide, Bills bills, CancellationToken stop) =>
{
    await bills.DecideAsync(billId, decide, stop);
    return Results.NoContent();
});

// For the assistant: the same data in a small form, without names of people and without history.
api.MapGet("/bills/{billId:int}/facts", async (int billId, Bills bills, CancellationToken stop) =>
{
    var v = await bills.ViewAsync(billId, stop);
    return new
    {
        v.Bill.ProjectId, v.Bill.ProjectName, Customer = v.Bill.CustomerName, v.Bill.Currency, v.Bill.BillingCurrency, v.Bill.PurchaseOrder, v.Bill.Status, v.WriteOffLimit, FinanceMustApprove = v.Approval.Reason ?? "No", v.Bill.DataAsOf, Tax = v.Money.TaxDescription, v.Money.IsFixedPrice, v.Money.ContractValue, v.Money.BilledToDate,
        TextForCustomer = v.Text?.Text, NotBookedYet = v.Pending.Select(p => new { p.Text, p.Amount, p.AccrualStatus }),
        TotalOpen = v.Lines.Sum(l => l.OpenAmount), TotalToBill = v.Lines.Sum(l => l.Bill), TotalPostponed = v.Lines.Sum(l => l.Postpone), TotalWrittenOff = v.Lines.Sum(l => l.WriteOff),
        Lines = v.Lines.Select(l => new { l.EntryId, l.Type, l.Text, l.Grade, l.Quantity, l.AppliedRate, l.AgreedRate, l.OpenAmount, l.Bill, l.Postpone, l.WriteOff, l.Reason }),
        Findings = v.Findings.Select(f => new { f.Rule, f.Severity, f.Message, f.EntryId }),
    };
});
api.MapGet("/projects/facts", async (Queue queue, CancellationToken stop) => new
{
    Projects = (await queue.MineAsync(stop)).Where(p => p.ProjectName is not null)
        .Select(p => new { p.ProjectId, p.ProjectName, Customer = p.CustomerName, p.Currency, p.OpenAmount, p.BillingDue, p.BillStatus, p.DataAsOf, Findings = p.Findings.Select(f => new { f.Rule, f.Severity, f.Message, f.EntryId }) }),
});

// For support: what is stuck, by reference only.
api.MapGet("/support/alerts", async (Access access, Database database, CancellationToken stop) =>
{
    await SupportAsync(access, stop);
    return await database.QueryAsync<AlertRow>(
        """
        SELECT a.Code, a.ObjectId AS Reference, a.OpenedAt, w.Status, w.Attempts, w.Message FROM ops.Alert a
        LEFT JOIN (SELECT OurReference, Status, Attempts, Message FROM ops.Posting UNION ALL SELECT OurReference, Status, Attempts, Message FROM ops.Accrual) w ON w.OurReference = a.ObjectId
        WHERE a.ClosedAt IS NULL ORDER BY a.OpenedAt
        """,
        null, stop);
});
api.MapPost("/support/try-again", async (TryAgain request, Access access, Database database, CancellationToken stop) =>
{
    var me = await SupportAsync(access, stop);
    await database.CallAsync("ops.TryAgain", new { request.Reference, me.UserId }, stop);
    return Results.Accepted();
});

api.MapGet("/approvals", (Queue queue, CancellationToken stop) => queue.ApprovalsAsync(stop));

app.Run();

static async Task<Person> SupportAsync(Access access, CancellationToken stop)
{
    var me = await access.PersonAsync(stop);
    return me.IsSupport ? me : throw StopException.NotAvailable();
}

internal sealed record AccrueItem(string ItemId);

internal sealed record TryAgain(string Reference);

internal sealed record AlertRow(string Code, string Reference, DateTime OpenedAt, string? Status, int? Attempts, string? Message);
