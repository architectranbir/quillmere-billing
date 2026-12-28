# How we work

Agents write most of the code. People decide what to build, approve the plan and approve the result.

| Step | Who does it | Output | Gate |
|---|---|---|---|
| 1. Spec | Architects, with business input | `specs/NNN` with rules and acceptance tests | An architect approves the pull request |
| 2. Plan | Agent proposes | Short plan, see `docs/plan-template.md` | A person agrees before code is written |
| 3. Tasks | Agent proposes | Small pieces, each fits one pull request | Same review as the plan |
| 4. Build | Agent, on its own branch | Failing test first, then code | `./dev.sh test` passes |
| 5. Check | CI, then `.claude/agents/reviewer.md`, an agent that did not write the code | Test results and review comments | All required checks are green |
| 6. Review | A person who did not start the change | Approval | One approval. Two for access, approval, posting or migrations |
| 7. Release | Pipeline | The same container image moves from test to production | A person approves each environment |
| 8. Learn | Team | New test, or a line in `AGENTS.md` | Reviewed like any change |

## Where the steps come from

| Idea | Source |
|---|---|
| Spec, plan, tasks, implement | GitHub Spec Kit |
| Explore and plan before coding, give the agent a check it can run, use hooks for rules without exceptions | Anthropic, Claude Code best practices |
| Short `AGENTS.md` that points to deeper files, plans kept in the repository, tight sandbox and approvals | OpenAI, Codex guidance |
| Agent work arrives as a pull request with code scanning, secret scanning, dependency checks and human review | GitHub, Copilot coding agent |

## This repository

This is a reference repository with one owner. The owner has asked the agent to approve and merge its own pull requests here once all checks are green. A real project does not copy this exception: there a person reviews and merges, as step 6 says.

## Guidance and enforcement

Text guides an agent. It does not stop one. A rule that must always hold is enforced by one of these:

| Rule | Enforced by |
|---|---|
| Nobody pushes to `main` | Branch ruleset. To be switched on in GitHub |
| Tests pass | Required CI check |
| No secrets | Secret scan in CI, push protection in GitHub |
| No serious known problem in packages, images and infrastructure | CI |
| The assistant still answers well | Evaluation in CI, 85 of 100 |
| Old migrations do not change | CI check, and a hook on the agent's machine |
| Agents do not read `.env` | Deny rule in `.claude/settings.json` |
| Preparer cannot approve, one posting per version, audit log cannot change | The database itself |

## Definition of done

- Acceptance tests from the spec pass in CI.
- Access is tested with a user who must be refused.
- Failure of SAP, the model and the network is tested where the change depends on them.
- Logs contain no personal data and no bill text.
- Screens work with the keyboard and meet WCAG 2.2 AA.
- A person has reviewed the change.
