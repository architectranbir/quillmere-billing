using System.Globalization;
using System.Text.RegularExpressions;
using Quillmere.RulesContract;

namespace Quillmere.RulesService;

/// <summary>The billing checks. Only facts in, only findings out, so every rule is easy to test.</summary>
public static partial class BillRules
{
    /// <summary>Raise this with every change to a rule.</summary>
    public const string Version = "4";

    public static CheckResult Check(BillFacts bill)
    {
        ArgumentNullException.ThrowIfNull(bill);
        return new(bill.ProjectId, Version, [.. Bill(bill), .. Tax(bill), .. FixedPrice(bill), .. Pending(bill), .. TextOf(bill), .. bill.Lines.SelectMany(l => Line(l, bill)), .. Totals(bill)]);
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
            yield return new("B04", $"B04:{b.Currency}:{b.BillingCurrency}", Severity.Confirm, $"The project is in {b.Currency}, but the customer is billed in {b.BillingCurrency}. {(b.ExchangeRate is { } rate ? $"At {rate.ToString("0.####", CultureInfo.InvariantCulture)} ({b.ExchangeSource}, {b.ExchangeDate:dd.MM.yyyy}) that is about {Number(Math.Round(b.Lines.Sum(l => l.Bill) * rate, 2))} {b.BillingCurrency}. SAP converts with the rate of the day." : "SAP converts the amount.")} Confirm the currency.");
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

    private static IEnumerable<Finding> Tax(BillFacts b)
    {
        if (Empty(b.TaxDescription))
        {
            yield return new("B07", $"B07:{b.TaxCode}", Severity.Block, "The tax code is missing or unknown. Ask the billing team to correct it in SAP.");
        }
        else if (b.TaxNeedsConfirmation)
        {
            yield return new("B08", $"B08:{b.TaxCode}", Severity.Confirm, $"No tax is added: {b.TaxDescription}. Confirm that this is right for this customer.");
        }
    }

    private static IEnumerable<Finding> FixedPrice(BillFacts b)
    {
        var after = (b.BilledToDate ?? 0) + b.Lines.Sum(l => l.Bill);
        if (b is { IsFixedPrice: true, ContractValue: { } contract } && after > contract)
        {
            yield return new("F02", $"F02:{Number(after)}", Severity.Block, $"With this bill, {Number(after)} would be billed. The contract is worth {Number(contract)}.");
        }
    }

    private static IEnumerable<Finding> Pending(BillFacts b)
    {
        var total = b.Pending.Sum(p => p.Amount);
        if (total > b.PendingLimit)
        {
            yield return new("A01", $"A01:{string.Join(',', b.Pending.Select(p => p.ItemId))}:{Number(total)}", Severity.Confirm, $"Costs of {Number(total)} are not booked yet. Add them as an accrual, or confirm that the bill goes out without them.");
        }
    }

    private static IEnumerable<Finding> TextOf(BillFacts b)
    {
        if (Empty(b.Text))
        {
            yield return new("N02", "N02", Severity.Advice, "The bill has no text for the customer.");
            yield break;
        }

        // An amount in the text must be the amount of the bill. Dates and short numbers are not amounts.
        var bill = b.Lines.Sum(l => l.Bill);
        foreach (Match m in Amount().Matches(b.Text!))
        {
            if (decimal.TryParse(m.Groups[1].Value.Replace(",", string.Empty, StringComparison.Ordinal), NumberStyles.Number, CultureInfo.InvariantCulture, out var stated) && stated != bill)
            {
                yield return new("N01", $"N01:{Number(stated)}:{Number(bill)}", Severity.Block, $"The text for the customer says {Number(stated)}, but the bill is {Number(bill)}. Correct the text.");
            }
        }
    }

    [GeneratedRegex(@"(?:[£€$]\s?|\b(?:GBP|EUR|USD)\s)(\d[\d,]*(?:\.\d+)?)")]
    private static partial Regex Amount();

    private static IEnumerable<Finding> Line(LineFacts l, BillFacts b)
    {
        if (l is { Type: "Milestone", IsNotDueYet: true, Bill: > 0 })
        {
            yield return new("F01", $"F01:{l.EntryId}", Severity.Block, "This milestone is not due yet. Postpone it.", l.EntryId);
        }

        if (l is { Type: "Expense", ExpenseType: { Length: > 0 } type } && !b.PlannedExpenses.Contains(type, StringComparer.OrdinalIgnoreCase))
        {
            yield return new("L07", $"L07:{l.EntryId}", Severity.Advice, $"{type} is not in the plan of this project.", l.EntryId);
        }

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
            yield return new("T01", $"T01:{Number(writeOff)}", Severity.Advice, $"The write-off is {Number(writeOff)}, above the limit of {Number(b.WriteOffLimit)}. Finance has to approve this bill.");
        }
        else if (b.ApprovalPercent > 0 && writeOff * 100 > b.ApprovalPercent * b.Lines.Sum(l => l.OpenAmount))
        {
            yield return new("T03", $"T03:{Number(writeOff)}", Severity.Advice, $"The write-off is {Number(writeOff)}, more than {Number(b.ApprovalPercent)}% of the open amount. Finance has to approve this bill.");
        }

        foreach (var group in b.Lines.Where(l => l.Type == "Time").GroupBy(l => l.WorkPackage))
        {
            var hours = group.Sum(l => l.Quantity);
            var planned = b.Plan.Where(p => p.WorkPackage == group.Key).Sum(p => p.Hours);
            if (hours > planned)
            {
                yield return new("T02", $"T02:{group.Key}:{Number(hours)}", Severity.Advice, $"{group.Key ?? "The project"} has {Number(hours)} hours. The plan has {Number(planned)}.");
            }
        }
    }

    private static bool Empty(string? text) => string.IsNullOrWhiteSpace(text);

    private static string Number(decimal value) => value.ToString("#,0.##", CultureInfo.InvariantCulture);
}
