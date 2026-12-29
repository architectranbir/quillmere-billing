using Quillmere.Platform;
using Quillmere.Rules;

namespace Quillmere.BillingApp;

/// <summary>Collects the facts for the billing checks, for one project or for a whole queue, always with the same number of queries.</summary>
public sealed class Facts(Database database)
{
    public async Task<IReadOnlyDictionary<string, IReadOnlyList<Finding>>> CheckAsync(IReadOnlyList<string> projectIds, CancellationToken stop)
    {
        ArgumentNullException.ThrowIfNull(projectIds);
        if (projectIds.Count == 0)
        {
            return new Dictionary<string, IReadOnlyList<Finding>>();
        }

        var ids = new { projectIds };
        var heads = await database.QueryAsync<Head>(
            """
            SELECT p.ProjectId, p.PurchaseOrder, d.BillingEmail, p.Currency, d.BillingCurrency, ISNULL(d.IsMemberFirm, CAST(0 AS bit)) AS IsMemberFirm, d.EndClient, d.ReceivingCode,
              d.TaxCode, t.Description AS TaxDescription, ISNULL(t.NeedsConfirmation, CAST(0 AS bit)) AS TaxNeedsConfirmation, x.Rate AS ExchangeRate, CAST(x.RateDate AS datetime2(0)) AS ExchangeDate, x.Source AS ExchangeSource,
              ISNULL(d.IsFixedPrice, CAST(0 AS bit)) AS IsFixedPrice, d.ContractValue, d.BilledToDate,
              (SELECT TOP (1) bt.Text FROM bill.Bill b JOIN bill.BillText bt ON bt.BillId = b.BillId AND bt.VersionNo = b.CurrentVersion WHERE b.ProjectId = p.ProjectId AND b.Status NOT IN (N'Posted', N'Rejected')) AS Text,
              ISNULL(ref.CurrentSetting(N'PendingItemLimit'), 0) AS PendingLimit,
              ISNULL((SELECT TOP (1) Amount FROM ref.WriteOffLimit l WHERE l.BusinessUnit = d.BusinessUnit AND l.ValidFrom <= SYSUTCDATETIME() ORDER BY l.ValidFrom DESC), ISNULL(ref.CurrentSetting(N'WriteOffApprovalLimit'), 0)) AS WriteOffLimit, ISNULL(ref.CurrentSetting(N'WriteOffApprovalPercent'), 0) AS ApprovalPercent,
              CAST(ISNULL(ref.CurrentSetting(N'OldEntryDays'), 180) AS int) AS OldEntryDays, CAST(ISNULL(ref.CurrentSetting(N'OftenPostponed'), 2) AS int) AS OftenPostponed
            FROM sap.Project p LEFT JOIN sap.BillingDetail d ON d.ProjectId = p.ProjectId
            OUTER APPLY (SELECT TOP (1) Description, NeedsConfirmation FROM ref.TaxCode WHERE Code = d.TaxCode AND ValidFrom <= SYSUTCDATETIME() ORDER BY ValidFrom DESC) t
            OUTER APPLY (SELECT TOP (1) Rate, RateDate, Source FROM sap.ExchangeRate WHERE FromCurrency = p.Currency AND ToCurrency = d.BillingCurrency ORDER BY RateDate DESC) x
            WHERE p.ProjectId IN @projectIds
            """,
            ids, stop);
        var blocks = await database.QueryAsync<Block>("SELECT ProjectId, BlockReason AS Reason FROM sap.BillingElement WHERE ProjectId IN @projectIds AND IsDeleted = 0 AND BlockReason IS NOT NULL", ids, stop);
        var pending = await database.QueryAsync<PendingRow>(
            """
            SELECT i.ProjectId, i.ItemId, i.ItemText AS Text, i.Amount FROM sap.PendingItem i WHERE i.ProjectId IN @projectIds
              AND NOT EXISTS (SELECT 1 FROM ops.Accrual a WHERE a.ProjectId = i.ProjectId AND a.ItemId = i.ItemId AND a.Status <> N'Refused') ORDER BY i.ItemId
            """,
            ids, stop);
        var plan = await database.QueryAsync<PlanRow>(
            """
            SELECT h.ProjectId, w.WorkPackageName AS WorkPackage, SUM(h.Hours) AS Hours FROM sap.PlannedHours h JOIN sap.WorkPackage w ON w.ProjectId = h.ProjectId AND w.WorkPackageId = h.WorkPackageId
            WHERE h.ProjectId IN @projectIds AND h.IsDeleted = 0 GROUP BY h.ProjectId, w.WorkPackageName
            """,
            ids, stop);
        var expenses = await database.QueryAsync<Block>("SELECT ProjectId, ExpenseType AS Reason FROM sap.PlannedExpense WHERE ProjectId IN @projectIds", ids, stop);
        var lines = (await database.QueryAsync<Row>(BillLines.Sql("b.IsLatest = 1 AND b.ProjectId IN @projectIds"), ids, stop)).ToLookup(l => l.ProjectId, StringComparer.OrdinalIgnoreCase);

        BillFacts[] bills =
            [.. heads.Select(h => new BillFacts(
                h.ProjectId, h.PurchaseOrder, h.BillingEmail, h.Currency, h.BillingCurrency, h.IsMemberFirm, h.EndClient, h.ReceivingCode, [.. blocks.Where(b => b.ProjectId == h.ProjectId).Select(b => b.Reason)],
                h.TaxCode, h.TaxDescription, h.TaxNeedsConfirmation, h.ExchangeRate, h.ExchangeDate, h.ExchangeSource, h.IsFixedPrice, h.ContractValue, h.BilledToDate, h.Text,
                [.. pending.Where(p => p.ProjectId == h.ProjectId).Select(p => new PendingFacts(p.ItemId, p.Text, p.Amount))], h.PendingLimit,
                [.. plan.Where(p => p.ProjectId == h.ProjectId).Select(p => new WorkPackagePlan(p.WorkPackage, p.Hours))], [.. expenses.Where(e => e.ProjectId == h.ProjectId).Select(e => e.Reason)], h.WriteOffLimit, h.ApprovalPercent, h.OldEntryDays, h.OftenPostponed,
                [.. lines[h.ProjectId].Select(l => new LineFacts(l.EntryId, l.Type, l.Grade, l.Quantity, l.AppliedRate, l.AgreedRate, l.RateCap, l.PersonIsPlanned, l.PersonIsChargeable, l.AgeInDays, l.TimesPostponed, l.OpenAmount, l.WriteOff, l.Bill, l.WorkPackage, l.DueOn > DateTime.UtcNow.Date, l.ExpenseType))]))];
        return bills.Select(BillRules.Check).ToDictionary(r => r.ProjectId, r => r.Findings);
    }

    private sealed record Head(
        string ProjectId, string? PurchaseOrder, string? BillingEmail, string Currency, string? BillingCurrency, bool IsMemberFirm, string? EndClient, string? ReceivingCode, string? TaxCode, string? TaxDescription, bool TaxNeedsConfirmation, decimal? ExchangeRate,
        DateTime? ExchangeDate, string? ExchangeSource, bool IsFixedPrice, decimal? ContractValue, decimal? BilledToDate, string? Text, decimal PendingLimit, decimal WriteOffLimit, decimal ApprovalPercent,
        int OldEntryDays, int OftenPostponed);

    private sealed record PendingRow(string ProjectId, string ItemId, string Text, decimal Amount);

    private sealed record PlanRow(string ProjectId, string WorkPackage, decimal Hours);

    private sealed record Block(string ProjectId, string Reason);
}

public sealed record Row(
    string ProjectId, string EntryId, string Type, DateTime PostingDate, string? Grade, string? Text, string? Element, decimal Quantity, decimal? AppliedRate, decimal? AgreedRate, decimal? RateCap, bool PersonIsPlanned,
    bool PersonIsChargeable, int AgeInDays, int TimesPostponed, decimal OpenAmount, decimal Bill, decimal Postpone, decimal WriteOff, string? Reason, string? WorkPackage, DateTime? DueOn, string? ExpenseType);

public static class BillLines
{
    /// <summary>
    /// The entries of the latest bill of each project. While a bill can be edited it shows today's open entries with the choices of the last version.
    /// After that it shows exactly what was saved. A project without an open bill shows its open entries.
    /// </summary>
    public static string Sql(string where) => $"""
        SELECT b.ProjectId, e.EntryId, e.EntryType AS Type, CAST(e.PostingDate AS datetime2(0)) AS PostingDate, e.Grade, e.EntryText AS Text, el.Description AS Element, e.Quantity, e.AppliedRate, r.HourlyRate AS AgreedRate, c.HourlyRate AS RateCap,
          CAST(CASE WHEN pp.SapPartnerId IS NULL AND NOT EXISTS (SELECT 1 FROM sap.PlannedHours h WHERE h.ProjectId = b.ProjectId AND h.SapPartnerId = e.SapPartnerId AND h.IsDeleted = 0) THEN 0 ELSE 1 END AS bit) AS PersonIsPlanned,
          ISNULL(pp.IsChargeable, CAST(1 AS bit)) AS PersonIsChargeable, DATEDIFF(DAY, e.PostingDate, SYSUTCDATETIME()) AS AgeInDays, e.TimesPostponed,
          CASE WHEN b.IsOpen = 1 THEN e.OpenAmount ELSE l.OpenAmount END AS OpenAmount,
          CASE WHEN x.UseSaved = 1 THEN l.BillAmount ELSE e.OpenAmount END AS Bill, CASE WHEN x.UseSaved = 1 THEN l.PostponeAmount ELSE 0 END AS Postpone, CASE WHEN x.UseSaved = 1 THEN l.WriteOffAmount ELSE 0 END AS WriteOff,
          l.WriteOffReason AS Reason, w.WorkPackageName AS WorkPackage, CAST(e.DueOn AS datetime2(0)) AS DueOn, e.ExpenseType
        FROM (
          SELECT p.ProjectId, ISNULL(n.BillId, 0) AS BillId, ISNULL(n.CurrentVersion, 0) AS CurrentVersion, CASE WHEN n.BillId IS NULL OR n.Status IN (N'Draft', N'Returned', N'Refused') THEN 1 ELSE 0 END AS IsOpen, 1 AS IsLatest
          FROM sap.Project p OUTER APPLY (SELECT TOP (1) BillId, CurrentVersion, Status FROM bill.Bill WHERE ProjectId = p.ProjectId AND Status NOT IN (N'Posted', N'Rejected') ORDER BY BillId DESC) n
          UNION ALL SELECT ProjectId, BillId, CurrentVersion, 0, 0 FROM bill.Bill WHERE Status IN (N'Posted', N'Rejected')
        ) b
        JOIN sap.BillingElement el ON el.ProjectId = b.ProjectId
        JOIN sap.OpenEntry e ON e.BillingElementId = el.BillingElementId
        LEFT JOIN sap.WorkPackage w ON w.ProjectId = b.ProjectId AND w.WorkPackageId = e.WorkPackageId
        LEFT JOIN bill.BillLine l ON l.BillId = b.BillId AND l.VersionNo = b.CurrentVersion AND l.EntryId = e.EntryId
        CROSS APPLY (SELECT CASE WHEN l.EntryId IS NULL OR (b.IsOpen = 1 AND l.OpenAmount <> e.OpenAmount) THEN 0 ELSE 1 END AS UseSaved) x
        LEFT JOIN sap.AgreedRate r ON r.ProjectId = b.ProjectId AND r.Grade = e.Grade
        LEFT JOIN sap.PlannedPerson pp ON pp.ProjectId = b.ProjectId AND pp.SapPartnerId = e.SapPartnerId
        OUTER APPLY (SELECT TOP (1) HourlyRate FROM ref.RateCap WHERE Grade = e.Grade AND ValidFrom <= SYSUTCDATETIME() ORDER BY ValidFrom DESC) c
        WHERE {where} AND ((b.IsOpen = 1 AND e.IsDeleted = 0) OR (b.IsOpen = 0 AND l.EntryId IS NOT NULL))
        ORDER BY e.PostingDate, e.EntryId
        """;
}
