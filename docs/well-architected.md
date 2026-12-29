# Well-Architected check

The five pillars of the Azure Well-Architected Framework, checked on 29 December 2026. **Built** means it runs and is tested here. **Prepared** means the Terraform is written but was never applied. **Missing** is missing.

## Reliability

| Point | State |
|---|---|
| Health checks for every service, restart by the platform | Built |
| Bill, approval and posting order saved in one transaction | Built |
| Lost answer from SAP, crash halfway, double click | Built |
| Work goes on when the workflow engine loses its state | Built |
| Billing works without the assistant | Built |
| Several copies, zones, point-in-time restore | Prepared |
| A second region, and a restore that was really tried | Missing |

## Security

| Point | State |
|---|---|
| Access check on every address, from SAP roles, not older than 5 minutes | Built |
| One database user for each application and job with few rights | Built |
| Row-level security behind the access check | Built |
| Audit log and decisions in append-only ledger tables | Built. Storing the proofs outside the database is missing |
| Old personal detail removed from our copy | Built. The time is an example |
| Images without shell, read-only disk, no extra rights | Built |
| Scans for secrets, packages, images and infrastructure in every pull request | Built |
| One identity for each service, private endpoints, no passwords | Prepared |
| Sign-in with Entra ID, and tokens between services from Entra ID | Built, tested against a stand-in |
| Web application firewall without a public address | Prepared |
| Penetration test, threat model with the client | Missing |

## Cost

| Point | State |
|---|---|
| No extra search service, cache or message bus | Built |
| Questions about status and amounts answered without a model | Built |
| Limit of questions for each person, tokens in the log | Built |
| The two jobs cost only while they run | Prepared |
| Test database pauses by itself, fewer copies outside production | Prepared |
| Budget with warnings | Prepared |

## Operations

| Point | State |
|---|---|
| Everything in the repository: specs, code, database, policies, infrastructure | Built |
| Each change is built and tested as a whole | Built |
| Traces, metrics and logs in one standard (OpenTelemetry) | Built. Sending them to Azure Monitor is prepared |
| Alerts for stuck work | Built, on a screen for support. The message to the team on call is prepared |
| Runbook | [Operations](operations.md) |
| Release to test and production with approval | Missing |

## Performance

| Point | State |
|---|---|
| Lists come from our copy, not from SAP | Built |
| The billing queue needs the same few queries for any number of projects | Built |
| Few parallel calls to SAP when posting | Prepared |
| Load test at month end | Missing |
