# 001 Sign in and see my projects

**Status:** approved by the owner for this reference repository. The open questions need an answer before a real project

**Goal:** A manager signs in and sees only the projects assigned to them.

## Rules

- Access comes from project roles in SAP, linked to the user by business partner number.
- An assignment has a start and an end. It is never deleted, so past access can be explained.
- Assignments are refreshed at sign-in and when the last check is older than 5 minutes. The limit is a setting.
- If a refresh fails and the last check is too old, access is refused. The screen says that access could not be confirmed.
- The same check protects lists, details, exports and the assistant.
- Every refusal is written to the audit log.
- The message for "not yours" and "does not exist" is the same.

## Acceptance

1. Vikram sees Alder and Birch, and does not see Cedar.
2. Opening Cedar by its address returns 403 and adds an audit entry.
3. Vikram is removed from Birch in SAP. After the next check, Birch disappears and its address returns 403.
4. The assignment check is 6 minutes old. The next request refreshes it before showing data.

## Open questions

- Which SAP project roles give access to billing?
- May a partner see all projects of their team?
