# Security

A draft for the security review. The ten agent risks follow the OWASP Top 10 for Agentic Applications 2026.

## Application

| Threat | Control | Tested by |
|---|---|---|
| User opens a project of someone else | One access check for every path, based on SAP roles. Behind it, row-level security: the database shows billing-app only the projects of the person who asks, and none when nobody is named | Database test, API test |
| Access removed in SAP but not here yet | Check expires after 5 minutes. No fresh check, no access | Database test |
| Preparer approves the own bill | Refused by the database | Database test |
| Bill changes after approval | Approval is tied to a version and a fingerprint | Database test |
| Bill is posted twice | One posting per version, our reference in SAP, lookup before repeat | Database test, simulator with a lost answer |
| Audit log or a decision is changed | Both are append-only ledger tables, so even an administrator cannot change a row. Still missing in Azure: storing the proofs of the ledger outside the database | Database test |
| Old personal detail stays in our copy | Person, grade and text of an entry are removed a set time after SAP no longer has it | Database test |
| Secret in the code | `.env` ignored, secret scan, Key Vault in Azure | CI |

## Assistant

The controls and their tests are in [The assistant](assistant.md). This table shows that none of the ten risks of the OWASP list is forgotten.

| Risk | Control |
|---|---|
| Goal hijack through text in bills or policies | Text is marked as data. Orders are refused in code. There is no tool that changes anything |
| Tool misuse | The model has no tools. Code reads the data and searches the policies |
| Identity and privilege abuse | Data is read with the token of the person |
| Supply chain | Fixed versions, scans, few packages, weekly updates |
| Unexpected code execution | No code or SQL from the model is ever run |
| Memory and context poisoning | No memory between questions. Policies change only by pull request |
| Insecure communication between agents | One agent |
| Cascading failures | Time limit, no retry of the model, billing works without it |
| Misplaced trust in answers | Sources, checked numbers, and a note where each answer comes from |
| Rogue agent | Log for each question, off switch, evaluation before each change |

## Services

| Threat | Control | Tested by |
|---|---|---|
| One service is taken over | Own database user with few rights, separate networks, no shell in the image, read-only disk, no extra rights | Database test for the rights |
| Somebody calls the SAP gateway directly | It cannot be reached from outside, and it takes only tokens of services | Unit test |
| Another site sends a request with the cookie of the user | Strict cookie and a required header | End-to-end test |
| A package, an image or a setting has a known serious problem | The build stops | CI: NuGet audit, Trivy |
| A build step is replaced by its author | Actions are fixed to one commit | CI |

## Sign-in

| Threat | Control | Tested by |
|---|---|---|
| A token is stolen from the browser | The browser only gets an encrypted cookie that scripts cannot read | Sign-in test |
| Somebody answers in the name of Entra ID | PKCE, state and nonce. A made-up answer signs nobody in | Sign-in test |
| A service pretends to be a person, or the other way round | People have a scope, services have a role, and each is refused in the place of the other | Unit test |
| Somebody left the company | A new token is needed about every hour. When Entra ID refuses it, the session ends | Sign-in test |
| A client secret leaks | There is none. The managed identity proves who the application is | Sign-in test |
| An email address is given to someone else | People are found by their object ID | |

On a laptop with test users, one shared key signs all tokens. A service that knows it could speak for any user. That is why the services refuse to start with test users when the environment is Production.

## Not covered on a laptop

Code scanning with CodeQL (needs a GitHub licence for private repositories), the real Entra ID, private network, web application firewall, Key Vault, central logging and penetration tests. These belong to the Azure step.
