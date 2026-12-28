# 002 Keep data in step with SAP

**Status:** approved by the owner for this reference repository. The open questions need an answer before a real project

**Goal:** Screens open fast from our own database, show how old the data is, and never decide on old data.

## Rules

- A changes-only sync runs on a schedule. The interval is a setting, 15 minutes to start with.
- Only projects and work packages carry a changed-on time in the SAP data seen so far. Other data is read per project when its project is due.
- A full comparison runs every night. It finds deleted rows and missed changes.
- Changed-on reads overlap the last run by 10 minutes. Saving the same row twice is harmless.
- Every screen shows "Data as of".
- Before a bill is submitted, approved or posted, it is checked against SAP live.
- The interval stays open until the client confirms that regular reads are allowed under SAP's API policy.

## Acceptance

1. **Normal day.** A changed amount in SAP appears after the next run. Unchanged rows are not rewritten.
2. **New project assigned.** The next access check adds it. If its data is already here, it shows at once.
3. **New project without data.** The API confirms the assignment, answers 202 and loads that one project in the background. The screen shows "Syncing project". A second click does not start a second load.
4. **Not assigned.** A request to load a project that is not assigned returns 403. No load starts.
5. **Removed from a project.** The assignment is closed, the access version goes up, and the next request returns 403 and is logged.
6. **SAP unavailable.** Old data stays visible with its time. Submit, approve and post are refused.
7. **Deleted in SAP.** The nightly comparison marks the row as deleted. History stays.

## Open questions

- Call limits and response time of the SAP interfaces.
- Whether SAP can send a changed-on time for time entries and assignments.
