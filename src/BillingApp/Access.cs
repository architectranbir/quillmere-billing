using System.Net;
using Microsoft.Data.SqlClient;
using Quillmere.Platform;

namespace Quillmere.BillingApp;

public sealed record Person(int UserId, string DisplayName, bool IsApprover, bool IsSupport);

/// <summary>Stops a request with a clear status. The text is shown to the person.</summary>
public sealed class StopException(int status, string message) : Exception(message)
{
    public int Status { get; } = status;

    public static StopException NotAvailable() => new(StatusCodes.Status403Forbidden, "This is not available to you.");
}

/// <summary>Who is asking, and may they. Every address that shows project data goes through here.</summary>
public sealed class Access(Database database, SyncClient sync, IHttpContextAccessor http)
{
    private static readonly object SeenAs = new();
    private Person? person;

    /// <summary>The person the database filters for, or null before we know who asks.</summary>
    public static int? CurrentUserId(HttpContext? http) => http?.Items[SeenAs] as int?;

    public async Task<Person> PersonAsync(CancellationToken stop)
    {
        var name = http.HttpContext?.User.Identity?.Name;
        person ??= await database.SingleAsync<Person>("SELECT UserId, DisplayName, IsApprover, IsSupport FROM sec.AppUser WHERE SignInName = @name AND IsActive = 1", new { name }, stop)
            ?? throw StopException.NotAvailable();

        // From here on the database shows only the projects of this person.
        http.HttpContext!.Items[SeenAs] = person.UserId;
        return person;
    }

    /// <summary>Reads the assignments from SAP when our copy is older than the limit.</summary>
    public async Task FreshAsync(CancellationToken stop)
    {
        var me = await PersonAsync(stop);
        var old = await database.SingleAsync<bool>(
            "SELECT CAST(CASE WHEN AssignmentsCheckedAt >= DATEADD(SECOND, -60 * ISNULL(ref.CurrentSetting(N'AccessCheckMinutes'), 0), SYSUTCDATETIME()) THEN 0 ELSE 1 END AS bit) FROM sec.AppUser WHERE UserId = @UserId", me, stop);
        if (old)
        {
            await sync.AssignmentsAsync(me.UserId, stop);
        }
    }

    public async Task BillAsync(int billId, CancellationToken stop)
    {
        var me = await PersonAsync(stop);
        var result = await Check();
        if (result == "CheckNeeded")
        {
            await sync.AssignmentsAsync(me.UserId, stop);
            result = await Check();
        }

        if (result != "Allowed")
        {
            throw StopException.NotAvailable();
        }

        Task<string> Check() => database.CallAsync<string>("sec.CheckBillAccess", new { me.UserId, BillId = billId }, "Result", stop);
    }

    /// <summary>Ready, Syncing or Denied.</summary>
    public async Task<string> OpenProjectAsync(string projectId, CancellationToken stop)
    {
        var me = await PersonAsync(stop);
        await FreshAsync(stop);
        return await database.CallAsync<string>("ops.OpenProject", new { me.UserId, ProjectId = projectId }, "Result", stop);
    }
}

/// <summary>Asks sap-gateway-worker for a live read from SAP.</summary>
public sealed class SyncClient(IHttpClientFactory clients)
{
    public Task AssignmentsAsync(int userId, CancellationToken stop) =>
        SendAsync($"assignments/{userId}/refresh", "Your access could not be confirmed with SAP. Please try again in a few minutes.", stop);

    public Task ProjectAsync(string projectId, CancellationToken stop) =>
        SendAsync($"projects/{Uri.EscapeDataString(projectId)}/refresh", "The bill could not be checked against SAP. Nothing was changed. Please try again in a few minutes.", stop);

    private async Task SendAsync(string address, string message, CancellationToken stop)
    {
        try
        {
            using var response = await clients.CreateClient("sap-gateway-worker").PostAsync(new Uri(address, UriKind.Relative), null, stop);
            if (response.IsSuccessStatusCode || response.StatusCode == HttpStatusCode.NotFound)
            {
                return;
            }
        }
        catch (Exception e) when (e is HttpRequestException || (e is TaskCanceledException && !stop.IsCancellationRequested))
        {
            // Falls through to the same message.
        }

        throw new StopException(StatusCodes.Status503ServiceUnavailable, message);
    }
}

public static class Errors
{
    /// <summary>Turns a refusal from the database or from the code into an answer the screen can show.</summary>
    public static async ValueTask<object?> Handle(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        ArgumentNullException.ThrowIfNull(next);
        try
        {
            return await next(context);
        }
        catch (StopException e)
        {
            return Results.Problem(e.Message, statusCode: e.Status);
        }
        catch (SqlException e) when (e.Number is >= 51000 and < 52000)
        {
            return Results.Problem(e.Number == 51003 ? "This is not available to you." : e.Message, statusCode: e.Number switch
            {
                51003 => StatusCodes.Status403Forbidden,
                51024 or 51008 or 51009 or 51016 or 51017 or 51021 => StatusCodes.Status409Conflict,
                _ => StatusCodes.Status422UnprocessableEntity,
            });
        }
    }
}
