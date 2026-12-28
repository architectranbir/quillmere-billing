# 007 Accruals and fixed price

**Status:** approved by the owner for this reference repository. The open questions need an answer before a real project

**Goal:** A bill holds all costs that belong on it, and never more than the contract allows.

## Rules

- Costs that SAP knows but has not booked are shown. Above a limit the manager adds them or confirms the bill without them.
- An accrual follows the same path as a bill: one service posts it, with our reference, once.
- A milestone is billed only when it is due. A fixed price is never billed above the contract.

## Acceptance

1. Two clicks on *Add accrual* make one accrual in SAP, and its entry appears on the bill.
2. What the manager typed before the accrual is still there afterwards.
3. A milestone that is not due blocks the bill until it is postponed.

## Open questions

- Does somebody have to approve an accrual?
