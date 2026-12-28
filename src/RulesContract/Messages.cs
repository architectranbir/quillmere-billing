namespace Quillmere.RulesContract;

public sealed record LineFacts(string EntryId, string Type, string? Grade, decimal Quantity, decimal? AppliedRate, decimal? AgreedRate, bool PersonIsPlanned, decimal OpenAmount, decimal WriteOff);

public sealed record BillFacts(string? PurchaseOrder, IReadOnlyList<string> SapBlocks, decimal PlannedHours, decimal WriteOffLimit, IReadOnlyList<LineFacts> Lines);

/// <summary>Block stops the bill. Confirm needs a person to agree. Advice is information only.</summary>
public enum Severity
{
    Block,
    Confirm,
    Advice,
}

/// <param name="Key">Holds the facts behind the finding. When a fact changes, the key changes and an old confirmation no longer counts.</param>
public sealed record Finding(string Key, Severity Severity, string Message, string? EntryId = null);

public sealed record CheckResult(string RulesVersion, IReadOnlyList<Finding> Findings);
