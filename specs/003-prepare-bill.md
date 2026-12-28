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

## First checks

| Check | Result |
|---|---|
| Purchase order missing | Block |
| Billing block in SAP | Block |
| Person not assigned to the project | Confirm |
| Rate differs from the agreed rate | Confirm |
| Hours above plan | Advice |

## Acceptance

1. Lowering £46,000 to £10,000 without choosing postpone or write off cannot be saved.
2. A bill with a missing purchase order cannot be submitted, and the message says what to do.
3. Changing a confirmed line removes the confirmation.
