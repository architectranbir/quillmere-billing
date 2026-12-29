# 005 Post to SAP without duplicates

**Status:** approved by the owner for this reference repository. The open questions need an answer before a real project

**Goal:** An approved bill reaches SAP once, even when an answer is lost.

## Rules

- One service writes to SAP. It takes work from the outbox table.
- Every posting carries our reference. The service looks for it in SAP before posting and after any lost answer.
- Known temporary errors are retried with growing pauses.
- An unknown outcome is never retried blindly. If the lookup cannot settle it, a person decides.
- Before a bill counts as posted, the project is read from SAP again. What is billed is then no longer open, and nobody can start a second bill for it.

## Acceptance

1. SAP saves the bill but the answer is lost. The service finds it and no duplicate is made.
2. SAP is unavailable for a while. The bill is posted once it is back.
3. The service stops halfway. Another copy continues after the lease ends.
4. SAP refuses the bill. The manager sees the reason in plain words.
