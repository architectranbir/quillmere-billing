using Quillmere.RulesContract;
using Quillmere.RulesService;
using Xunit;

namespace Quillmere.UnitTests;

public sealed class BillRulesTests
{
    private static readonly LineFacts Line = new("E-1", "Time", "Manager", 8, 230, 230, 350, true, true, 10, 0, 1840, 0);
    private static readonly BillFacts Bill = new("P-1", "PO-1", "accounts@example.test", "GBP", "GBP", false, null, null, [], 40, 10000, 180, 2, [Line]);

    public static TheoryData<string, Severity, BillFacts> OneProblem => new()
    {
        { "B01", Severity.Block, Bill with { PurchaseOrder = " " } },
        { "B02", Severity.Block, Bill with { BillingEmail = null } },
        { "B03", Severity.Block, Bill with { SapBlocks = ["Risk review is open"] } },
        { "B04", Severity.Confirm, Bill with { BillingCurrency = "EUR" } },
        { "B05", Severity.Block, Bill with { IsMemberFirm = true, ReceivingCode = "RC-1" } },
        { "B06", Severity.Block, Bill with { IsMemberFirm = true, EndClient = "End client" } },
        { "L01", Severity.Block, Bill with { Lines = [Line with { AppliedRate = 351, AgreedRate = 351 }] } },
        { "L02", Severity.Confirm, Bill with { Lines = [Line with { AppliedRate = 240 }] } },
        { "L03", Severity.Confirm, Bill with { Lines = [Line with { PersonIsPlanned = false }] } },
        { "L04", Severity.Confirm, Bill with { Lines = [Line with { PersonIsChargeable = false }] } },
        { "L05", Severity.Advice, Bill with { Lines = [Line with { AgeInDays = 181 }] } },
        { "L06", Severity.Advice, Bill with { Lines = [Line with { TimesPostponed = 2 }] } },
        { "T01", Severity.Advice, Bill with { Lines = [Line with { WriteOff = 10000.01m }] } },
        { "T02", Severity.Advice, Bill with { Lines = [Line with { Quantity = 40.5m }] } },
    };

    [Fact]
    public void A_clean_bill_has_no_findings() => Assert.Empty(BillRules.Check(Bill).Findings);

    [Theory]
    [MemberData(nameof(OneProblem))]
    public void Each_rule_finds_its_problem_and_nothing_else(string rule, Severity severity, BillFacts bill)
    {
        var finding = Assert.Single(BillRules.Check(bill).Findings);
        Assert.Equal((rule, severity), (finding.Rule, finding.Severity));
    }

    [Fact]
    public void Amounts_equal_to_a_limit_are_fine() =>
        Assert.Empty(BillRules.Check(Bill with { Lines = [Line with { WriteOff = 10000, AppliedRate = 350, AgreedRate = 350, AgeInDays = 180, Quantity = 40, TimesPostponed = 1 }] }).Findings);

    [Fact]
    public void A_confirmation_no_longer_counts_when_the_rate_changes()
    {
        var before = Assert.Single(BillRules.Check(Bill with { Lines = [Line with { AppliedRate = 240 }] }).Findings);
        var after = Assert.Single(BillRules.Check(Bill with { Lines = [Line with { AppliedRate = 250 }] }).Findings);
        Assert.NotEqual(before.Key, after.Key);
    }
}
