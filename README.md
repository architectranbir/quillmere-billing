# Quillmere Billing

An application that helps engagement managers prepare, check and approve project bills, and then posts them to SAP. It runs on one laptop with the same parts and the same rules it will use in Azure.

All data in this repository is made up. Never add client data, client names, API keys or passwords.

## What works

| Part | State |
|---|---|
| Sign in, my projects, bill, approval, posting to SAP | Built and tested through the screens |
| Eight services, each in its own container with its own database rights | Built and tested |
| Assistant | First version. It explains one bill. See `specs/006` for what is missing |
| Azure, Entra ID sign-in, private network | Not started |
| SAP | A small stand-in in `dev/sap-stub`. Not the real interfaces |

## Run it

You need Docker with at least 6 GB of memory (Colima or Docker Desktop).

    ./dev.sh up      build and start everything, then open http://localhost:5080
    ./dev.sh test    database tests
    ./dev.sh e2e     the whole flow through the screens. Needs Node.js. Use it on fresh data
    ./dev.sh model   get and check the local AI model. Needs Ollama
    ./dev.sh doctor  find out why the database does not start
    ./dev.sh down    stop, and keep the data
    ./dev.sh reset   delete the local data

The first start writes random passwords to `.env`. Git ignores that file. The workflow dashboard is on http://localhost:8082.

**Try it:** sign in as Maya, open Alder, confirm the question and submit. Sign in as Grace and approve. A few seconds later the bill has an SAP number.

## Read next

| File | Content |
|---|---|
| `docs/how-we-work.md` | Steps and gates from idea to release |
| `docs/start-a-project.md` | How to use this as the start of a real project |
| `specs` | What we build |
| `docs/architecture.md` | Laptop and Azure, side by side |
| `docs/security.md` | Threats, controls and the test for each |
| `docs/versions.md` | Versions we use |

## Where things are

| Folder | Content |
|---|---|
| `src/<service>` | One folder for each service |
| `src/Platform` | What all services share: health, logs, sign-in between services, database access |
| `src/Sap` | The only code that knows the shape of the SAP interfaces |
| `web` | The screens |
| `db` | Tables, procedures, roles, sample data and database tests |
| `tests` | Unit, end-to-end and background tests |
