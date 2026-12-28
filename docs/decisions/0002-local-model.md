# 2. Granite 4.2 as the local AI model

**Status:** proposed

**Decision:** Use `granite4.2:3b` in Ollama for development. The service talks to an OpenAI-compatible address taken from configuration, so Azure OpenAI replaces it without a code change.

**Why:** It is the current Granite release, under the Apache 2.0 licence, with support for tool calls. The download is 2.2 GB, which leaves room for the database on a 16 GB laptop. Set `AI_MODEL=granite4.2:8b` for better answers when nothing else is running.

**Consequence:** Prompts are tested again on the production model. Vectors from different embedding models cannot be mixed, so policy search gets its own migration when that model is chosen.
