using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Quillmere.AgentHost;

/// <summary>Answers questions about status and amounts straight from the data. Faster than a model, and never wrong about a number.</summary>
public static partial class Quick
{
    /// <summary>Returns null when the question needs the model.</summary>
    public static string? Answer(JsonElement data, string question)
    {
        // Only short questions of a known shape. "How do I fix the block" is one for the policies.
        if (data.TryGetProperty("projects", out var list))
        {
            var projects = list.EnumerateArray().ToList();
            if (projects.Count == 0)
            {
                return "You have no projects with data at the moment.";
            }

            if (First().IsMatch(question))
            {
                return WhichFirst(projects);
            }

            if (HowMuch().IsMatch(question))
            {
                var totals = projects.GroupBy(p => Text(p, "currency")).Select(g => Money(g.Sum(p => p.GetProperty("openAmount").GetDecimal()), g.Key));
                return $"{string.Join(" and ", totals)} is open on {projects.Count} {(projects.Count == 1 ? "project" : "projects")}.";
            }

            if (Blocking().IsMatch(question))
            {
                var named = projects.Where(p => question.Contains(Text(p, "projectId"), StringComparison.OrdinalIgnoreCase) || question.Contains(Text(p, "projectName").Split(' ')[0], StringComparison.OrdinalIgnoreCase)).ToList();
                var blocked = (named.Count > 0 ? named : projects).Select(p => (Name: Text(p, "projectName"), Blocks: Messages(p, "Block"))).Where(p => p.Blocks.Count > 0).ToList();
                return blocked.Count == 0 ? (named.Count > 0 ? $"Nothing blocks {Text(named[0], "projectName")}." : "None of your projects is blocked.")
                    : string.Join(" ", blocked.Select(b => $"{b.Name}: {string.Join(" ", b.Blocks)}"));
            }

            return null;
        }

        if (Blocking().IsMatch(question))
        {
            var blocks = Messages(data, "Block");
            var open = Messages(data, "Confirm");
            return blocks.Count > 0 ? string.Join(" ", blocks) : open.Count > 0 ? $"Nothing blocks this bill, but it needs your confirmation: {string.Join(" ", open)}" : "Nothing blocks this bill.";
        }

        if (HowMuch().IsMatch(question) && data.TryGetProperty("totalOpen", out var total))
        {
            var c = Text(data, "currency");
            return $"{Money(total.GetDecimal(), c)} is open. The bill has {Money(data.GetProperty("totalToBill").GetDecimal(), c)} to bill, {Money(data.GetProperty("totalPostponed").GetDecimal(), c)} postponed and {Money(data.GetProperty("totalWrittenOff").GetDecimal(), c)} written off.";
        }

        return null;
    }

    /// <summary>The open points a note may explain. What blocks the bill and who approves it is already on the screen, written by code.</summary>
    public static IReadOnlyList<string> Points(JsonElement bill) =>
        [.. bill.GetProperty("findings").EnumerateArray().Where(f => Text(f, "severity") != "Block" && Text(f, "rule") is not ("T01" or "T03")).Select(f => Text(f, "message")).Distinct().Take(6)];

    /// <summary>The work that is written off, with the reason. Without amounts.</summary>
    public static IReadOnlyList<string> Reasons(JsonElement bill) =>
        [.. bill.GetProperty("lines").EnumerateArray().Where(l => l.GetProperty("writeOff").GetDecimal() > 0).Select(l => $"{Text(l, "text")}: {Text(l, "reason")}").Distinct().Take(8)];

    public static string Total(JsonElement bill) => Money(bill.GetProperty("totalToBill").GetDecimal(), Text(bill, "currency"));

    /// <summary>The project and the kinds of work that are billed now. Postponed and written-off work is left out.</summary>
    public static string BilledWork(JsonElement bill) => JsonSerializer.Serialize(new { project = Text(bill, "projectName"), work = Billed(bill) });

    /// <summary>A correct text for the customer without a model.</summary>
    public static string BillText(JsonElement bill) => $"Our work on {Text(bill, "projectName")}: {string.Join(", ", Billed(bill).Select(t => t.ToLowerInvariant()))}. Total {Total(bill)}.";

    private static string[] Billed(JsonElement bill) =>
        [.. bill.GetProperty("lines").EnumerateArray().Where(l => l.GetProperty("bill").GetDecimal() > 0).Select(l => Text(l, "text")).Where(t => t.Length > 0).Distinct().Take(8)];

    private static string WhichFirst(List<JsonElement> projects)
    {
        var ready = projects.Where(p => p.GetProperty("openAmount").GetDecimal() > 0 && Messages(p, "Block").Count == 0 && Text(p, "billStatus") is not ("Submitted" or "Approved"))
            .OrderBy(p => Text(p, "billingDue") is { Length: > 0 } d ? d : "9999").ThenByDescending(p => p.GetProperty("openAmount").GetDecimal()).ToList();
        if (ready.Count == 0)
        {
            return "No project is ready to bill. Each one is blocked, already submitted or has nothing open.";
        }

        var first = ready[0];
        var questions = Messages(first, "Confirm").Count;
        return $"Start with {Text(first, "projectName")}. It has {Money(first.GetProperty("openAmount").GetDecimal(), Text(first, "currency"))} open and nothing blocks it."
            + (questions > 0 ? $" You need to confirm {questions} {(questions == 1 ? "point" : "points")}." : string.Empty);
    }

    private static List<string> Messages(JsonElement item, string severity) =>
        [.. item.GetProperty("findings").EnumerateArray().Where(f => Text(f, "severity") == severity).Select(f => Text(f, "message"))];

    private static string Text(JsonElement item, string name) => item.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString()! : string.Empty;

    private static string Money(decimal amount, string currency) =>
        (currency switch { "GBP" => "£", "EUR" => "€", "USD" => "$", _ => currency + " " }) + amount.ToString("#,0.00", CultureInfo.InvariantCulture);

    [GeneratedRegex(@"\b(which|what)\b.*\bfirst\b", RegexOptions.IgnoreCase)]
    private static partial Regex First();

    [GeneratedRegex(@"^\s*how much\b.*\b(open|bill|billed)\b", RegexOptions.IgnoreCase)]
    private static partial Regex HowMuch();

    [GeneratedRegex(@"^\s*(what|why|which|is)\b.*\b(block|blocks|blocked|blocking)\b", RegexOptions.IgnoreCase)]
    private static partial Regex Blocking();
}
