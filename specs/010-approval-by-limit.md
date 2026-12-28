# 010 Approval only above a limit

**Status:** approved by the owner for this reference repository. The business has not confirmed the flow or the limits

**Goal:** A normal bill reaches SAP without waiting. Finance looks at the ones that cost money.

Before, this approval happened by email, and nothing kept the decision.

## Rules

- The manager prepares and submits the bill.
- Finance has to approve when the write-offs are above the limit of the business unit. An amount equal to the limit is inside it. A percentage of the open amount can be switched on, and is off.
- Every other bill goes to SAP when it is submitted. The live check in SAP and all blocking rules still count.
- The person who prepared a bill cannot approve it.
- Before submitting, the manager sees a summary: amounts, tax, lost revenue, margin, text, and whether Finance has to approve.
- Limits are rows with a start date. One setting asks for an approval of every bill.

## Acceptance

1. A write-off equal to a limit needs no approval. One penny more does.
2. A bill inside the limits goes to SAP once, without an approval.
3. A bill above a limit is not posted before Finance approves it.

## Open questions

- Is the person who prepared a bill allowed to send it to SAP alone?
- Are the limits right, and does a percentage count too?
- Do approvals happen here, in SAP or in a workflow tool?
