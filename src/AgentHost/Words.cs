using System.Text.RegularExpressions;

namespace Quillmere.AgentHost;

/// <summary>Splits text into search words. The same way for documents and questions, or they would not meet.</summary>
public static partial class Words
{
    private static readonly HashSet<string> Skip = new(
        "a an and are as at be before but by can do does did for from has have how i if in into is it its me my not of on or our should so than that the their then there these this to was we what when where which who why will with you your".Split(' '),
        StringComparer.Ordinal);

    public static IReadOnlyList<string> Of(string text) =>
        [.. Word().Matches(text ?? string.Empty).Select(m => Stem(m.Value.ToLowerInvariant())).Where(w => w.Length is > 1 and <= 60 && !Skip.Contains(w))];

    // Light on purpose: enough to match "bills" with "bill" and "postponed" with "postpone".
    private static string Stem(string word) => word switch
    {
        { Length: > 4 } when word.EndsWith("ies", StringComparison.Ordinal) => word[..^3] + "y",
        { Length: > 5 } when word.EndsWith("ing", StringComparison.Ordinal) => Silent(word[..^3]),
        { Length: > 4 } when word.EndsWith("ed", StringComparison.Ordinal) => Silent(word[..^2]),
        { Length: > 3 } when word.EndsWith('s') && !word.EndsWith("ss", StringComparison.Ordinal) => Silent(word[..^1]),
        _ => Silent(word),
    };

    private static string Silent(string word) => word.Length > 4 && word.EndsWith('e') ? word[..^1] : word;

    [GeneratedRegex(@"[\p{L}\p{N}]+")]
    private static partial Regex Word();
}
