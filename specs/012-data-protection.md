# 012 Row filter, unchangeable log and old detail

**Status:** approved by the owner for this reference repository. The times are examples

## Rules

- The database shows `billing-app` only the projects of the person who asks. Without a person it shows none. An approver may need any project.
- This is a second check. The access check in the application stays.
- The audit log and the decisions are append-only. No one can change or delete a row.
- Some time after SAP no longer has an entry, our copy loses the person, the grade and the text. Hours, amounts and totals stay. An entry on a bill that is not finished keeps everything.

## Acceptance

1. A query without any filter returns only the projects of the person.
2. Changing the audit log or a decision fails, also for an administrator.
3. Old detail is removed once a day, open entries keep theirs.

## Open questions

- How long is the detail needed after the invoice? Today 90 days.
- Where are the proofs of the ledger stored, and who checks them?
