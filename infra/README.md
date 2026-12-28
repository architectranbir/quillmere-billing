# Azure

Terraform for one environment: network, private endpoints, database, vault, registry, AI model and the eight services with one identity each.

**State:** checked by Terraform in CI, never applied. No Azure subscription is connected to this repository. The services also refuse to start in Production until Entra ID sign-in is built, see `docs/start-a-project.md`.

    terraform init -backend-config=dev.backend
    terraform plan -var-file=dev.tfvars

Not included yet: web application firewall, Durable Task Scheduler, alerts with an on-call group, and budgets. The network, the firewall and the state storage often belong to a platform team. Agree on that first.
