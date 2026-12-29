using Microsoft.Data.SqlClient;
using Polly;
using Quillmere.Platform;
using Quillmere.Sap;

namespace Quillmere.SapGatewayWorker;

/// <summary>One document to post. Bills and accruals follow the same steps.</summary>
public interface IPostJob
{
    string OurReference { get; }

    bool MustLookUp { get; }

    int Attempts { get; }
}

/// <summary>
/// Takes one job, looks in SAP for our reference, posts it only when it is not there, and saves the result.
/// No other service writes to SAP.
/// </summary>
public abstract partial class PostToSap<TJob>(IServiceScopeFactory scopes, Database database, ILogger log) : Loop(TimeSpan.FromSeconds(2), log)
    where TJob : class, IPostJob
{
    private const int LeaseSeconds = 120;
    private const int TriesBeforePerson = 10;
    private readonly string worker = $"gateway-{Guid.NewGuid():N}";
    private readonly ILogger log = log;

    protected Database Database { get; } = database;

    protected abstract string TakeProcedure { get; }

    protected abstract Task<string?> FindAsync(SapClient sap, TJob job, CancellationToken stop);

    protected abstract Task<PostResult> PostAsync(SapClient sap, TJob job, CancellationToken stop);

    protected virtual Task BeforeFinishAsync(ProjectSync sync, TJob job, CancellationToken stop) => Task.CompletedTask;

    protected abstract Task FinishAsync(TJob job, string workerName, string outcome, PostResult result, CancellationToken stop);

    protected override async Task<bool> RunOnceAsync(CancellationToken stop)
    {
        var job = await Database.SingleAsync<TJob>($"EXEC {TakeProcedure} @worker, @LeaseSeconds", new { worker, LeaseSeconds }, stop);
        if (job is null)
        {
            return false;
        }

        using var scope = scopes.CreateScope();
        var result = await LookThenPostAsync(scope.ServiceProvider.GetRequiredService<SapClient>(), job, stop);

        // When SAP cannot settle it after many tries, a person decides. We never guess.
        var outcome = result.Outcome == PostOutcome.Unknown && job.Attempts >= TriesBeforePerson ? "Person" : result.Outcome.ToString();
        LogResult(log, job.OurReference, outcome, job.Attempts);
        if (result.Outcome == PostOutcome.Posted)
        {
            try
            {
                await BeforeFinishAsync(scope.ServiceProvider.GetRequiredService<ProjectSync>(), job, stop);
            }
            catch (Exception e) when (e is HttpRequestException or ExecutionRejectedException or SqlException || (e is TaskCanceledException && !stop.IsCancellationRequested))
            {
                // The bill is in SAP, and that counts. The next scheduled read brings our copy up to date.
                LogOldCopy(log, job.OurReference, e);
            }
        }

        try
        {
            await FinishAsync(job, worker, outcome, result, stop);
        }
        catch (SqlException e) when (e.Number == 51020)
        {
            LogTakenOver(log, job.OurReference);
        }

        return true;
    }

    private async Task<PostResult> LookThenPostAsync(SapClient sap, TJob job, CancellationToken stop)
    {
        try
        {
            if (await FindAsync(sap, job, stop) is { } document)
            {
                return new(PostOutcome.Posted, document);
            }
        }
        catch (Exception e) when (e is HttpRequestException || (e is TaskCanceledException && !stop.IsCancellationRequested))
        {
            // Without the lookup we do not know whether an earlier try worked, so nothing is sent.
            return new(job.MustLookUp ? PostOutcome.Unknown : PostOutcome.Later, Message: "SAP could not be reached.");
        }

        return await PostAsync(sap, job, stop);
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "Posting {Reference}: {Outcome} at try {Attempt}")]
    private static partial void LogResult(ILogger logger, string reference, string outcome, int attempt);

    [LoggerMessage(Level = LogLevel.Warning, Message = "{Reference} is posted, but the project could not be read again")]
    private static partial void LogOldCopy(ILogger logger, string reference, Exception e);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Another worker has taken over {Reference}")]
    private static partial void LogTakenOver(ILogger logger, string reference);
}

public sealed record BillJob(int PostingId, int BillId, int VersionNo, string OurReference, bool MustLookUp, int Attempts) : IPostJob;

public sealed class PostBills(IServiceScopeFactory scopes, Database database, ILogger<PostBills> log) : PostToSap<BillJob>(scopes, database, log)
{
    protected override string TakeProcedure => "ops.TakePosting";

    protected override Task<string?> FindAsync(SapClient sap, BillJob job, CancellationToken stop) => sap.FindBillAsync(job.OurReference, stop);

    protected override async Task<PostResult> PostAsync(SapClient sap, BillJob job, CancellationToken stop)
    {
        var projectId = await Database.SingleAsync<string>("SELECT ProjectId FROM bill.Bill WHERE BillId = @BillId", job, stop);
        var text = await Database.SingleAsync<string>("SELECT Text FROM bill.BillText WHERE BillId = @BillId AND VersionNo = @VersionNo", job, stop);
        var lines = await Database.QueryAsync<SapBillLine>(
            "SELECT EntryId, BillAmount AS Bill, PostponeAmount AS Postpone, WriteOffAmount AS WriteOff, WriteOffReason AS Reason FROM bill.BillLine WHERE BillId = @BillId AND VersionNo = @VersionNo ORDER BY EntryId", job, stop);
        return await sap.PostBillAsync(new(job.OurReference, projectId!, text, lines), stop);
    }

    /// <summary>What is billed is no longer open. Our copy has to know that before the bill counts as posted, or somebody could start a second bill for it.</summary>
    protected override async Task BeforeFinishAsync(ProjectSync sync, BillJob job, CancellationToken stop)
    {
        if (await Database.SingleAsync<string>("SELECT ProjectId FROM bill.Bill WHERE BillId = @BillId", job, stop) is { } projectId)
        {
            await sync.CopyProjectAsync(projectId, stop);
        }
    }

    protected override Task FinishAsync(BillJob job, string workerName, string outcome, PostResult result, CancellationToken stop) =>
        Database.CallAsync("ops.FinishPosting", new { job.PostingId, Worker = workerName, Outcome = outcome, SapDocument = result.Document, result.Message }, stop);
}

public sealed record AccrualJob(int AccrualId, string ProjectId, string ItemId, decimal Amount, string OurReference, bool MustLookUp, int Attempts) : IPostJob;

public sealed class PostAccruals(IServiceScopeFactory scopes, Database database, ILogger<PostAccruals> log) : PostToSap<AccrualJob>(scopes, database, log)
{
    protected override string TakeProcedure => "ops.TakeAccrual";

    protected override Task<string?> FindAsync(SapClient sap, AccrualJob job, CancellationToken stop) => sap.FindAccrualAsync(job.OurReference, stop);

    protected override Task<PostResult> PostAsync(SapClient sap, AccrualJob job, CancellationToken stop) => sap.PostAccrualAsync(new(job.OurReference, job.ProjectId, job.ItemId, job.Amount), stop);

    protected override Task FinishAsync(AccrualJob job, string workerName, string outcome, PostResult result, CancellationToken stop) =>
        Database.CallAsync("ops.FinishAccrual", new { job.AccrualId, Worker = workerName, Outcome = outcome, SapDocument = result.Document, result.Message }, stop);
}
