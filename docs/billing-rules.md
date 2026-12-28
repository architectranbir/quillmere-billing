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
| L01 | Rate above the highest allowed rate of the grade | Block | `ref.RateCap` |
| L02 | Rate differs from the agreed rate | Confirm | |
| L03 | Person is not planned on the project | Confirm | |
| L04 | Person is planned as not chargeable | Confirm | |
| L05 | Entry is old | Advice | `OldEntryDays` |
| L06 | Entry was postponed several times | Advice | `OftenPostponed` |
| T01 | Write-offs above the limit of the business unit | Advice, shown to the approver | `ref.WriteOffLimit` |
| T02 | More hours than planned | Advice | |

An amount equal to a limit is inside it.

**Enforced by the database itself:** the three amounts of an entry add up to the open amount, a write-off has a reason, a saved version never changes, the preparer cannot approve, an approval belongs to one version, and a version is posted once.

## Not covered yet

Each needs data or a decision from the business first:

- Fixed-price projects: check against the billing schedule, milestones and contract value
- Accruals before billing
- Tax treatment, and the exchange rate shown before posting
- Planned hours for each work package, and planned expenses
- Revenue and margin effect of a write-off
- Text of the bill for the customer
- Which change after approval is small enough to need no new approval. Today every change needs one
