# Security

A draft for the security review. The ten agent risks follow the OWASP Top 10 for Agentic Applications 2026.

## Application

| Threat | Control | Tested by |
|---|---|---|
| User opens a project of someone else | One access check for every path, based on SAP roles | Database test, API test |
| Access removed in SAP but not here yet | Check expires after 5 minutes. No fresh check, no access | Database test |
| Preparer approves the own bill | Refused by the database | Database test |
| Bill changes after approval | Approval is tied to a version and a fingerprint | Database test |
| Bill is posted twice | One posting per version, our reference in SAP, lookup before repeat | Database test, simulator with a lost answer |
| Audit log is changed | Updates and deletes are refused. Ledger tables are considered for Azure | Database test |
| Secret in the code | `.env` ignored, secret scan, Key Vault in Azure | CI |

## Assistant

| Risk | Control |
|---|---|
| Goal hijack through text in bills or policies | Retrieved text is marked as data. The assistant has no tool that changes anything |
| Tool misuse | Short list of read-only tools with checked inputs |
| Identity and privilege abuse | Tools run with the rights of the signed-in user |
| Supply chain | Pinned versions, dependency checks, few packages |
| Unexpected code execution | The assistant cannot run code or SQL that it wrote |
| Memory and context poisoning | No memory shared between users. Only approved policy versions are searched |
| Insecure communication between agents | One agent. No agent talks to another |
| Cascading failures | Time limit, one model call per question, and the app works without the model |
| Misplaced trust in answers | Source and data time on every answer. Amounts come from code |
| Rogue agent | Every call is logged with version and cost, and an administrator can switch the assistant off |

Each control in this table gets a test in `specs/006` before the assistant is used by anyone.

## Not covered on a laptop

Entra ID sign-in, private network, web application firewall, Key Vault, central logging and penetration tests. These belong to the Azure step.
