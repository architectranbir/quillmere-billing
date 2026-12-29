# Start a real project from this repository

## Before you copy

- [ ] The company and the client agree where the code lives. Use their approved Git platform, not a personal account.
- [ ] Someone has checked who owns the code and that the licences of all packages are allowed.
- [ ] The specs are reviewed again. Their open questions are answered by the business, not by us.

## Copy

1. Copy the files into the new repository without the history: `git archive main | tar -x -C <new folder>`.
2. Replace the name Quillmere in code, database users, `compose.yaml` and the screens.
3. Leave out the owner exception in `docs/how-we-work.md`. Switch on the branch rules for `main`.
4. Run `./dev.sh up`, `test` and `e2e`. Everything must pass before the first change.

## Keep as it is

- The four applications, the two jobs and their database rights
- Approval and posting: version, fingerprint, one posting for each version, lookup before repeat
- The access check, and that every answer goes through it
- The tests

## Change

| What | Where | Why |
|---|---|---|
| SAP addresses and field names | `src/Sap`, and `sap.ApplyProject` if the data differs | The ones here are our own |
| Which SAP roles give access | `src/Sap/ProjectSync.cs`, `dev/sap-stub` and `specs/001` | Assumed: Manager only |
| Sign-in | The settings `Auth__*` | Entra ID is built. The two app registrations are described in [`infra/README.md`](../infra/README.md) |
| Rules and limits | `src/Rules`, `ref.Setting`, `ref.RateCap`, `ref.WriteOffLimit` | Values here are examples. See the end of `docs/billing-rules.md` |
| Policies | `knowledge` | Ours are invented. Use the approved ones of the client |
| Texts and look | `web/src`, colours at the top of `style.css` | Client design |
| AI model | Settings `Ai__*` | Address and model come from configuration. In Azure it signs in with its managed identity |

## Still missing for production

- The first real run in Azure. Sign-in is tested against a stand-in, Terraform is only checked. The database with managed identity, the shared cookie keys, telemetry and the AI model with managed identity were never run
- The name of the person in SAP. See [decision 7](decisions/0007-identity-to-sap.md)
- Storing the proofs of the ledger outside the database
- Pipelines that release to each environment with an approval
- Reminders as messages. Today they are only saved. It needs the mail or chat service of the client
- Load test, penetration test, and restore test
- An evaluation with real questions and the real model, agreed with the business
- The decisions listed at the end of `docs/billing-rules.md`
