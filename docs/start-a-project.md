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

- The eight services and their database rights
- Approval and posting: version, fingerprint, one posting for each version, lookup before repeat
- The access check, and that every answer goes through it
- The tests

## Change

| What | Where | Why |
|---|---|---|
| SAP addresses and field names | `src/Sap`, and `sap.ApplyProject` if the data differs | The ones here are our own |
| Which SAP roles give access | `src/SyncWorker` and `specs/001` | Assumed: Manager only |
| Sign-in | `src/Platform/Tokens.cs`, `src/WebBff` | Entra ID instead of test users |
| Rules and limits | `src/RulesService`, `ref.Setting`, `ref.RateCap`, `ref.WriteOffLimit` | Values here are examples. See `docs/billing-rules.md` for what is not covered |
| Policies | `knowledge` | Ours are invented. Use the approved ones of the client |
| Texts and look | `web/src`, colours at the top of `style.css` | Client design |
| AI model | Settings `Ai__*` | Address and model come from configuration. Managed identity needs a small change in `src/AgentHost` |

## Still missing for production

- Entra ID sign-in, managed identities and Key Vault
- Terraform in `infra` applied and tested, a firewall, and pipelines for each environment
- Shared keys for the session cookie, so web-bff can run more than one copy
- Central logs. The services already send OpenTelemetry when `OTEL_EXPORTER_OTLP_ENDPOINT` is set
- Reminders as messages. Today they are only saved
- A screen for alerts and for postings that need a person
- Load test, penetration test, and restore test
- An evaluation with real questions and the real model, agreed with the business
- The rules listed as not covered in `docs/billing-rules.md`
