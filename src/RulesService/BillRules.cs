using System.Globalization;
using Quillmere.RulesContract;

namespace Quillmere.RulesService;

/// <summary>The billing checks. Only facts in, only findings out, so every rule is easy to test.</summary>
public static class BillRules
{
    /// <summary>Change this with every change to a rule. It is stored with the result.</summary>
    public const string Version = "1";

    public static CheckResult Check(BillFacts bill)
    {
        ArgumentNullException.ThrowIfNull(bill);
        return new(Version, [.. PurchaseOrder(bill), .. SapBlocks(bill), .. People(bill), .. Rates(bill), .. WriteOffs(bill), .. Hours(bill)]);
    }

    private static IEnumerable<Finding> PurchaseOrder(BillFacts bill)
    {
        if (string.IsNullOrWhiteSpace(bill.PurchaseOrder))
        {
            yield return new("PO", Severity.Block, "The purchase order number is missing. Add it in SAP, then check again.");
        }
    }

    private static IEnumerable<Finding> SapBlocks(BillFacts bill) =>
        bill.SapBlocks.Select(b => new Finding($"BLOCK:{b}", Severity.Block, $"SAP has blocked billing: {b}. Ask the billing team to remove the block."));

    private static IEnumerable<Finding> People(BillFacts bill) =>
        from l in bill.Lines
        where l.Type == "Time" && !l.PersonIsPlanned
        select new Finding($"PERSON:{l.EntryId}", Severity.Confirm, "This person is not planned on the project. Confirm that the time belongs here.", l.EntryId);

    private static IEnumerable<Finding> Rates(BillFacts bill) =>
        from l in bill.Lines
        where l is { AppliedRate: not null, AgreedRate: not null } && l.AppliedRate != l.AgreedRate
        select new Finding(
            $"RATE:{l.EntryId}:{Number(l.AppliedRate!.Value)}:{Number(l.AgreedRate!.Value)}",
            Severity.Confirm,
            $"The rate is {Number(l.AppliedRate.Value)}, but the agreed rate is {Number(l.AgreedRate.Value)}.",
            l.EntryId);

    private static IEnumerable<Finding> WriteOffs(BillFacts bill)
    {
        var total = bill.Lines.Sum(l => l.WriteOff);
        if (total > bill.WriteOffLimit)
        {
            yield return new($"WRITEOFF:{Number(total)}", Severity.Advice, $"The write-off is {Number(total)}, above the limit of {Number(bill.WriteOffLimit)}. The approver will see this.");
        }
    }

    private static IEnumerable<Finding> Hours(BillFacts bill)
    {
        var hours = bill.Lines.Where(l => l.Type == "Time").Sum(l => l.Quantity);
        if (hours > bill.PlannedHours)
        {
            yield return new($"HOURS:{Number(hours)}", Severity.Advice, $"The bill has {Number(hours)} hours. The plan has {Number(bill.PlannedHours)}.");
        }
    }

    private static string Number(decimal value) => value.ToString("#,0.##", CultureInfo.InvariantCulture);
}
