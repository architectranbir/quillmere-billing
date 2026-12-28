# 003 Prepare and check a bill

**Status:** approved by the owner for this reference repository. The open questions need an answer before a real project

**Goal:** The manager sees every problem before the bill leaves them.

## Rules

- Each open entry is billed, postponed or written off. The three amounts always add up to the open amount.
- "Postpone" and "write off" are separate choices. Lowering an amount asks which one is meant. There is no default.
- A write-off needs a reason.
- Checks either block the bill, ask for a confirmation or give advice.
- A confirmation lapses when the data behind it changes.
- Limits are settings with a start date, owned by Finance.
- Each save makes a new version. Saved versions never change.

## Checks

The list with limits and results is in [Billing rules](../docs/billing-rules.md).

## Acceptance

1. Lowering £46,000 to £10,000 without choosing postpone or write off cannot be saved.
2. A bill with a missing purchase order cannot be submitted, and the message says what to do.
3. Changing a confirmed line removes the confirmation.
4. A rate above the highest allowed rate cannot be confirmed away.
5. A write-off equal to the limit is not above it.
