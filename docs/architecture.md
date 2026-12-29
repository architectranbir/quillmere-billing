# Architecture

The code and container images are the same on a laptop and in Azure. Only configuration changes.

| Application | Work | Laptop | Azure |
|---|---|---|---|
| billing-app | Screens, sign-in session, API for projects, bills and approvals, and the versioned billing rules | Container | Container Apps, the only one people can reach |
| workflow-worker | Bill lifecycle and waiting for approval | Container | Container Apps |
| agent-host | Assistant and policy search, read only | Container | Container Apps |
| sap-gateway-worker | The only writer to SAP. Also reads one project or the assignments of one person live, when billing-app asks | Container | Container Apps |

| Job | Work | Laptop | Azure |
|---|---|---|---|
| sap-sync | Refreshes our copy of SAP and removes detail that is no longer needed | Container that repeats its work | Container Apps job, started by a schedule |
| monitor | Opens an alert when work is stuck | Container that repeats its work | Container Apps job, started by a schedule |

The reasons are in [decision 6](decisions/0006-four-applications-two-jobs.md).

| Dependency | Laptop | Azure |
|---|---|---|
| Database | Azure SQL Database container | Azure SQL Database |
| Workflow engine | Durable Task Scheduler emulator | Durable Task Scheduler |
| SAP | Stand-in from `dev/sap-stub` | SAP through the integration platform |
| AI model | Granite 4.2 in Ollama | Azure OpenAI |
| Vectors | Qwen3 Embedding in Ollama | Azure OpenAI, text-embedding-3-large |
| Sign-in | Test users, or a stand-in for Entra ID with `./dev.sh entra` | Microsoft Entra ID |
| Secrets | `.env`, ignored by Git | Key Vault and managed identity |

## Rights

| Application or job | Database | Reaches |
|---|---|---|
| billing-app | Reads only the projects of the person who asks, and changes bills only through procedures | sap-gateway-worker, agent-host |
| workflow-worker | Reads bills, writes reminders | Workflow engine |
| agent-host | Searches policies and writes its log. Reads bills only through billing-app, with the token of the person | billing-app, AI model |
| sap-gateway-worker | Takes and finishes postings and accruals, reads bills, saves a live read. Takes calls from other services only, never from people | SAP, reading and writing |
| sap-sync | Writes the copy of SAP. Cannot read bills and cannot change who sees a project | SAP, reading only |
| monitor | Reads work queues, writes alerts | Nothing |

The migrations hold these rights as roles, last changed in `0008`. In Azure the same roles go to managed identities instead of passwords.

## Data

| Data | Where it is kept | Protection |
|---|---|---|
| Projects, entries, rates | Copy of SAP, only for projects somebody works on | Row-level security. Person, grade and text of an entry are removed some time after SAP no longer has it |
| Bills, versions, notes | Azure SQL | Saved versions never change |
| Decisions and audit log | Append-only ledger tables | Nobody can change a row, and SQL can prove it |
| Invoices | SAP | We keep the number |

## Known differences

- The workflow emulator keeps its state in memory. After a restart, work resumes from the bill status and outbox in the database. This is also our recovery design in Azure.
- The local model is much smaller than the production model. Passing locally does not prove answer quality in production.
- The stand-in is not SAP. Its addresses and field names are our own and must be compared with the real API description. Only `src/Sap` changes then.
- The two jobs repeat their work on a laptop. In Azure each run starts, works once and ends (`--once`).
- A laptop cannot test private networking, firewalls, the real Entra ID or high availability.
