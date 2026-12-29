using Quillmere.Platform;
using Quillmere.Rules;

namespace Quillmere.BillingApp;

public sealed record QueueRow(
    string ProjectId, string? ProjectName, string? CustomerId, string? CustomerName, string? Currency, string? BusinessUnit, DateTime? StartDate, DateTime? EndDate, DateTime? BillingDue, DateTime? DataAsOf, decimal OpenAmount,
    int? BillId, string? BillStatus, string? ProfitCentre, string? Managers, decimal? WriteOffAmount, bool Decided, string? DecisionComment, DateTime? ChangedAt)
{
    public IReadOnlyList<Finding> Findings { get; init; } = [];
}

public sealed record ApprovalRow(
    int BillId, string ProjectId, string ProjectName, string? CustomerName, string Currency, decimal BillAmount, decimal PostponeAmount, decimal WriteOffAmount, decimal WriteOffLimit, string RequestedBy, DateTime RequestedAt, string Status,
    bool DecidedByMe, string? BusinessUnit, decimal OpenAmount, int Bookings, bool NeededApproval, DateTime? DecidedAt, string? DecisionComment);

/// <summary>The lists: the projects of a manager, and the bills of an approver.</summary>
public sealed class Queue(Database database, Access access, Facts facts)
{
    public async Task<IReadOnlyList<QueueRow>> MineAsync(CancellationToken stop)
    {
        var me = await access.PersonAsync(stop);
        await access.FreshAsync(stop);
        var rows = await database.QueryAsync<QueueRow>(
            """
            SELECT a.ProjectId, p.ProjectName, p.CustomerId, p.CustomerName, p.Currency, d.BusinessUnit, CAST(p.StartDate AS datetime2(0)) AS StartDate, CAST(p.EndDate AS datetime2(0)) AS EndDate,
              (SELECT CAST(MIN(el.NextBillingDate) AS datetime2(0)) FROM sap.BillingElement el WHERE el.ProjectId = a.ProjectId AND el.IsDeleted = 0) AS BillingDue, p.SyncedAt AS DataAsOf,
              ISNULL((SELECT SUM(e.OpenAmount) FROM sap.BillingElement el JOIN sap.OpenEntry e ON e.BillingElementId = el.BillingElementId WHERE el.ProjectId = a.ProjectId AND e.IsDeleted = 0), 0) AS OpenAmount,
              b.BillId, b.Status AS BillStatus, p.ProfitCentre,
              (SELECT STRING_AGG(m.DisplayName, N', ') WITHIN GROUP (ORDER BY m.DisplayName) FROM (SELECT DISTINCT u.DisplayName FROM sec.ProjectAssignment pa JOIN sec.AppUser u ON u.UserId = pa.UserId
                WHERE pa.ProjectId = a.ProjectId AND pa.RoleCode = N'Manager' AND pa.ValidTo IS NULL) m) AS Managers,
              v.WriteOffAmount, CAST(CASE WHEN dc.DecisionId IS NULL THEN 0 ELSE 1 END AS bit) AS Decided, dc.Comment AS DecisionComment, ISNULL(dc.DecidedAt, v.SavedAt) AS ChangedAt
            FROM (SELECT DISTINCT ProjectId FROM sec.ProjectAssignment WHERE UserId = @UserId AND ValidTo IS NULL) a
            LEFT JOIN sap.Project p ON p.ProjectId = a.ProjectId AND p.IsDeleted = 0
            LEFT JOIN sap.BillingDetail d ON d.ProjectId = a.ProjectId
            OUTER APPLY (SELECT TOP (1) BillId, Status, CurrentVersion FROM bill.Bill WHERE ProjectId = a.ProjectId ORDER BY BillId DESC) b
            LEFT JOIN bill.BillVersion v ON v.BillId = b.BillId AND v.VersionNo = b.CurrentVersion
            LEFT JOIN bill.Decision dc ON dc.BillId = b.BillId AND dc.VersionNo = b.CurrentVersion
            ORDER BY CASE WHEN p.ProjectId IS NULL THEN 1 ELSE 0 END, a.ProjectId
            """,
            me, stop);
        var findings = await facts.CheckAsync([.. rows.Where(r => r.ProjectName is not null && r.OpenAmount != 0).Select(r => r.ProjectId)], stop);
        return [.. rows.Select(r => r with { Findings = findings.GetValueOrDefault(r.ProjectId, []) })];
    }

    public async Task<IReadOnlyList<ApprovalRow>> ApprovalsAsync(CancellationToken stop)
    {
        var me = await access.PersonAsync(stop);
        if (!me.IsApprover)
        {
            throw StopException.NotAvailable();
        }

        return await database.QueryAsync<ApprovalRow>(
            """
            SELECT TOP (200) b.BillId, b.ProjectId, p.ProjectName, p.CustomerName, p.Currency, v.BillAmount, v.PostponeAmount, v.WriteOffAmount,
              ISNULL((SELECT TOP (1) Amount FROM ref.WriteOffLimit l JOIN sap.BillingDetail bd ON bd.BusinessUnit = l.BusinessUnit WHERE bd.ProjectId = b.ProjectId AND l.ValidFrom <= SYSUTCDATETIME() ORDER BY l.ValidFrom DESC),
                ISNULL(ref.CurrentSetting(N'WriteOffApprovalLimit'), 0)) AS WriteOffLimit,
              u.DisplayName AS RequestedBy, v.SavedAt AS RequestedAt, b.Status, CAST(CASE WHEN d.DecidedBy = @UserId THEN 1 ELSE 0 END AS bit) AS DecidedByMe,
              bu.BusinessUnit, (SELECT SUM(l.OpenAmount) FROM bill.BillLine l WHERE l.BillId = b.BillId AND l.VersionNo = b.CurrentVersion) AS OpenAmount,
              (SELECT COUNT(*) FROM bill.BillLine l WHERE l.BillId = b.BillId AND l.VersionNo = b.CurrentVersion AND l.WriteOffAmount > 0) AS Bookings,
              CAST(CASE WHEN b.Status = N'Submitted' OR d.DecisionId IS NOT NULL THEN 1 ELSE 0 END AS bit) AS NeededApproval, d.DecidedAt, d.Comment AS DecisionComment
            FROM bill.Bill b JOIN bill.BillVersion v ON v.BillId = b.BillId AND v.VersionNo = b.CurrentVersion JOIN sap.Project p ON p.ProjectId = b.ProjectId JOIN sec.AppUser u ON u.UserId = v.SavedBy
            LEFT JOIN bill.Decision d ON d.BillId = b.BillId AND d.VersionNo = b.CurrentVersion
            LEFT JOIN sap.BillingDetail bu ON bu.ProjectId = b.ProjectId
            WHERE b.Status = N'Submitted' OR d.DecisionId IS NOT NULL OR (v.WriteOffAmount > 0 AND b.Status IN (N'Approved', N'Posted', N'Refused')) ORDER BY CASE WHEN b.Status = N'Submitted' THEN 0 ELSE 1 END, v.SavedAt
            """,
            me, stop);
    }
}
