using System.Text.Json;
using Quillmere.Platform;
using Quillmere.RulesContract;

namespace Quillmere.BillingApi;

public sealed record BillHead(
    int BillId, string ProjectId, string ProjectName, string? CustomerName, string Currency, string? PurchaseOrder, string Status, int Version, string PreparedBy, DateTime DataAsOf, string? SapDocument,
    string? ContentHash, string? DecisionComment, string? PostingStatus, string? PostingMessage);

public sealed record BillLine(
    string EntryId, string Type, DateTime PostingDate, string? Grade, string? Text, decimal Quantity, decimal? AppliedRate, decimal? AgreedRate, bool PersonIsPlanned, decimal OpenAmount,
    decimal Bill, decimal Postpone, decimal WriteOff, string? Reason);

public sealed record HistoryRow(DateTime At, string Who, string Action, string? Detail);

public sealed record BillView(BillHead Bill, IReadOnlyList<BillLine> Lines, IReadOnlyList<Finding> Findings, IReadOnlyList<HistoryRow> History, decimal WriteOffLimit, bool NeedsSave, bool CanEdit, bool CanDecide);

public sealed record LineChoice(string EntryId, decimal Bill, decimal Postpone, decimal WriteOff, string? Reason);

public sealed record SaveBill(int ExpectedVersion, IReadOnlyList<LineChoice> Lines);

public sealed record SubmitBill(int Version, IReadOnlyList<string>? Confirmed);

public sealed record DecideBill(int Version, string ContentHash, string Decision, string? Comment);

public sealed class Bills(Database database, Access access, SyncClient sync, RulesClient rules)
{
    private static readonly string[] Editable = ["Draft", "Returned", "Submitted", "Refused"];

    public async Task<BillView> ViewAsync(int billId, CancellationToken stop)
    {
        await access.BillAsync(billId, stop);
        var me = await access.PersonAsync(stop);
        var head = await HeadAsync(billId, stop);
        var lines = await LinesAsync(billId, stop);
        var limit = await LimitAsync(stop);
        var history = await database.QueryAsync<HistoryRow>(
            "SELECT a.At, ISNULL(u.DisplayName, N'System') AS Who, a.Action, a.Detail FROM ops.AuditLog a LEFT JOIN sec.AppUser u ON u.UserId = a.UserId WHERE a.ObjectType = N'Bill' AND a.ObjectId = @id ORDER BY a.AuditId",
            new { id = billId.ToString(System.Globalization.CultureInfo.InvariantCulture) }, stop);
        var works = await WorksOnAsync(me, head.ProjectId, stop);
        var prepared = await PreparedAsync(me, billId, stop);
        var findings = head.Status is "Posted" or "Rejected" ? [] : await rules.CheckAsync(await FactsAsync(head, lines, limit, stop), stop);
        return new(head, lines, findings, history, limit, await NeedsSaveAsync(billId, stop), works && Editable.Contains(head.Status), me.IsApprover && !prepared && head.Status == "Submitted");
    }

    public async Task<int> SaveAsync(int billId, SaveBill save, CancellationToken stop)
    {
        await access.BillAsync(billId, stop);
        var me = await access.PersonAsync(stop);
        return await database.CallAsync<int>(
            "bill.SaveVersion", new { BillId = billId, save.ExpectedVersion, me.UserId, Lines = JsonSerializer.Serialize(save.Lines, JsonSerializerOptions.Web) }, "NewVersion", stop);
    }

    public async Task SubmitAsync(int billId, SubmitBill submit, CancellationToken stop)
    {
        await access.BillAsync(billId, stop);
        var me = await access.PersonAsync(stop);
        var checkedAt = await CheckAgainstSapAsync(billId, submit.Version, stop);

        var head = await HeadAsync(billId, stop);
        if (head.Version != submit.Version)
        {
            throw new StopException(StatusCodes.Status409Conflict, "Someone saved a newer version.");
        }

        var findings = await rules.CheckAsync(await FactsAsync(head, await LinesAsync(billId, stop), await LimitAsync(stop), stop), stop);
        if (findings.FirstOrDefault(f => f.Severity == Severity.Block) is { } block)
        {
            throw new StopException(StatusCodes.Status422UnprocessableEntity, block.Message);
        }

        var confirmed = submit.Confirmed ?? [];
        var needed = findings.Where(f => f.Severity == Severity.Confirm).ToList();
        if (needed.Any(f => !confirmed.Contains(f.Key)))
        {
            throw new StopException(StatusCodes.Status422UnprocessableEntity, "Please confirm every open question first.");
        }

        foreach (var f in needed)
        {
            await database.ExecuteAsync(
                """
                INSERT bill.Confirmation (BillId, VersionNo, FindingKey, ConfirmedBy) SELECT @billId, @Version, @Key, @UserId
                WHERE NOT EXISTS (SELECT 1 FROM bill.Confirmation WHERE BillId = @billId AND VersionNo = @Version AND FindingKey = @Key)
                """,
                new { billId, submit.Version, f.Key, me.UserId }, stop);
        }

        await database.CallAsync("bill.Submit", new { BillId = billId, VersionNo = submit.Version, me.UserId, SapCheckedAt = checkedAt }, stop);
    }

    public async Task DecideAsync(int billId, DecideBill decide, CancellationToken stop)
    {
        await access.BillAsync(billId, stop);
        var me = await access.PersonAsync(stop);
        byte[] hash;
        try
        {
            hash = Convert.FromHexString(decide.ContentHash ?? string.Empty);
        }
        catch (FormatException)
        {
            throw new StopException(StatusCodes.Status400BadRequest, "The bill could not be read. Please open it again.");
        }

        DateTime? checkedAt = null;
        if (decide.Decision == "Approve" && (await HeadAsync(billId, stop)).Status == "Submitted")
        {
            checkedAt = await CheckAgainstSapAsync(billId, decide.Version, stop);
        }

        // A second click finds the first decision and changes nothing, so it needs no new check.
        checkedAt ??= DateTime.UtcNow;
        await database.CallAsync("bill.Decide", new { BillId = billId, VersionNo = decide.Version, ContentHash = hash, me.UserId, decide.Decision, decide.Comment, SapCheckedAt = checkedAt }, stop);
    }

    private async Task<DateTime> CheckAgainstSapAsync(int billId, int version, CancellationToken stop)
    {
        var projectId = await database.SingleAsync<string>("SELECT ProjectId FROM bill.Bill WHERE BillId = @billId", new { billId }, stop);
        await sync.ProjectAsync(projectId!, stop);
        await database.CallAsync("bill.CheckAgainstCopy", new { BillId = billId, VersionNo = version }, stop);
        return DateTime.UtcNow;
    }

    private async Task<BillHead> HeadAsync(int billId, CancellationToken stop) => await database.SingleAsync<BillHead>(
        """
        SELECT b.BillId, b.ProjectId, p.ProjectName, p.CustomerName, p.Currency, p.PurchaseOrder, b.Status, b.CurrentVersion AS Version, u.DisplayName AS PreparedBy, p.SyncedAt AS DataAsOf, b.SapDocument,
          CONVERT(nvarchar(64), v.ContentHash, 2) AS ContentHash, d.Comment AS DecisionComment, o.Status AS PostingStatus, o.Message AS PostingMessage
        FROM bill.Bill b JOIN sap.Project p ON p.ProjectId = b.ProjectId
        LEFT JOIN bill.BillVersion v ON v.BillId = b.BillId AND v.VersionNo = b.CurrentVersion
        JOIN sec.AppUser u ON u.UserId = ISNULL(v.SavedBy, b.CreatedBy)
        LEFT JOIN bill.Decision d ON d.BillId = b.BillId AND d.VersionNo = b.CurrentVersion
        LEFT JOIN ops.Posting o ON o.BillId = b.BillId AND o.VersionNo = b.CurrentVersion
        WHERE b.BillId = @billId
        """,
        new { billId }, stop) ?? throw StopException.NotAvailable();

    // While a bill can be edited it shows today's open entries with the choices of the last version. After that it shows exactly what was saved.
    private Task<IReadOnlyList<BillLine>> LinesAsync(int billId, CancellationToken stop) => database.QueryAsync<BillLine>(
        """
        SELECT e.EntryId, e.EntryType AS Type, CAST(e.PostingDate AS datetime2(0)) AS PostingDate, e.Grade, e.EntryText AS Text, e.Quantity, e.AppliedRate, r.HourlyRate AS AgreedRate,
          CAST(CASE WHEN EXISTS (SELECT 1 FROM sap.PlannedHours h WHERE h.ProjectId = b.ProjectId AND h.SapPartnerId = e.SapPartnerId AND h.IsDeleted = 0) THEN 1 ELSE 0 END AS bit) AS PersonIsPlanned,
          CASE WHEN b.Status IN (N'Draft', N'Returned', N'Refused') THEN e.OpenAmount ELSE l.OpenAmount END AS OpenAmount,
          CASE WHEN l.EntryId IS NULL OR (l.OpenAmount <> e.OpenAmount AND b.Status IN (N'Draft', N'Returned', N'Refused')) THEN e.OpenAmount ELSE l.BillAmount END AS Bill,
          CASE WHEN l.EntryId IS NULL OR (l.OpenAmount <> e.OpenAmount AND b.Status IN (N'Draft', N'Returned', N'Refused')) THEN 0 ELSE l.PostponeAmount END AS Postpone,
          CASE WHEN l.EntryId IS NULL OR (l.OpenAmount <> e.OpenAmount AND b.Status IN (N'Draft', N'Returned', N'Refused')) THEN 0 ELSE l.WriteOffAmount END AS WriteOff,
          l.WriteOffReason AS Reason
        FROM bill.Bill b
        JOIN sap.BillingElement el ON el.ProjectId = b.ProjectId
        JOIN sap.OpenEntry e ON e.BillingElementId = el.BillingElementId
        LEFT JOIN bill.BillLine l ON l.BillId = b.BillId AND l.VersionNo = b.CurrentVersion AND l.EntryId = e.EntryId
        LEFT JOIN sap.AgreedRate r ON r.ProjectId = b.ProjectId AND r.Grade = e.Grade
        WHERE b.BillId = @billId AND ((b.Status IN (N'Draft', N'Returned', N'Refused') AND e.IsDeleted = 0) OR (b.Status NOT IN (N'Draft', N'Returned', N'Refused') AND l.EntryId IS NOT NULL))
        ORDER BY e.PostingDate, e.EntryId
        """,
        new { billId }, stop);

    /// <summary>True when the last saved version is not what a manager would submit now: nothing saved, returned, or changed in SAP.</summary>
    private async Task<bool> NeedsSaveAsync(int billId, CancellationToken stop) => await database.SingleAsync<bool>(
        """
        SELECT CAST(CASE WHEN b.CurrentVersion = 0 OR b.Status IN (N'Returned', N'Refused')
          OR EXISTS (SELECT 1 FROM bill.BillLine l JOIN sap.OpenEntry e ON e.EntryId = l.EntryId WHERE l.BillId = b.BillId AND l.VersionNo = b.CurrentVersion AND (e.IsDeleted = 1 OR e.OpenAmount <> l.OpenAmount))
          OR EXISTS (SELECT 1 FROM sap.BillingElement el JOIN sap.OpenEntry e ON e.BillingElementId = el.BillingElementId WHERE el.ProjectId = b.ProjectId AND e.IsDeleted = 0
            AND NOT EXISTS (SELECT 1 FROM bill.BillLine l WHERE l.BillId = b.BillId AND l.VersionNo = b.CurrentVersion AND l.EntryId = e.EntryId))
          THEN 1 ELSE 0 END AS bit) FROM bill.Bill b WHERE b.BillId = @billId
        """,
        new { billId }, stop);

    private async Task<BillFacts> FactsAsync(BillHead head, IReadOnlyList<BillLine> lines, decimal limit, CancellationToken stop)
    {
        var blocks = await database.QueryAsync<string>("SELECT BlockReason FROM sap.BillingElement WHERE ProjectId = @ProjectId AND IsDeleted = 0 AND BlockReason IS NOT NULL", head, stop);
        var planned = await database.SingleAsync<decimal>("SELECT ISNULL(SUM(Hours), 0) FROM sap.PlannedHours WHERE ProjectId = @ProjectId AND IsDeleted = 0", head, stop);
        return new(head.PurchaseOrder, blocks, planned, limit,
            [.. lines.Select(l => new LineFacts(l.EntryId, l.Type, l.Grade, l.Quantity, l.AppliedRate, l.AgreedRate, l.PersonIsPlanned, l.OpenAmount, l.WriteOff))]);
    }

    private async Task<decimal> LimitAsync(CancellationToken stop) => await database.SingleAsync<decimal?>("SELECT ref.CurrentSetting(N'WriteOffApprovalLimit')", null, stop) ?? 0;

    private async Task<bool> WorksOnAsync(Person me, string projectId, CancellationToken stop) =>
        await database.SingleAsync<int>("SELECT COUNT(*) FROM sec.ProjectAssignment WHERE UserId = @UserId AND ProjectId = @projectId AND ValidTo IS NULL", new { me.UserId, projectId }, stop) > 0;

    private async Task<bool> PreparedAsync(Person me, int billId, CancellationToken stop) =>
        await database.SingleAsync<int>("SELECT (SELECT COUNT(*) FROM bill.BillVersion WHERE BillId = @billId AND SavedBy = @UserId) + (SELECT COUNT(*) FROM bill.Bill WHERE BillId = @billId AND CreatedBy = @UserId)", new { billId, me.UserId }, stop) > 0;
}
