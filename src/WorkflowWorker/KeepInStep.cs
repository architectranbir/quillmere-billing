using Microsoft.DurableTask;
using Microsoft.DurableTask.Client;
using Quillmere.Platform;

namespace Quillmere.WorkflowWorker;

/// <summary>
/// The bill status in the database is the truth. This starts a missing workflow and ends one whose bill has moved on,
/// so work continues even when the workflow engine has lost its state.
/// </summary>
public sealed class KeepInStep(DurableTaskClient client, Database database, ILogger<KeepInStep> log) : Loop(TimeSpan.FromSeconds(5), log)
{
    protected override async Task<bool> RunOnceAsync(CancellationToken stop)
    {
        var hours = await database.SingleAsync<decimal?>("SELECT ref.CurrentSetting(N'ReminderHours')", null, stop) ?? 24;
        var open = await database.QueryAsync<Version>("SELECT BillId, CurrentVersion AS VersionNo FROM bill.Bill WHERE Status = N'Submitted'", null, stop);
        foreach (var v in open)
        {
            if (await client.GetInstanceAsync(v.Id, stop) is null)
            {
                await client.ScheduleNewOrchestrationInstanceAsync(nameof(ApprovalWorkflow), new Waiting(v.BillId, v.VersionNo, (double)hours), new StartOrchestrationOptions(v.Id), stop);
            }
        }

        var moved = await database.QueryAsync<Version>(
            """
            SELECT v.BillId, v.VersionNo FROM bill.BillVersion v JOIN bill.Bill b ON b.BillId = v.BillId
            WHERE v.SavedAt > DATEADD(DAY, -60, SYSUTCDATETIME()) AND (b.CurrentVersion <> v.VersionNo OR b.Status NOT IN (N'Draft', N'Submitted'))
            """,
            null,
            stop);
        foreach (var v in moved)
        {
            if (await client.GetInstanceAsync(v.Id, stop) is { IsRunning: true })
            {
                await client.RaiseEventAsync(v.Id, ApprovalWorkflow.Closed, "Closed", stop);
            }
        }

        return false;
    }

    private sealed record Version(int BillId, int VersionNo)
    {
        public string Id => $"bill-{BillId}-v{VersionNo}";
    }
}
