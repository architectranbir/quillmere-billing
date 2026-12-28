using Quillmere.RulesContract;
using Quillmere.RulesService;
using Xunit;

namespace Quillmere.UnitTests;

public sealed class BillRulesTests
{
    private static LineFacts Line(decimal? applied = 230, decimal? agreed = 230, bool planned = true, decimal writeOff = 0, decimal hours = 8) =>
        new("E-1", "Time", "Manager", hours, applied, agreed, planned, 1840, writeOff);

    private static BillFacts Bill(LineFacts line, string? order = "PO-1", string[]? blocks = null) => new(order, blocks ?? [], 40, 10000, [line]);

    [Fact]
    public void A_clean_bill_has_no_findings() => Assert.Empty(BillRules.Check(Bill(Line())).Findings);

    [Theory]
    [InlineData(null)]
    [InlineData(" ")]
    public void A_missing_purchase_order_blocks(string? order)
    {
        var finding = Assert.Single(BillRules.Check(Bill(Line(), order)).Findings);
        Assert.Equal(Severity.Block, finding.Severity);
        Assert.Contains("Add it in SAP", finding.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void A_block_in_SAP_blocks() =>
        Assert.Equal(Severity.Block, Assert.Single(BillRules.Check(Bill(Line(), blocks: ["Risk review is open"])).Findings).Severity);

    [Fact]
    public void A_person_who_is_not_planned_needs_a_confirmation() =>
        Assert.Equal(Severity.Confirm, Assert.Single(BillRules.Check(Bill(Line(planned: false))).Findings).Severity);

    [Fact]
    public void A_confirmation_no_longer_counts_when_the_rate_changes()
    {
        var before = Assert.Single(BillRules.Check(Bill(Line(applied: 240))).Findings);
        var after = Assert.Single(BillRules.Check(Bill(Line(applied: 250))).Findings);
        Assert.Equal(Severity.Confirm, before.Severity);
        Assert.NotEqual(before.Key, after.Key);
    }

    [Fact]
    public void Hours_above_plan_and_a_large_write_off_are_advice()
    {
        var findings = BillRules.Check(Bill(Line(hours: 41, writeOff: 10001))).Findings;
        Assert.Equal(2, findings.Count);
        Assert.All(findings, f => Assert.Equal(Severity.Advice, f.Severity));
    }
}
