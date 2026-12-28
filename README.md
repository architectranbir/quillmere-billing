# Quillmere Billing

An application that helps project managers prepare, check and approve bills, and then posts them to SAP. An assistant explains findings and billing policies. It can never change, approve or post anything.

This is a **reference**: it shows how such an application is built properly, and it runs on one laptop. All people, customers and amounts are made up.

## See it in ten minutes

You need Docker with 6 GB of memory (Colima or Docker Desktop with Compose and Buildx) and [Ollama](https://ollama.com/download) for the assistant.

    ./dev.sh up       build and start everything
    ./dev.sh model    get the two local AI models, about 3 GB

Open http://localhost:5080 and try this:

1. Sign in as **Maya**. Open *Alder annual review*. Write off 12,000 of the document review with a reason, confirm the open point and submit. The limit of this business unit is 10,000, so Finance has to approve.
2. Sign in as **Grace** and approve the bill. A few seconds later it has an SAP number.
3. Sign in as **Omar**. Open *Elder market study*, a project with many problems. Ask *Ask Quillmere* how to fix them.
4. Still as **Omar**, open *Fir data migration*, a fixed price. Postpone the milestone that is not due, add an accrual, let the assistant draft the text for the customer, and submit. Without a write-off it goes to SAP at once.
5. Sign in as **Nia** from support. She sees what is stuck, but no customers and no amounts.

## How it works

```mermaid
flowchart LR
  person([Manager or approver]) --> web[web-bff<br/>screens and sign-in]
  web --> api[billing-api<br/>projects, bills, approval]
  web --> agent[agent-host<br/>assistant]
  agent -->|reads as the person| api
  agent --> model[(AI model)]
  api --> rules[rules-service<br/>billing checks]
  api --> sync[sync-worker<br/>reads SAP]
  api --> db[(Azure SQL)]
  db --> post[sap-gateway-worker<br/>the only one that writes to SAP]
  db --> flow[workflow-worker<br/>waiting and reminders]
  db --> watch[monitor-scheduler<br/>alerts]
  sync --> sap[(SAP)]
  post --> sap
```

Four ideas hold it together:

- **SAP stays the truth.** We keep a copy for speed, show how old it is, and check live before anything is submitted or approved.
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
| `src/<service>` | One folder for each service. `Platform` is shared, `Sap` knows the SAP interfaces |
| `web` | The screens, React |
| `db` | Tables, procedures, roles, sample data, tests |
| `knowledge` | The billing policies the assistant may quote |
| `infra` | Terraform for Azure |
| `dev` | Stand-ins for SAP and Entra ID, for laptops and tests |
| `tests` | Unit, end-to-end and background tests, and the evaluation of the assistant |

## Not built yet

Nothing has run in Azure yet: Entra ID sign-in is tested against a stand-in, and the Terraform is checked but was never applied. The real SAP interfaces are not connected. The details are in [Start a project](docs/start-a-project.md).
