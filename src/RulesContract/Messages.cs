namespace Quillmere.RulesContract;

public sealed record LineFacts(
    string EntryId, string Type, string? Grade, decimal Quantity, decimal? AppliedRate, decimal? AgreedRate, decimal? RateCap, bool PersonIsPlanned, bool PersonIsChargeable, int AgeInDays, int TimesPostponed,
    decimal OpenAmount, decimal WriteOff, decimal Bill, string? WorkPackage, bool IsNotDueYet, string? ExpenseType);

public sealed record WorkPackagePlan(string? WorkPackage, decimal Hours);

public sealed record PendingFacts(string ItemId, string Text, decimal Amount);

/// <summary>Everything the checks may look at. Limits come with the facts, so Finance can change them without a release.</summary>
public sealed record BillFacts(
    string ProjectId, string? PurchaseOrder, string? BillingEmail, string Currency, string? BillingCurrency, bool IsMemberFirm, string? EndClient, string? ReceivingCode, IReadOnlyList<string> SapBlocks,
    string? TaxCode, string? TaxDescription, bool TaxNeedsConfirmation, decimal? ExchangeRate, DateTime? ExchangeDate, string? ExchangeSource, bool IsFixedPrice, decimal? ContractValue, decimal? BilledToDate, string? Text,
    IReadOnlyList<PendingFacts> Pending, decimal PendingLimit, IReadOnlyList<WorkPackagePlan> Plan, IReadOnlyList<string> PlannedExpenses, decimal WriteOffLimit, decimal ApprovalPercent, int OldEntryDays, int OftenPostponed, IReadOnlyList<LineFacts> Lines);

/// <summary>Block stops the bill. Confirm needs a person to agree. Advice is information only.</summary>
public enum Severity
{
    Block,
    Confirm,
    Advice,
}

/// <param name="Rule">The number of the rule, as in docs/billing-rules.md.</param>
/// <param name="Key">Holds the facts behind the finding. When a fact changes, the key changes and an old confirmation no longer counts.</param>
public sealed record Finding(string Rule, string Key, Severity Severity, string Message, string? EntryId = null);

public sealed record CheckResult(string ProjectId, string RulesVersion, IReadOnlyList<Finding> Findings);
