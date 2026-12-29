# Azure

Terraform for one environment: network, firewall, private endpoints, database, vault, registry, AI model, workflow engine, alerts, budget, the four applications and the two jobs with one identity each.

**State:** checked by Terraform in CI, never applied. No Azure subscription is connected to this repository. Expect to correct details at the first `plan` and `apply`.

    terraform init -backend-config=dev.backend
    terraform plan -var-file=dev.tfvars

Run it from a machine inside the company network, because nothing here has a public address.

## What others have to prepare

| Who | What |
|---|---|
| Platform team | Subscription, address range, state storage, company DNS, and the feature `EnableApplicationGatewayNetworkIsolation` for a firewall without a public address |
| Database team | A database user for each identity, in the role of the migrations. The output `database_users` lists them |
| Identity team | Two app registrations, below |
| Certificate owner | The certificate of the web address in the vault |

**App registration for the API**

- Address `api://quillmere` and version 2 of the access tokens
- Scope `Billing.Use` for people
- App role `Service`, for applications only. Give it to the identity of `billing-app` and to nothing else

**App registration for the web**

- Redirect address `https://<host name>/auth/callback`
- Permission for `Billing.Use`
- A federated credential for the identity of `billing-app`, with the audience `api://AzureADTokenExchange`. There is no client secret

People are found by their object ID in `sec.AppUser.SignInName`, not by their email address. Email addresses change and can be given to someone else.
