using Microsoft.DurableTask;
using Quillmere.Platform;

namespace Quillmere.WorkflowWorker;

public sealed record Waiting(int BillId, int VersionNo, double ReminderHours);

public sealed record ReminderDue(int BillId, int VersionNo, int ReminderNo);

/// <summary>Waits until a submitted bill is decided or replaced, and reminds the approver on the way.</summary>
[DurableTask]
public sealed class ApprovalWorkflow : TaskOrchestrator<Waiting, string>
{
    public const string Closed = "Closed";
    private const int MaxReminders = 10;

    public override async Task<string> RunAsync(TaskOrchestrationContext context, Waiting input)
    {
        ArgumentNullException.ThrowIfNull(context);
        ArgumentNullException.ThrowIfNull(input);
        var closed = context.WaitForExternalEvent<string>(Closed);
        for (var number = 1; number <= MaxReminders; number++)
        {
            using var cancel = new CancellationTokenSource();
            var timer = context.CreateTimer(TimeSpan.FromHours(input.ReminderHours), cancel.Token);
            if (await Task.WhenAny(closed, timer) == closed)
            {
                await cancel.CancelAsync();
                return await closed;
            }

            await context.CallActivityAsync(nameof(SaveReminder), new ReminderDue(input.BillId, input.VersionNo, number));
        }

        return await closed;
    }
}

[DurableTask]
public sealed class SaveReminder(Database database) : TaskActivity<ReminderDue, bool>
{
    // Running twice does no harm: the same reminder has the same key.
    public override async Task<bool> RunAsync(TaskActivityContext context, ReminderDue input) => await database.ExecuteAsync(
        """
        INSERT ops.Reminder (BillId, VersionNo, ReminderNo) SELECT @BillId, @VersionNo, @ReminderNo
        WHERE NOT EXISTS (SELECT 1 FROM ops.Reminder WHERE BillId = @BillId AND VersionNo = @VersionNo AND ReminderNo = @ReminderNo)
        """,
        input,
        CancellationToken.None) > 0;
}
