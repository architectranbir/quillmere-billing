# Architecture

The code and container images are the same on a laptop and in Azure. Only configuration changes.

| Service | Job | Laptop | Azure |
|---|---|---|---|
| web-bff | Screens and sign-in session | Container | Container Apps |
| billing-api | Projects, bills, approvals | Container | Container Apps |
| rules-service | Versioned billing rules | Container | Container Apps |
| workflow-worker | Bill lifecycle and waiting for approval | Container | Container Apps |
| sync-worker | Reads from SAP | Container | Container Apps |
| sap-gateway-worker | The only writer to SAP | Container | Container Apps |
| agent-host | Assistant and policy search, read only | Container | Container Apps |
| monitor-scheduler | Opens an alert when work is stuck | Container | Container Apps |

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

| Service | Database | Reaches |
|---|---|---|
| web-bff | None | billing-api, agent-host |
| billing-api | Reads, and changes bills only through procedures | sync-worker, rules-service |
| rules-service | None | Nothing |
| workflow-worker | Reads bills, writes reminders | Workflow engine |
| sync-worker | Writes the copy of SAP and the assignments. Cannot read bills | SAP, reading |
| sap-gateway-worker | Takes and finishes postings and accruals, reads bills | SAP, reading and writing |
| agent-host | Searches policies and writes its log. Reads bills only through billing-api, with the token of the person | AI model |
| monitor-scheduler | Reads work queues, writes alerts | Nothing |

Migration `0003` holds these rights as roles. In Azure the same roles go to managed identities instead of passwords.

## Known differences

- The workflow emulator keeps its state in memory. After a restart, work resumes from the bill status and outbox in the database. This is also our recovery design in Azure.
- The local model is much smaller than the production model. Passing locally does not prove answer quality in production.
- The stand-in is not SAP. Its addresses and field names are our own and must be compared with the real API description. Only `src/Sap` changes then.
- A laptop cannot test private networking, firewalls, the real Entra ID or high availability.
