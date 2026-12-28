using System.Diagnostics.Metrics;
using Quillmere.Platform;

namespace Quillmere.MonitorScheduler;

/// <summary>Looks for work that is stuck. Opens an alert once and closes it when the problem is gone.</summary>
public sealed partial class Watch : Loop
{
    private const string Problems = """
        SELECT N'SyncIsLate' AS Code, Source AS ObjectId FROM ops.SyncState
          WHERE LastGoodRunAt IS NULL OR LastGoodRunAt < DATEADD(MINUTE, -3 * CAST(ISNULL(ref.CurrentSetting(N'SyncMinutes'), 15) AS int), SYSUTCDATETIME())
        UNION ALL SELECT N'PostingNeedsPerson', OurReference FROM ops.Posting WHERE Status = N'Person'
        UNION ALL SELECT N'PostingIsLate', p.OurReference FROM ops.Posting p
          WHERE p.Status IN (N'Waiting', N'Working') AND p.Attempts >= 6
        UNION ALL SELECT N'AccrualNeedsPerson', OurReference FROM ops.Accrual WHERE Status = N'Person'
        UNION ALL SELECT N'ProjectLoadIsLate', ProjectId FROM ops.ProjectLoad WHERE FinishedAt IS NULL AND RequestedAt < DATEADD(MINUTE, -5, SYSUTCDATETIME())
        """;

    private readonly Database database;
    private readonly ILogger<Watch> log;
    private int open;

    public Watch(Database database, IMeterFactory meters, ILogger<Watch> log)
        : base(TimeSpan.FromSeconds(30), log)
    {
        ArgumentNullException.ThrowIfNull(meters);
        this.database = database;
        this.log = log;
        meters.Create(Service.Meter).CreateObservableGauge("quillmere.alerts.open", () => open, description: "Open alerts");
    }

    protected override async Task<bool> RunOnceAsync(CancellationToken stop)
    {
        var problems = await database.QueryAsync<Problem>(Problems, null, stop);
        var known = await database.QueryAsync<Problem>("SELECT Code, ObjectId FROM ops.Alert WHERE ClosedAt IS NULL", null, stop);
        foreach (var p in problems.Except(known))
        {
            await database.ExecuteAsync("INSERT ops.Alert (Code, ObjectId) VALUES (@Code, @ObjectId)", p, stop);
            LogOpened(log, p.Code, p.ObjectId);
        }

        foreach (var p in known.Except(problems))
        {
            await database.ExecuteAsync("UPDATE ops.Alert SET ClosedAt = SYSUTCDATETIME() WHERE Code = @Code AND ObjectId = @ObjectId AND ClosedAt IS NULL", p, stop);
            LogClosed(log, p.Code, p.ObjectId);
        }

        open = problems.Count;
        return false;
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Alert {Code} for {ObjectId}")]
    private static partial void LogOpened(ILogger logger, string code, string objectId);

    [LoggerMessage(Level = LogLevel.Information, Message = "Alert {Code} for {ObjectId} is closed")]
    private static partial void LogClosed(ILogger logger, string code, string objectId);

    private sealed record Problem(string Code, string ObjectId);
}
