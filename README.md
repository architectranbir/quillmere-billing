# Quillmere Billing

An application that helps engagement managers prepare, check and approve project bills, and then posts them to SAP. It runs on one laptop with the same parts and the same rules it will use in Azure.

All data in this repository is made up. Never add client data, client names, API keys or passwords.

## Status

| Part | State |
|---|---|
| Specifications | Draft, waiting for review |
| Database, sample data and database tests | Written. The first run is on your machine or in CI |
| Services and screens | Not started. They follow the specs, in the order below |

## Run the database

You need Docker (Colima or Docker Desktop) with at least 6 GB of memory.

    ./dev.sh up      start the database, create the tables, load sample data
    ./dev.sh test    run the database tests
    ./dev.sh model   check the local AI model
    ./dev.sh doctor  find out why the database does not start
    ./dev.sh down    stop, and keep the data

The first start writes a random password to `.env`. Git ignores that file.

## Read next

| File | Content |
|---|---|
| `docs/how-we-work.md` | Steps and gates from idea to release |
| `specs` | What we build. Approve these first |
| `docs/architecture.md` | Laptop and Azure, side by side |
| `docs/security.md` | Threats, controls and the test for each |
| `docs/versions.md` | Versions we use |

## Build order

1. Sign in and see my projects (`specs/001`)
2. Keep data in step with SAP (`specs/002`)
3. Prepare and check a bill (`specs/003`)
4. Approve (`specs/004`)
5. Post to SAP without duplicates (`specs/005`)
6. Assistant (`specs/006`)

The SAP simulator is a separate project and runs on http://localhost:4004.
