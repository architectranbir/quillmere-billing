# 4. Policy search inside Azure SQL

**Status:** accepted

**Decision:** Policies, their words and their vectors live in the billing database. One procedure joins keyword search and vector search. No separate search service.

**Why:** The set is small, a few hundred sections at most. One database means one backup, one access model and no second bill. An exact comparison of all vectors takes milliseconds at this size.

**Details**

- Vectors have 1,024 dimensions. The local model `qwen3-embedding:0.6b` gives 1,024. `text-embedding-3-large` in Azure can be asked for the same number.
- The model is part of the key. Vectors of two models are never compared.
- Keyword search uses our own word table, because full-text search is not part of the local database on ARM. The table works the same in Azure.

**Look again when** there are more than some ten thousand sections (then add a vector index) or when the evaluation shows that the right policy is often missed (then compare with Azure AI Search).
