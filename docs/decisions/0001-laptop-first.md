# 1. Build on a laptop first, then deploy the same containers to Azure

**Status:** proposed

**Decision:** Every part runs locally in containers. Azure is added with Terraform once the first full bill works end to end.

**Why:** Fast feedback, no cloud cost while the design is moving, and no waiting for a subscription.

**Consequence:** Networking, sign-in with Entra ID and scale are tested only after the Azure step.
