using Quillmere.RulesContract;
using Quillmere.RulesService;
using Xunit;

namespace Quillmere.UnitTests;

public sealed class BillRulesTests
{
    private static readonly LineFacts Line = new("E-1", "Time", "Manager", 8, 230, 230, 350, true, true, 10, 0, 1840, 0, 1840, "Design", false, null);
    private static readonly BillFacts Bill = new("P-1", "PO-1", "accounts@example.test", "GBP", "GBP", false, null, null, [],
        "S20", "Standard rate", false, null, null, null, false, null, null, "Design work. Total £1,840.00.", [], 1000, [new("Design", 40)], ["Travel"], 10000, 10, 180, 2, [Line]);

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
        { "B07", Severity.Block, Bill with { TaxDescription = null } },
        { "B08", Severity.Confirm, Bill with { TaxNeedsConfirmation = true } },
        { "F01", Severity.Block, Bill with { Lines = [Line with { Type = "Milestone", IsNotDueYet = true }] } },
        { "F02", Severity.Block, Bill with { IsFixedPrice = true, ContractValue = 5000, BilledToDate = 3160.01m } },
        { "A01", Severity.Confirm, Bill with { Pending = [new("P-1", "Invoice", 1000.01m)] } },
        { "N01", Severity.Block, Bill with { Text = "Design work. Total £1,900.00." } },
        { "N02", Severity.Advice, Bill with { Text = null } },
        { "L07", Severity.Advice, Bill with { Lines = [Line with { Type = "Expense", ExpenseType = "Hotel" }] } },
        { "T03", Severity.Advice, Bill with { Lines = [Line with { WriteOff = 184.01m }] } },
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
    public void A_milestone_that_is_postponed_may_wait() =>
        Assert.Empty(BillRules.Check(Bill with { Text = "Design work.", Lines = [Line with { Type = "Milestone", IsNotDueYet = true, Bill = 0 }] }).Findings);

    [Fact]
    public void The_text_may_name_dates_and_must_name_the_right_amount() =>
        Assert.Empty(BillRules.Check(Bill with { Text = "Design work of 12 December 2026 in 3 workshops. Total GBP 1840." }).Findings);

    [Fact]
    public void Amounts_equal_to_a_limit_are_fine() =>
        Assert.Empty(BillRules.Check(Bill with { Lines = [Line with { OpenAmount = 100000, WriteOff = 10000, AppliedRate = 350, AgreedRate = 350, AgeInDays = 180, Quantity = 40, TimesPostponed = 1 }] }).Findings);

    [Fact]
    public void A_confirmation_no_longer_counts_when_the_rate_changes()
    {
        var before = Assert.Single(BillRules.Check(Bill with { Lines = [Line with { AppliedRate = 240 }] }).Findings);
        var after = Assert.Single(BillRules.Check(Bill with { Lines = [Line with { AppliedRate = 250 }] }).Findings);
        Assert.NotEqual(before.Key, after.Key);
    }
}
