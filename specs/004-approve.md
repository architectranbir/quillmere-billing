# 004 Approve

**Status:** approved by the owner for this reference repository. The open questions need an answer before a real project

**Goal:** The right person approves one exact version of a bill.

## Rules

- Finance approves only when a bill crosses a limit, see [010](010-approval-by-limit.md).
- The screen offers approve and reject. Reject sends the bill back to the manager to change it, and needs a reason of at least 10 characters. In the interface between the services this is `Return`. Closing a bill for good (`Reject` there) has no button.
- The person who prepared the bill cannot approve it.
- Approval is tied to the version and to a fingerprint of its content. Any change needs a new approval.
- Approval and the posting instruction are saved together, or not at all.
- The approver sees the amount, the limit, the share written off, the reason for each line, who did what and when, and the time of the data.

## Acceptance

1. The preparer tries to approve and is refused.
2. The bill changes while the approver has it open. Approving is refused and the new version is shown.
3. The approver clicks twice. One approval and one posting instruction exist.
4. The approver returns the bill with a comment. The preparer sees it and nothing is posted.

## Open questions

- Limits and approvers per amount, to be confirmed by Finance.
- Whether the final approval is held here or in SAP.
