using Quillmere.Platform;
using Quillmere.Sap;

namespace Quillmere.SapSync;

/// <summary>Reads what changed since the last run, and once a day compares everything and removes old detail.</summary>
public sealed class ScheduledSync(IServiceScopeFactory scopes, Database database, ILogger<ScheduledSync> log) : Loop(TimeSpan.FromSeconds(30), log)
{
    private const string Source = "Projects";
    private static readonly TimeSpan Overlap = TimeSpan.FromMinutes(10);

    protected override async Task<bool> RunOnceAsync(CancellationToken stop)
    {
        var state = await database.SingleAsync<State>("SELECT ReadUpTo, LastGoodRunAt, LastFullCheckAt FROM ops.SyncState WHERE Source = @Source", new { Source }, stop) ?? new State();
        var minutes = await database.SingleAsync<decimal?>("SELECT ref.CurrentSetting(N'SyncMinutes')", null, stop) ?? 15;
        var now = DateTime.UtcNow;
        if (state.LastGoodRunAt is { } last && now - last < TimeSpan.FromMinutes((double)minutes))
        {
            return false;
        }

        var full = state.LastFullCheckAt is not { } check || now - check > TimeSpan.FromHours(24);
        try
        {
            await CopyAsync(full, state.ReadUpTo - Overlap, stop);
        }
        catch (Exception e) when (e is not OperationCanceledException || !stop.IsCancellationRequested)
        {
            await SaveAsync(state.ReadUpTo, state.LastGoodRunAt, state.LastFullCheckAt, e.Message, stop);
            throw;
        }

        if (full)
        {
            await database.CallAsync("sap.RemoveOldDetail", new { }, stop);
        }

        await SaveAsync(now, now, full ? now : state.LastFullCheckAt, null, stop);
        return false;
    }

    private async Task CopyAsync(bool full, DateTime? since, CancellationToken stop)
    {
        using var scope = scopes.CreateScope();
        var sync = scope.ServiceProvider.GetRequiredService<ProjectSync>();
        var sap = scope.ServiceProvider.GetRequiredService<SapReader>();

        // We copy only projects that somebody works on. Time entries carry no changed-on time, so those projects are read each run.
        var ours = await database.QueryAsync<string>("SELECT ProjectId FROM sap.Project WHERE IsDeleted = 0 UNION SELECT ProjectId FROM sec.ProjectAssignment WHERE ValidTo IS NULL", null, stop);
        var due = await database.QueryAsync<string>("SELECT DISTINCT ProjectId FROM sec.ProjectAssignment WHERE ValidTo IS NULL", null, stop);
        var changed = (await sap.ProjectsAsync(full ? null : since, stop)).Select(p => p.ProjectId).Intersect(ours, StringComparer.Ordinal);
        foreach (var projectId in (full ? ours : changed.Union(due, StringComparer.Ordinal)).ToList())
        {
            await sync.CopyProjectAsync(projectId, stop);
        }
    }

    private Task<int> SaveAsync(DateTime? readUpTo, DateTime? lastGood, DateTime? lastFull, string? error, CancellationToken stop) => database.ExecuteAsync(
        """
        UPDATE ops.SyncState SET ReadUpTo = @readUpTo, LastGoodRunAt = @lastGood, LastFullCheckAt = @lastFull, LastError = LEFT(@error, 500) WHERE Source = @Source;
        IF @@ROWCOUNT = 0 INSERT ops.SyncState (Source, ReadUpTo, LastGoodRunAt, LastFullCheckAt, LastError) VALUES (@Source, @readUpTo, @lastGood, @lastFull, LEFT(@error, 500));
        """,
        new { Source, readUpTo, lastGood, lastFull, error },
        stop);

    private sealed record State
    {
        public DateTime? ReadUpTo { get; init; }

        public DateTime? LastGoodRunAt { get; init; }

        public DateTime? LastFullCheckAt { get; init; }
    }
}
