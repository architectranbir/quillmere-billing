using System.Globalization;

namespace Quillmere.Rules;

public sealed record SummaryFacts(string Currency, string Status, decimal Open, decimal Bill, decimal Postpone, decimal WriteOff, string? FinanceReason, IReadOnlyList<Finding> Findings);

/// <summary>The amounts and the state of a bill in plain words. Written by code and never by a model, because people decide on it.</summary>
public static class Summary
{
    private const int Shown = 2;

    public static string Of(SummaryFacts b)
    {
        ArgumentNullException.ThrowIfNull(b);
        var verb = b.Status == "Posted" ? "was" : "is";
        List<string> text = [$"{Money(b.Open, b.Currency)} {verb} open.", $"{(b.Bill == 0 ? "N" + Part(0, "on this bill")[1..] : Part(b.Bill, "on this bill"))}, {Part(b.WriteOff, "written off")} and {Part(b.Postpone, "postponed")}."];

        // After the request these points are settled, so they would only confuse.
        if (b.Status is "Draft" or "Returned" or "Refused")
        {
            var blocks = Messages(Severity.Block);
            if (blocks.Count > 0)
            {
                text.Add($"Blocked: {string.Join(" ", blocks.Take(Shown))}");
                if (blocks.Count > Shown)
                {
                    text.Add($"{Count(blocks.Count - Shown, "more point blocks", "more points block")} the bill.");
                }
            }

            var open = Messages(Severity.Confirm).Count;
            if (open > 0)
            {
                text.Add($"{Count(open, "point needs", "points need")} a confirmation.");
            }

            if (b.FinanceReason is { Length: > 0 } why)
            {
                text.Add($"Finance has to approve: {char.ToLowerInvariant(why[0])}{why[1..].TrimEnd('.')}.");
            }
        }

        return string.Join(" ", text);

        string Part(decimal amount, string where) => amount == 0 ? $"nothing {verb} {where}" : $"{Money(amount, b.Currency)} {verb} {where}";
        List<string> Messages(Severity severity) => [.. b.Findings.Where(f => f.Severity == severity).Select(f => f.Message).Distinct()];
    }

    private static string Count(int n, string one, string many) => $"{n} {(n == 1 ? one : many)}";

    private static string Money(decimal amount, string currency) =>
        (currency switch { "GBP" => "£", "EUR" => "€", "USD" => "$", _ => currency + " " }) + amount.ToString("#,0.00", CultureInfo.InvariantCulture);
}
