# Instructions for this repository

For people and coding agents. This page stays short. Details are in the files it names.

## Commands

    ./dev.sh up      build and start everything
    ./dev.sh test    database tests
    ./dev.sh e2e       tests through the screens
    ./dev.sh evaluate  after a change of the assistant or a policy

All tests must pass before a merge.

## Before you write code

1. Read the approved spec in `specs`. If it is unclear, ask. Do not guess.
2. Write a short plan in the pull request and wait for a person to agree.
3. Write the acceptance test first and see it fail.

## Rules without exceptions

- Every query for project data goes through the access check: lists, exports and the assistant too.
- Only `sap-gateway-worker` writes to SAP. Everybody else gets `SapReader` at most. Only `src/Sap` knows the shape of its interfaces.
- billing-app opens the database as the person who asks. Never work around the row filter.
- A service gets only the database rights it needs, in a migration, with a test for what it may not do.
- Rules in code calculate amounts. The assistant never sets, changes or approves one.
- Approval and the posting instruction are saved in one database transaction.
- Never retry a posting when the outcome is unknown. Look it up in SAP first.
- Never change a migration that is on `main`. Add a new one.
- No client data, client names, keys or passwords in code, tests, prompts or logs.
- Never change a test to make it pass unless the spec changed.
- A person reviews and merges. An agent never deploys or reads `.env`. The one exception to human review is in `docs/how-we-work.md`.

## More

| Topic | File |
|---|---|
| Steps and gates | `docs/how-we-work.md` |
| Plan | `docs/plan-template.md` |
| Services and rights | `docs/architecture.md` |
| Billing rules | `docs/billing-rules.md` |
| Assistant | `docs/assistant.md` |
| Review | `docs/code-review.md` |
| Threats | `docs/security.md` |

When the same mistake happens twice, add a rule here or, better, a test.
