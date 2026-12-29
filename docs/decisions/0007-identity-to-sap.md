# 7. The person is known to SAP

**Status:** proposed, not built

**Decision:** When a person submits or approves, the write to SAP carries the identity of that person. SAP then checks the role again and records the real name.

**Why:** With one technical user, SAP shows the same name on every document, and the only proof of who did it is our own audit log.

**How it would work:** `billing-app` exchanges the token of the person (on-behalf-of) and passes it to `sap-gateway-worker` in memory. It is never saved. The integration platform exchanges it for an identity that SAP accepts.

**What has to be tested first**

- The exchange at the integration platform and in SAP, with a test user
- What happens when the token ends before the posting is finished. Today the gateway posts later by itself. With a person's token it would have to ask that person again
- What SAP shows as the author

**Until then:** the gateway posts with its own identity. Our audit log keeps who submitted and who approved.
