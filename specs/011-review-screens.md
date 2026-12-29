# 011 Screens for review, checks and write-off approval

**Status:** follows the screens the business has agreed. A person has to review it. The open questions need an answer before a real project

**Goal:** The manager and Finance work in the screens they agreed to, on the same rules and the same data as before.

## Rules

- The manager goes from the billing queue to the WIP review, the bill context validation and SAP.
- The WIP review has a summary with decisions and a table with all bookings. A decision is billed, written off or postponed, for one booking, a part of it or several.
- Each decision is saved at once as a new version, so the rules look at it again. A postponed booking keeps its reason too.
- The rules service decides what blocks and what needs a confirmation. The screens only sort its findings.
- Above the limit the manager requests an approval, with an optional note for Finance. One note belongs to one version and cannot be changed.
- While Finance has the request, the bookings are locked. The manager can withdraw it.
- Finance sees what waits, how long, what was decided and which write-offs needed no approval.
- The amounts in a summary come from the rules, never from the assistant.
- A text from the assistant is asked for each time, marked, and never stored. It changes nothing.

## Acceptance

1. A write-off without a reason, or of more hours than booked, is not saved.
2. A request with an open check leads to that check first.
3. A rejection needs 10 characters. The manager sees who rejected it and why, on the bill and in the notifications.
4. A note is shown to Finance and cannot be changed later.
5. Every screen works at a width of 390 pixels and meets WCAG 2.2 AA.

## Open questions

- Is a bill made for a project, or for each billing element?
- Does an approved write-off go to SAP at once, or back to the manager first?
- Can a decision be undone? Today it cannot, because it is part of the audit log and posting starts at once.
- Should the server also refuse a postponed booking without a reason and a short rejection? Today only the screens do.
