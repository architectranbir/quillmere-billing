using System.Text.Json;
using Quillmere.Platform;
using Quillmere.Rules;

namespace Quillmere.BillingApp;

public sealed record BillHead(
    int BillId, string ProjectId, string ProjectName, string? CustomerName, string Currency, string? PurchaseOrder, string Status, int Version, string PreparedBy, DateTime DataAsOf, string? SapDocument,
    string? ContentHash, string? DecisionComment, string? PostingStatus, string? PostingMessage, string? BillingCurrency, string? BusinessUnit, DateTime? RequestedAt,
    string? CustomerId, string? BillingEmail, bool IsMemberFirm, string? EndClient, string? ReceivingCode, string? RequestNote);

/// <summary>What SAP will add or needs to know. Tax and other currency are estimates until SAP has posted the bill.</summary>
public sealed record MoneyView(
    string? TaxDescription, decimal? TaxPercentage, decimal? ExchangeRate, DateTime? ExchangeDate, string? ExchangeSource, bool IsFixedPrice, decimal? ContractValue, decimal? BilledToDate, decimal? OpenCost, decimal? PlannedMargin);

/// <summary>When Finance has to approve. Reason is about the saved version, and null when it needs no approval.</summary>
public sealed record ApprovalView(bool EveryBill, decimal WriteOffPercent, string? Reason);

public sealed record PendingView(string ItemId, string Type, string Text, decimal Amount, DateTime? ExpectedOn, string? AccrualStatus, string? SapDocument, string? Message);

public sealed record BillTextView(string Text, bool DraftedByAi);

public sealed record HistoryRow(DateTime At, string Who, string Action, string? Detail);

public sealed record BillView(BillHead Bill, IReadOnlyList<Row> Lines, IReadOnlyList<Finding> Findings, IReadOnlyList<HistoryRow> History, decimal WriteOffLimit, ApprovalView Approval, MoneyView Money, BillTextView? Text, IReadOnlyList<PendingView> Pending, bool NeedsSave, bool CanEdit, bool CanDecide, string Summary);

public sealed record LineChoice(string EntryId, decimal Bill, decimal Postpone, decimal WriteOff, string? Reason);

public sealed record SaveBill(int ExpectedVersion, IReadOnlyList<LineChoice> Lines, string? Text = null, bool DraftedByAi = false);

public sealed record SubmitBill(int Version, IReadOnlyList<string>? Confirmed, string? Note = null);

public sealed record DecideBill(int Version, string ContentHash, string Decision, string? Comment);

public sealed class Bills(Database database, Access access, SyncClient sync, Facts facts)
{
    private const int MaxNote = 500;

    private static readonly string[] Editable = ["Draft", "Returned", "Submitted", "Refused"];

    public async Task<BillView> ViewAsync(int billId, CancellationToken stop)
    {
        await access.BillAsync(billId, stop);
        var me = await access.PersonAsync(stop);
        var head = await HeadAsync(billId, stop);
        var lines = await LinesAsync(billId, stop);
        var limit = await LimitAsync(head.BusinessUnit, stop);
        var history = await database.QueryAsync<HistoryRow>(
            "SELECT a.At, ISNULL(u.DisplayName, N'System') AS Who, a.Action, a.Detail FROM ops.AuditLog a LEFT JOIN sec.AppUser u ON u.UserId = a.UserId WHERE a.ObjectType = N'Bill' AND a.ObjectId = @id ORDER BY a.AuditId",
            new { id = billId.ToString(System.Globalization.CultureInfo.InvariantCulture) }, stop);
        var works = await WorksOnAsync(me, head.ProjectId, stop);
        var prepared = await PreparedAsync(me, billId, stop);
        var findings = head.Status is "Posted" or "Rejected" ? [] : await CheckAsync(head.ProjectId, stop);
        var approval = await ApprovalAsync(billId, head.Version, stop);
        return new(head, lines, findings, history, limit, approval, await MoneyAsync(head.ProjectId, stop), await TextAsync(billId, head.Version, stop), await PendingAsync(head.ProjectId, stop), await NeedsSaveAsync(billId, stop), works && Editable.Contains(head.Status), me.IsApprover && !prepared && head.Status == "Submitted",
            Summary.Of(new(head.Currency, head.Status, lines.Sum(l => l.OpenAmount), lines.Sum(l => l.Bill), lines.Sum(l => l.Postpone), lines.Sum(l => l.WriteOff), approval.Reason, findings)));
    }

    public async Task<int> SaveAsync(int billId, SaveBill save, CancellationToken stop)
    {
        await access.BillAsync(billId, stop);
        var me = await access.PersonAsync(stop);
        return await database.CallAsync<int>(
            "bill.SaveVersion", new { BillId = billId, save.ExpectedVersion, me.UserId, Lines = JsonSerializer.Serialize(save.Lines, JsonSerializerOptions.Web), Text = string.IsNullOrWhiteSpace(save.Text) ? null : save.Text.Trim(), save.DraftedByAi }, "NewVersion", stop);
    }

    /// <summary>Returns true when Finance has to approve. Otherwise the bill is already on its way to SAP.</summary>
    public async Task<bool> SubmitAsync(int billId, SubmitBill submit, CancellationToken stop)
    {
        await access.BillAsync(billId, stop);
        var me = await access.PersonAsync(stop);
        if (submit.Note?.Trim().Length > MaxNote)
        {
            throw new StopException(StatusCodes.Status400BadRequest, $"A note can have up to {MaxNote} characters.");
        }

        var checkedAt = await CheckAgainstSapAsync(billId, submit.Version, stop);

        var head = await HeadAsync(billId, stop);
        if (head.Version != submit.Version)
        {
            throw new StopException(StatusCodes.Status409Conflict, "Someone saved a newer version.");
        }

        var findings = await CheckAsync(head.ProjectId, stop);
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

        // The note belongs to one version, like the lines. It is not part of the bill and never goes to SAP.
        if (!string.IsNullOrWhiteSpace(submit.Note))
        {
            await database.ExecuteAsync(
                "INSERT bill.RequestNote (BillId, VersionNo, Note, WrittenBy) SELECT @billId, @Version, @Note, @UserId WHERE NOT EXISTS (SELECT 1 FROM bill.RequestNote WHERE BillId = @billId AND VersionNo = @Version)",
                new { billId, submit.Version, Note = submit.Note.Trim(), me.UserId }, stop);
        }

        return await database.CallAsync<int>("bill.Submit", new { BillId = billId, VersionNo = submit.Version, me.UserId, SapCheckedAt = checkedAt }, "NeedsApproval", stop) == 1;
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

    /// <summary>Asks SAP for an accrual, so a cost that is not booked yet can go on this bill.</summary>
    public async Task AccrueAsync(int billId, string itemId, CancellationToken stop)
    {
        await access.BillAsync(billId, stop);
        var me = await access.PersonAsync(stop);
        var projectId = await database.SingleAsync<string>("SELECT ProjectId FROM bill.Bill WHERE BillId = @billId", new { billId }, stop);
        await database.CallAsync("ops.RequestAccrual", new { ProjectId = projectId, ItemId = itemId, me.UserId }, stop);
    }

    /// <summary>Reads the project from SAP again, for example after an accrual was posted.</summary>
    public async Task RefreshAsync(int billId, CancellationToken stop)
    {
        await access.BillAsync(billId, stop);
        await sync.ProjectAsync((await HeadAsync(billId, stop)).ProjectId, stop);
    }

    private async Task<ApprovalView> ApprovalAsync(int billId, int version, CancellationToken stop) => (await database.SingleAsync<ApprovalView>(
        """
        SELECT CAST(ISNULL(ref.CurrentSetting(N'ApproveEveryBill'), 1) AS bit) AS EveryBill, ISNULL(ref.CurrentSetting(N'WriteOffApprovalPercent'), 0) AS WriteOffPercent, bill.ApprovalReason(@billId, @version) AS Reason
        """,
        new { billId, version }, stop))!;

    private async Task<MoneyView> MoneyAsync(string projectId, CancellationToken stop) => (await database.SingleAsync<MoneyView>(
        """
        SELECT t.Description AS TaxDescription, t.Percentage AS TaxPercentage, x.Rate AS ExchangeRate, CAST(x.RateDate AS datetime2(0)) AS ExchangeDate, x.Source AS ExchangeSource,
          ISNULL(d.IsFixedPrice, CAST(0 AS bit)) AS IsFixedPrice, d.ContractValue, d.BilledToDate, d.OpenCost, d.PlannedMargin
        FROM sap.Project p LEFT JOIN sap.BillingDetail d ON d.ProjectId = p.ProjectId
        OUTER APPLY (SELECT TOP (1) Description, Percentage FROM ref.TaxCode WHERE Code = d.TaxCode AND ValidFrom <= SYSUTCDATETIME() ORDER BY ValidFrom DESC) t
        OUTER APPLY (SELECT TOP (1) Rate, RateDate, Source FROM sap.ExchangeRate WHERE FromCurrency = p.Currency AND ToCurrency = d.BillingCurrency ORDER BY RateDate DESC) x
        WHERE p.ProjectId = @projectId
        """,
        new { projectId }, stop))!;

    private Task<BillTextView?> TextAsync(int billId, int version, CancellationToken stop) =>
        database.SingleAsync<BillTextView>("SELECT Text, DraftedByAi FROM bill.BillText WHERE BillId = @billId AND VersionNo = @version", new { billId, version }, stop);

    private Task<IReadOnlyList<PendingView>> PendingAsync(string projectId, CancellationToken stop) => database.QueryAsync<PendingView>(
        """
        SELECT i.ItemId, i.ItemType AS Type, i.ItemText AS Text, i.Amount, CAST(i.ExpectedOn AS datetime2(0)) AS ExpectedOn, a.Status AS AccrualStatus, a.SapDocument, a.Message
        FROM sap.PendingItem i OUTER APPLY (SELECT TOP (1) Status, SapDocument, Message FROM ops.Accrual WHERE ProjectId = i.ProjectId AND ItemId = i.ItemId ORDER BY AccrualId DESC) a
        WHERE i.ProjectId = @projectId ORDER BY i.ItemId
        """,
        new { projectId }, stop);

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
          CONVERT(nvarchar(64), v.ContentHash, 2) AS ContentHash, d.Comment AS DecisionComment, o.Status AS PostingStatus, o.Message AS PostingMessage, bd.BillingCurrency, bd.BusinessUnit, v.SavedAt AS RequestedAt,
          p.CustomerId, bd.BillingEmail, ISNULL(bd.IsMemberFirm, CAST(0 AS bit)) AS IsMemberFirm, bd.EndClient, bd.ReceivingCode, n.Note AS RequestNote
        FROM bill.Bill b JOIN sap.Project p ON p.ProjectId = b.ProjectId
        LEFT JOIN bill.BillVersion v ON v.BillId = b.BillId AND v.VersionNo = b.CurrentVersion
        JOIN sec.AppUser u ON u.UserId = ISNULL(v.SavedBy, b.CreatedBy)
        LEFT JOIN bill.Decision d ON d.BillId = b.BillId AND d.VersionNo = b.CurrentVersion
        LEFT JOIN sap.BillingDetail bd ON bd.ProjectId = b.ProjectId
        LEFT JOIN ops.Posting o ON o.BillId = b.BillId AND o.VersionNo = b.CurrentVersion
        LEFT JOIN bill.RequestNote n ON n.BillId = b.BillId AND n.VersionNo = b.CurrentVersion
        WHERE b.BillId = @billId
        """,
        new { billId }, stop) ?? throw StopException.NotAvailable();

    private Task<IReadOnlyList<Row>> LinesAsync(int billId, CancellationToken stop) => database.QueryAsync<Row>(BillLines.Sql("b.BillId = @billId"), new { billId }, stop);

    private async Task<IReadOnlyList<Finding>> CheckAsync(string projectId, CancellationToken stop) => (await facts.CheckAsync([projectId], stop)).GetValueOrDefault(projectId, []);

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

    private async Task<decimal> LimitAsync(string? businessUnit, CancellationToken stop) => await database.SingleAsync<decimal?>(
        "SELECT ISNULL((SELECT TOP (1) Amount FROM ref.WriteOffLimit WHERE BusinessUnit = @businessUnit AND ValidFrom <= SYSUTCDATETIME() ORDER BY ValidFrom DESC), ref.CurrentSetting(N'WriteOffApprovalLimit'))", new { businessUnit }, stop) ?? 0;

    private async Task<bool> WorksOnAsync(Person me, string projectId, CancellationToken stop) =>
        await database.SingleAsync<int>("SELECT COUNT(*) FROM sec.ProjectAssignment WHERE UserId = @UserId AND ProjectId = @projectId AND ValidTo IS NULL", new { me.UserId, projectId }, stop) > 0;

    private async Task<bool> PreparedAsync(Person me, int billId, CancellationToken stop) =>
        await database.SingleAsync<int>("SELECT (SELECT COUNT(*) FROM bill.BillVersion WHERE BillId = @billId AND SavedBy = @UserId) + (SELECT COUNT(*) FROM bill.Bill WHERE BillId = @billId AND CreatedBy = @UserId)", new { billId, me.UserId }, stop) > 0;
}
