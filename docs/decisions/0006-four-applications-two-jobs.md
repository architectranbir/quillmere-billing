# 6. Four applications and two jobs instead of eight services

**Status:** accepted. Replaces the first split into web-bff, billing-api, rules-service, workflow-worker, sync-worker, sap-gateway-worker, agent-host and monitor-scheduler

**Decision:** The screens, the API and the rules are one application, `billing-app`. The assistant, the workflow and the SAP gateway stay on their own. Refreshing our copy of SAP and looking for stuck work are scheduled jobs.

**Why**

- Screens, API and rules change together and one team owns them. Apart, every new field needed three releases, and every page needed two more calls.
- The assistant and the SAP gateway need other rights, so a fault in one must not open the other.
- Refreshing and monitoring have nothing to do between two runs. A job costs only while it runs.

**Details**

- A live read, before a bill is shown, submitted or approved, has to be quick. A job takes too long to start, so the gateway answers it. `sap-sync` does the regular refresh only.
- The rules stay a separate library (`src/Rules`) without any access to data, so every rule is still easy to test.
- The first split is still visible in old migrations. They never change.

**Consequence:** `billing-app` holds the session and the database connection. Row-level security and few database rights limit what a fault there can show.
