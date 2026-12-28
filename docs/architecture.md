# Architecture

The code and container images are the same on a laptop and in Azure. Only configuration changes.

| Service | Job | Laptop | Azure |
|---|---|---|---|
| web-bff | Screens and sign-in session | Container | Container Apps |
| billing-api | Projects, bills, approvals | Container | Container Apps |
| rules-service | Versioned billing rules | Inside billing-api at first | Container Apps |
| workflow-worker | Bill lifecycle and waiting for approval | Container | Container Apps |
| sync-worker | Reads from SAP | Container | Container Apps |
| sap-gateway-worker | The only writer to SAP | Container | Container Apps |
| agent-host | Assistant, read only | Container | Container Apps |
| monitor-scheduler | Reminders and checks | Later | Container Apps |

| Dependency | Laptop | Azure |
|---|---|---|
| Database | Azure SQL Database container | Azure SQL Database |
| Workflow engine | Durable Task Scheduler emulator | Durable Task Scheduler |
| SAP | Simulator on port 4004 | SAP through the integration platform |
| AI model | Granite 4.2 in Ollama | Azure OpenAI |
| Sign-in | Test users, development only | Microsoft Entra ID |
| Secrets | `.env`, ignored by Git | Key Vault and managed identity |

## Known differences

- The workflow emulator keeps its state in memory. After a restart, work resumes from the bill status and outbox in the database. This is also our recovery design in Azure.
- The local model is much smaller than the production model. Passing locally does not prove answer quality in production.
- The simulator is not SAP. Several field names are assumed and must be compared with the real API description. It does not yet offer project roles, work packages or changed-on times. These are added to it before spec 002.
- A laptop cannot test private networking, firewalls, real sign-in or high availability.
