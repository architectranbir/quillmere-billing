# 3. Copy only the SAP data that billing needs

**Status:** accepted

**Decision:** Copy projects, work packages, planned and assigned hours, billing elements, time, expenses and rates. Leave out skills, cost amounts and person work agreements.

**Why:** Less personal and sensitive data to protect, a smaller sync, and an easier privacy review.

**Update:** One exception for cost. The margin needs the cost of the open work, so SAP gives us one sum for each project. The cost of a person, a grade or an entry is still never copied.

**Changes from the first data diagram**

- A work package is identified by project and ID. Its name is not part of the key, because names change.
- User access and the link between a sign-in and an SAP business partner are added.
- Billing elements, time, expenses, rates, bills, approvals and postings are added.
- Rows removed in SAP are marked as deleted, not lost.
