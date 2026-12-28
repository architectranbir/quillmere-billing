using System.Data;
using Microsoft.Data.SqlClient;
using Quillmere.Platform;
using Quillmere.Sap;

namespace Quillmere.SapGatewayWorker;

/// <summary>Sends approved bills to SAP. No other service writes to SAP.</summary>
public sealed partial class PostBills(IServiceScopeFactory scopes, Database database, ILogger<PostBills> log) : Loop(TimeSpan.FromSeconds(2), log)
{
    private const int LeaseSeconds = 120;
    private const int TriesBeforePerson = 10;
    private readonly string worker = $"gateway-{Guid.NewGuid():N}";

    protected override async Task<bool> RunOnceAsync(CancellationToken stop)
    {
        var job = await database.SingleAsync<Job>("EXEC ops.TakePosting @worker, @LeaseSeconds", new { worker, LeaseSeconds }, stop);
        if (job is null)
        {
            return false;
        }

        using var scope = scopes.CreateScope();
        var result = await PostAsync(scope.ServiceProvider.GetRequiredService<SapClient>(), job, stop);

        // When SAP cannot settle it after many tries, a person decides. We never guess.
        var outcome = result.Outcome == PostOutcome.Unknown && job.Attempts >= TriesBeforePerson ? "Person" : result.Outcome.ToString();
        LogResult(log, job.OurReference, outcome, job.Attempts);
        try
        {
            await database.CallAsync("ops.FinishPosting", new { job.PostingId, Worker = worker, Outcome = outcome, SapDocument = result.Document, result.Message }, stop);
        }
        catch (SqlException e) when (e.Number == 51020)
        {
            LogTakenOver(log, job.OurReference);
        }

        return true;
    }

    private async Task<PostResult> PostAsync(SapClient sap, Job job, CancellationToken stop)
    {
        try
        {
            if (await sap.FindBillAsync(job.OurReference, stop) is { } document)
            {
                return new(PostOutcome.Posted, document);
            }
        }
        catch (Exception e) when (e is HttpRequestException || (e is TaskCanceledException && !stop.IsCancellationRequested))
        {
            // Without the lookup we do not know whether an earlier try worked, so nothing is sent.
            return new(job.MustLookUp ? PostOutcome.Unknown : PostOutcome.Later, Message: "SAP could not be reached.");
        }

        var projectId = await database.SingleAsync<string>("SELECT ProjectId FROM bill.Bill WHERE BillId = @BillId", job, stop);
        var lines = await database.QueryAsync<SapBillLine>(
            "SELECT EntryId, BillAmount AS Bill, PostponeAmount AS Postpone, WriteOffAmount AS WriteOff, WriteOffReason AS Reason FROM bill.BillLine WHERE BillId = @BillId AND VersionNo = @VersionNo ORDER BY EntryId", job, stop);
        return await sap.PostBillAsync(new(job.OurReference, projectId!, lines), stop);
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "Posting {Reference}: {Outcome} at try {Attempt}")]
    private static partial void LogResult(ILogger logger, string reference, string outcome, int attempt);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Another worker has taken over {Reference}")]
    private static partial void LogTakenOver(ILogger logger, string reference);

    private sealed record Job(int PostingId, int BillId, int VersionNo, string OurReference, bool MustLookUp, int Attempts);
}
