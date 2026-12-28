# Versions

Checked on 28 December 2026. Exact versions are in `Directory.Packages.props`, the `package.json` files and `compose.yaml`. Review this list every month.

| Part | Version | Note |
|---|---|---|
| .NET | 10 (LTS) | .NET 11 is newer, but both have support until November 2028, and 10 is the long-term release |
| Microsoft Agent Framework | 1.29 | |
| Durable Task SDK | 1.28 | |
| YARP | 2.3 | |
| React | 19.3 | |
| Vite | 8.4 | |
| TypeScript | 7.1 | |
| Playwright | 1.66 | Screen tests |
| Terraform | 1.17 | Checked in CI, not applied |
| Granite | 4.2, 3B | Local AI model. The 8B size is optional |
| Qwen3 Embedding | 0.6B | Local model for vectors, 1,024 dimensions |
| Azure SQL Database container | pinned by digest | **Public preview, for development only.** Runs natively on Apple Silicon. Azure uses the normal service |
| Durable Task Scheduler emulator | pinned by digest | For development only |

Dependabot opens a pull request every week for newer versions. The tests decide, a person merges.
