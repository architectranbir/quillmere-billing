using Quillmere.Rules;
using Xunit;

namespace Quillmere.UnitTests;

public sealed class SummaryTests
{
    private static readonly SummaryFacts Bill = new("GBP", "Draft", 46000, 23000, 0, 23000, "The write-off is above the limit of 20,000",
        [new("B01", "B01", Severity.Block, "The purchase order number is missing."), new("T02", "T02", Severity.Advice, "Delivery has 200 hours. The plan has 60.")]);

    private static readonly string[] Points = ["One.", "One.", "Two.", "Three.", "Four."];

    [Fact]
    public void The_summary_says_what_is_open_what_blocks_and_who_approves() =>
        Assert.Equal(
            "£46,000.00 is open. £23,000.00 is on this bill, £23,000.00 is written off and nothing is postponed. Blocked: The purchase order number is missing. Finance has to approve: the write-off is above the limit of 20,000.",
            Summary.Of(Bill));

    [Fact]
    public void After_the_request_only_the_amounts_are_left() =>
        Assert.Equal("£46,000.00 was open. £23,000.00 was on this bill, £23,000.00 was written off and nothing was postponed.", Summary.Of(Bill with { Status = "Posted" }));

    [Fact]
    public void The_same_point_on_many_bookings_is_said_once_and_a_long_list_is_counted()
    {
        Finding[] many = [.. Points.Select((m, i) => new Finding("B", $"{i}", Severity.Block, m)), new("L03", "L03", Severity.Confirm, "Not planned.")];
        Assert.Equal(
            "€5.00 is open. Nothing is on this bill, nothing is written off and €5.00 is postponed. Blocked: One. Two. 2 more points block the bill. 1 point needs a confirmation.",
            Summary.Of(new("EUR", "Returned", 5, 0, 5, 0, null, many)));
    }
}
