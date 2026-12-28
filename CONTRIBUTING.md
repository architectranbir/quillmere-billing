# Contributing

1. **Spec first.** Find or write the spec in `specs`. Without an approved spec there is no code.
2. **Branch.** Work on a branch from `main`, one topic at a time.
3. **Test first.** Write the acceptance test and see it fail. Then write the code.
4. **Check.** Run `./dev.sh test` and `./dev.sh e2e`. If you changed the assistant or a policy, also `./dev.sh evaluate`.
5. **Pull request.** Fill in the template. All checks must be green. Another person reviews.

The full way of working, for people and coding agents, is in [docs/how-we-work.md](docs/how-we-work.md). The rules for agents are in [AGENTS.md](AGENTS.md).

**Commit messages** say what the change does, in one line: "Refuse a bill with an old amount".
