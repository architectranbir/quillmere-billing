# Operations

## Look first

| Question | Where |
|---|---|
| Does everything run? | `docker compose ps`. Every service shows *healthy* |
| What does a service say? | `docker compose logs billing-app` |
| What waits for approval? | http://localhost:8082, the workflow dashboard |
| Is something stuck? | Sign in as support (**Rohit**), or table `ops.Alert`, rows without `ClosedAt` |
| Who did what on a bill? | *Audit log* on the bill, or `ops.AuditLog` |
| Was the audit log changed? | `EXEC sys.sp_verify_database_ledger` with a saved digest. Make one with `EXEC sys.sp_generate_database_ledger_digest` |

## When something is wrong

**`SyncIsLate`: no good read from SAP for a while.** Look at `ops.SyncState.LastError`. People can still look at bills. Submitting and approving wait until SAP is back. Nothing to repair afterwards.

**`PostingIsLate`: a bill was tried six times.** The service goes on by itself. Check whether SAP is available. Do not post the bill by hand, or it may exist twice.

**`PostingNeedsPerson`: ten tries without a clear answer.** Look in SAP for our reference, for example `QB-1000-2`. Then press *Try again* on the support screen. The service looks for the reference first. When the bill is there, it only takes over the number. When it is not, it sends the bill. **`AccrualNeedsPerson`** is the same for an accrual, with a reference like `QA-7`.

**`ProjectLoadIsLate`: somebody waits for a project.** Usually the project does not exist in SAP or SAP is slow. Look at the log of `sap-gateway-worker`.

**The assistant gives bad answers.** Switch it off first, then look for the cause:

    INSERT ref.Setting (Code, ValidFrom, Value, Owner) VALUES (N'AssistantEnabled', SYSUTCDATETIME(), 0, N'<your name>');

**Somebody sees a project that is not theirs.** This is a security incident. Tell the security contact at once. Keep the logs.

## Change a limit

Add a row with a start date. Never change an old row, or nobody can explain old bills.

    INSERT ref.WriteOffLimit (BusinessUnit, ValidFrom, Amount) VALUES (N'Advisory', '2027-01-01', 25000);

## Update

New tables come only from new files in `db/migrations`. `./dev.sh up` applies them in order, each in one transaction. A file that was already applied and then changed stops the start.
