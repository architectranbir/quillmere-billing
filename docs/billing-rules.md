# Billing rules

The rules are code in `src/RulesService/BillRules.cs`. The limits are rows in the database that Finance owns, each with a start date. A change of a limit needs no release.

- **Block:** stops the bill. The only way on is to fix the data in SAP.
- **Confirm:** a person has to agree. The name, the time and the version are kept. When the fact behind it changes, the confirmation no longer counts.
- **Advice:** good to know. Never stops anything.

| Rule | Finds | Result | Limit |
|---|---|---|---|
| B01 | Purchase order number is missing | Block | |
| B02 | Email address for the bill is missing | Block | |
| B03 | Billing is blocked in SAP | Block | |
| B04 | Customer is billed in another currency than the project | Confirm | |
| B05 | Bill to a member firm without the end client | Block | |
| B06 | Bill to a member firm without the receiving project code | Block | |
| B07 | Tax code is missing or unknown | Block | `ref.TaxCode` |
| B08 | No tax is added, for example reverse charge | Confirm | `ref.TaxCode` |
| F01 | Milestone is billed before it is due | Block | |
| F02 | Fixed price: more billed than the contract is worth | Block | |
| A01 | Costs that SAP has not booked yet | Confirm | `PendingItemLimit` |
| N01 | The text for the customer names another amount than the bill | Block | |
| N02 | The bill has no text for the customer | Advice | |
| L01 | Rate above the highest allowed rate of the grade | Block | `ref.RateCap` |
| L02 | Rate differs from the agreed rate | Confirm | |
| L03 | Person is not planned on the project | Confirm | |
| L04 | Person is planned as not chargeable | Confirm | |
| L05 | Entry is old | Advice | `OldEntryDays` |
| L06 | Entry was postponed several times | Advice | `OftenPostponed` |
| L07 | Kind of expense is not in the plan | Advice | |
| T01 | Write-offs above the limit of the business unit | Finance has to approve | `ref.WriteOffLimit` |
| T03 | Write-offs above a share of the open amount. Off, because the business has not asked for it | Finance has to approve | `WriteOffApprovalPercent` |
| T02 | More hours than planned in a work package | Advice | |

An amount equal to a limit is inside it.

**Enforced by the database itself:** the three amounts of an entry add up to the open amount, a write-off has a reason, a saved version never changes, the preparer cannot approve, an approval belongs to one version, and a version is posted once.

## Who has to approve

The manager prepares the bill and submits it. Inside the limits it goes to SAP at once. Above a limit, Finance has to approve first, and never the person who prepared the bill. The database decides this, not the screen.

`ApproveEveryBill` = 1 asks for an approval of every bill. **This flow and all limits are assumptions until the business has confirmed them.**

## Amounts on the screen

- **Tax** and **other currencies** are estimates from the tax code and the last exchange rate in SAP. Rate, source and date are shown. SAP calculates the final amounts.
- **Margin** compares what will be billed now or later with the cost of the open work. SAP gives one cost for each project. We never read the cost of a person. When the cost is missing, the screen says so and never shows zero.
- An **accrual** books a cost that is known but not booked yet. A person asks for it, `sap-gateway-worker` posts it once, and its entry then appears on the bill.

## Decisions the business still has to make

- When a bill needs an approval, by whom, and whether that happens here, in SAP or in a workflow tool
- Whether a percentage of the open amount should count too. It is off
- Which change after approval is small enough to need no new approval. Today every change needs one
- Whether somebody has to approve an accrual. Today the manager of the project may ask for it alone
- Every limit and tax code. The values here are examples
