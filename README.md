# Quillmere Billing

An application that helps project managers prepare, check and approve bills, and then posts them to SAP. An assistant explains findings and billing policies. It can never change, approve or post anything.

This is a **reference**: it shows how such an application is built properly, and it runs on one laptop. All people, customers and amounts are made up.

## See it in ten minutes

You need Docker with 6 GB of memory (Colima or Docker Desktop with Compose and Buildx) and [Ollama](https://ollama.com/download) for the assistant.

    ./dev.sh up       build and start everything
    ./dev.sh model    get the two local AI models, about 3 GB

Open http://localhost:5080 and try this:

1. Sign in as **Vikram**. Open *Alder annual review* and choose *Table*. Write off 100 hours of the document review with a reason. That is above the limit of 10,000 of this business unit, so choose *Request Write-Off Approval*, confirm the open check and send the request with a note.
2. Switch the profile to **Kavita** from Finance, at the top right. She sees how long each request waits, the reasons and the note. Approve it, or reject it with a reason. **Anita** can approve too.
3. After an approval the bill goes to SAP and gets a number. After a rejection Vikram finds the reason on the bill and under the bell.
4. Switch to **Arjun**. Open *Elder market study*, a project with many problems, and ask *Ask Quillmere* how to fix them.
5. Still as **Arjun**, open *Fir data migration*, a fixed price. **Neha** works on it too. Postpone the milestone that is not due, add an accrual, let the assistant draft the narrative, and submit. Without a write-off it goes to SAP at once.
6. Switch to **Rohit** from support. He sees what is stuck, but no customers and no amounts.

## How it works

```mermaid
flowchart LR
  person([Manager or approver]) --> app[billing-app<br/>screens, sign-in, API and rules]
  app -->|as the person| agent[agent-host<br/>assistant]
  agent -->|reads as the person| app
  agent --> model[(AI model)]
  app -->|live check| gateway[sap-gateway-worker<br/>live reads, and the only one that writes to SAP]
  app --> db[(Azure SQL)]
  db --> gateway
  db --> flow[workflow-worker<br/>waiting and reminders]
  subgraph jobs [Scheduled jobs]
    sync[sap-sync<br/>refreshes our copy]
    watch[monitor<br/>alerts for stuck work]
  end
  sync --> db
  watch --> db
  gateway --> sap[(SAP)]
  sync -->|reads only| sap
```

Four applications and two scheduled jobs. Four ideas hold them together:

- **SAP stays the truth.** We keep a small copy for speed, show how old it is, and check live before anything is submitted or approved.
- **Rules decide, AI explains.** Amounts and checks come from code. The assistant quotes its source, and an answer with an unknown number is held back.
- **A second person when it matters.** A bill inside the limits goes to SAP when the manager submits it. Above a limit, Finance approves one exact version, and never the person who prepared it.
- **Posted once.** When an answer from SAP is lost, the application looks first and never just sends again.

## Commands

| Command | What it does |
|---|---|
| `./dev.sh up` | Build and start |
| `./dev.sh test` | Database tests |
| `./dev.sh e2e` | The whole flow through the screens. Needs Node.js. Best on fresh data |
| `./dev.sh entra` | The same application with company sign-in, against a stand-in for Entra ID, and its tests. `./dev.sh up` brings the test users back |
| `./dev.sh evaluate` | Measure the search and the answers of the assistant. Needs the models |
| `./dev.sh model` | Get and check the AI models |
| `./dev.sh doctor` | Find out why the database does not start |
| `./dev.sh down` | Stop, and keep the data |
| `./dev.sh reset` | Delete the local data |

Passwords are random and stay in `.env`, which Git ignores.

## Find your way

| You want to | Read |
|---|---|
| Understand what is built | [`specs`](specs) |
| Understand how | [Architecture](docs/architecture.md), [Billing rules](docs/billing-rules.md), [Assistant](docs/assistant.md) |
| Know what is good and what is missing | [Well-Architected check](docs/well-architected.md), [Security](docs/security.md) |
| Change something | [CONTRIBUTING](CONTRIBUTING.md), [How we work](docs/how-we-work.md) |
| Run it or fix it | [Operations](docs/operations.md) |
| Start a real project from it | [Start a project](docs/start-a-project.md) |
| Know why we chose something | [`docs/decisions`](docs/decisions) |

| Folder | Content |
|---|---|
| `src/<service>` | One folder for each application and job. `Platform` is shared, `Rules` holds the billing rules, `Sap` knows the SAP interfaces |
| `web` | The screens, React |
| `db` | Tables, procedures, roles, sample data, tests |
| `knowledge` | The billing policies the assistant may quote |
| `infra` | Terraform for Azure |
| `dev` | Stand-ins for SAP and Entra ID, for laptops and tests |
| `tests` | Unit, end-to-end and background tests, and the evaluation of the assistant |

## Not built yet

- Nothing has run in Azure. Sign-in with Entra ID is tested against a stand-in, and the Terraform was never applied.
- The real SAP interfaces are not connected. SAP gets the name of the person only with the identity flow in [decision 7](docs/decisions/0007-identity-to-sap.md), which is not built.
- A bill is made for a project, not for each billing element, and there is no draft invoice with its own approval.

The details are in [Start a project](docs/start-a-project.md).
