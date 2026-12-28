using System.Globalization;
using Quillmere.RulesContract;

namespace Quillmere.RulesService;

/// <summary>The billing checks. Only facts in, only findings out, so every rule is easy to test.</summary>
public static class BillRules
{
    /// <summary>Raise this with every change to a rule.</summary>
    public const string Version = "2";

    public static CheckResult Check(BillFacts bill)
    {
        ArgumentNullException.ThrowIfNull(bill);
        return new(bill.ProjectId, Version, [.. Bill(bill), .. bill.Lines.SelectMany(l => Line(l, bill)), .. Totals(bill)]);
    }

    private static IEnumerable<Finding> Bill(BillFacts b)
    {
        if (Empty(b.PurchaseOrder))
        {
            yield return new("B01", "B01", Severity.Block, "The purchase order number is missing. Add it in SAP, then check again.");
        }

        if (Empty(b.BillingEmail))
        {
            yield return new("B02", "B02", Severity.Block, "The email address for the bill is missing. Add it in SAP, then check again.");
        }

        foreach (var block in b.SapBlocks)
        {
            yield return new("B03", $"B03:{block}", Severity.Block, $"SAP has blocked billing: {block}. Ask the billing team to remove the block.");
        }

        if (!Empty(b.BillingCurrency) && b.BillingCurrency != b.Currency)
        {
            yield return new("B04", $"B04:{b.Currency}:{b.BillingCurrency}", Severity.Confirm, $"The project is in {b.Currency}, but the customer is billed in {b.BillingCurrency}. SAP converts the amount. Confirm the currency.");
        }

        if (b.IsMemberFirm && Empty(b.EndClient))
        {
            yield return new("B05", "B05", Severity.Block, "This bill goes to a member firm. The name of the end client is missing in SAP.");
        }

        if (b.IsMemberFirm && Empty(b.ReceivingCode))
        {
            yield return new("B06", "B06", Severity.Block, "This bill goes to a member firm. The receiving project code is missing in SAP.");
        }
    }

    private static IEnumerable<Finding> Line(LineFacts l, BillFacts b)
    {
        if (l is { AppliedRate: { } above, RateCap: { } cap } && above > cap)
        {
            yield return new("L01", $"L01:{l.EntryId}:{Number(above)}:{Number(cap)}", Severity.Block, $"The rate is {Number(above)}, above the highest allowed rate of {Number(cap)}. Correct it in SAP.", l.EntryId);
        }

        if (l is { AppliedRate: { } applied, AgreedRate: { } agreed } && applied != agreed)
        {
            yield return new("L02", $"L02:{l.EntryId}:{Number(applied)}:{Number(agreed)}", Severity.Confirm, $"The rate is {Number(applied)}, but the agreed rate is {Number(agreed)}.", l.EntryId);
        }

        if (l.Type == "Time" && !l.PersonIsPlanned)
        {
            yield return new("L03", $"L03:{l.EntryId}", Severity.Confirm, "This person is not planned on the project. Confirm that the time belongs here.", l.EntryId);
        }

        if (l.Type == "Time" && l.PersonIsPlanned && !l.PersonIsChargeable)
        {
            yield return new("L04", $"L04:{l.EntryId}", Severity.Confirm, "This person is planned as not chargeable. Confirm that the time is billed.", l.EntryId);
        }

        if (l.AgeInDays > b.OldEntryDays)
        {
            yield return new("L05", $"L05:{l.EntryId}", Severity.Advice, $"This entry is older than {b.OldEntryDays} days.", l.EntryId);
        }

        if (l.TimesPostponed >= b.OftenPostponed)
        {
            yield return new("L06", $"L06:{l.EntryId}:{l.TimesPostponed}", Severity.Advice, $"This entry was already postponed {l.TimesPostponed} times.", l.EntryId);
        }
    }

    private static IEnumerable<Finding> Totals(BillFacts b)
    {
        // Only above the limit. An amount equal to the limit is fine.
        var writeOff = b.Lines.Sum(l => l.WriteOff);
        if (writeOff > b.WriteOffLimit)
        {
            yield return new("T01", $"T01:{Number(writeOff)}", Severity.Advice, $"The write-off is {Number(writeOff)}, above the limit of {Number(b.WriteOffLimit)}. The approver will see this.");
        }

        var hours = b.Lines.Where(l => l.Type == "Time").Sum(l => l.Quantity);
        if (hours > b.PlannedHours)
        {
            yield return new("T02", $"T02:{Number(hours)}", Severity.Advice, $"The bill has {Number(hours)} hours. The plan has {Number(b.PlannedHours)}.");
        }
    }

    private static bool Empty(string? text) => string.IsNullOrWhiteSpace(text);

    private static string Number(decimal value) => value.ToString("#,0.##", CultureInfo.InvariantCulture);
}
