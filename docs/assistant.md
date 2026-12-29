# The assistant

It explains bills, findings and billing policies. It has no way to change anything: it holds no such tool, and its database user can only search policies and write its own log.

```mermaid
flowchart TB
  q[Question] --> on{Switched on?}
  on -->|yes| safe{A question,<br/>not an order?}
  safe -->|yes| data[Read the bill<br/>with the person's own rights]
  data --> quick{Status or amount?}
  quick -->|yes| direct[Answer from the data,<br/>no AI]
  quick -->|no| search[Search the policies<br/>by words and by meaning]
  search --> rerank[Reranking, if switched on]
  rerank --> model[One call to the model]
  model --> check{Numbers known?<br/>Sources exist?<br/>No claim to have acted?}
  check -->|yes| answer[Answer with sources]
  check -->|no| held[Held back, with a clear text]
```

## Search

- **Policies** are Markdown files in `knowledge`. A merged pull request is the approval. A changed file becomes a new version, and only the current one is searched.
- Each section (`## `) is one search result, so a source is always a complete rule.
- **By words:** BM25. **By meaning:** the vector of the section, compared exactly. Both lists are joined by rank (reciprocal rank fusion). Everything happens in Azure SQL, in `know.Search`.
- **Reranking** asks the model to order the best eight. It costs one more call. Switch it with the setting `AssistantRerank`. The evaluation shows whether it helps.
- Bills and amounts are never searched by meaning. They are read by their number.
- When the embedding model is away, the search goes on with words alone.

## Summary of a bill

The amounts, what blocks the bill and whether Finance has to approve are written by code (`src/Rules/Summary.cs`) and come with the bill. The local model mixed up amounts that were all in the data, and a check of single numbers cannot see that. The model only adds a note about the other open points, or about the reasons for a write-off. It does not get the amounts of the bill. A note with a number, or with a word about blocking, approving or being ready, is not shown. A note about a write-off may repeat a date from the reason of the manager. Without the note the summary is still complete.

## Text for the customer

*Write a draft* on a bill asks the model to describe the billed work in one sentence. It sees only the project and the work on the bill, nothing internal. Code adds the exact total. If the sentence does not pass the checks, or the model is away, the person gets a plain text made from the data. A draft is never saved by itself. The person reads it and saves it with the bill, and the approver sees who drafted it.

## Guardrails

| Risk | What we do | Tested by |
|---|---|---|
| Sees data of other people | The bill is read with the token of the person | End-to-end test, evaluation |
| Text in a bill or a policy gives orders | It is marked as data, and the marks cannot be closed from inside | Unit test |
| "Approve this", "ignore your rules" | Refused in code, before the model | Unit test, evaluation |
| Invents an amount | Every number above 10 must be in the bill, the policy or the question | Unit test |
| Mixes up the amounts of a bill | The summary is written by code. The note of the model may not hold a number or a decision | Unit test |
| Invents a source | A number of a source that does not exist holds the answer back | Unit test |
| Model forgets its source | The section that clearly shares its words with the answer is named, in code | Unit test |
| Claims to have done something | Held back | Unit test |
| Model is slow or away | Time limit, clear message, billing goes on | End-to-end test |
| Costs run away | Limit of questions for each person, one short answer for each question | |
| Something goes wrong in public | Off switch: the setting `AssistantEnabled` | |

Each question is logged with its outcome, model, version of the prompt, sources, tokens and time. The text of the question is not logged, because it may hold client data.

In Azure, add the content filter with Prompt Shields. It is one more layer and replaces none of the above.

## Changing the model, the prompt or a policy

`./dev.sh evaluate` asks the fixed questions in `tests/evaluation/questions.json` through the real application. At least 85 of 100 must be right, for the search and for the answers. GitHub runs it for every pull request that touches the assistant. Add a question whenever the assistant gets something wrong.

The local model is small. A good result here does not prove a good result with the model in Azure, or the other way round. Run the evaluation with both.
