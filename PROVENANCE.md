# Provenance

What in this repository is MathLab's own work, what comes from cezar, and how MathLab uses third-party code.
Measured on commit `ef0a4bd` (2026-12-01) with a static import walk — reproduce with
`node packages/mathlab/scripts/import-closure.mjs packages/cezar/src/core/codex-restricted-home.ts packages/cezar/src/core/codex-model-catalog.ts packages/cezar/src/core/claude-model-catalog.ts`.

## 1. Origin of the repository
- Fork of **cezar** (`open-mercato/cezar`, MIT, © 2026 Patryk Lewczuk), forked 2026-11-30 (commit `2c5d905`
  "Phase 0 audit and research engine core on a cezar fork"; upstream history before it is cezar's own).
- cezar's licence is kept verbatim in `LICENSE`; attribution in `NOTICE`; upstream README/AGENTS/SECURITY in
  `docs/upstream/`. These must stay.

## 2. MathLab's own code
`packages/mathlab` (engine, server, CLI, eval) and `packages/mathlab-web` (UI) were written for MathLab
(commits from `2c5d905` onward). They import no cezar module **except** the three listed in §3.

## 3. cezar code MathLab uses at runtime (to be replaced in Phase 1a)

| MathLab file | imports |
|---|---|
| `packages/mathlab/src/providers/codex-cli.ts` | `cezar/src/core/codex-restricted-home.ts` (`prepareRestrictedCodexHome`), `cezar/src/core/codex-model-catalog.ts` (`discoverCodexModels`) |
| `packages/mathlab/src/providers/claude-cli.ts` | `cezar/src/core/claude-model-catalog.ts` (`discoverClaudeModels`) |
| `packages/mathlab/scripts/smoke-cezar-runners.ts` (dev script, not shipped) | `runner-factory`, both model catalogues |

Transitive closure (33 files, ~7.8k lines, MIT, © Patryk Lewczuk), bundled into the macOS engine by esbuild:

```
packages/cezar/src/core/codex-restricted-home.ts
packages/cezar/src/paths.ts
packages/cezar/src/agent-config/catalog.ts
packages/cezar/src/core/agent-runner.ts
packages/cezar/src/core/ui-events.ts
packages/cezar/src/core/private-mcp.ts
packages/cezar/src/core/codex-restricted-policy.ts
packages/cezar/src/core/codex-tool-policy.ts
packages/cezar/src/core/plain-shell.ts
packages/cezar/src/core/codex-model-catalog.ts
packages/cezar/src/core/ndjson.ts
packages/cezar/src/core/codex-app-server-transport.ts
packages/cezar/src/core/agent-install.ts
packages/cezar/src/self-update/semver.ts
packages/cezar/src/core/shell-env.ts
packages/cezar/src/core/agent-env.ts
packages/cezar/src/core/secret-redaction.ts
packages/cezar/src/core/disclaim-spawn.ts
packages/cezar/src/core/windows-shim.ts
packages/cezar/src/core/claude-cli-runner.ts
packages/cezar/src/core/usage-windows.ts
packages/cezar/src/core/usage-limit.ts
packages/cezar/src/core/agent-errors.ts
packages/cezar/src/core/process-signals.ts
packages/cezar/src/core/claude-bin.ts
packages/cezar/src/core/usage.ts
packages/cezar/src/core/claude-usage-status.ts
packages/cezar/src/core/claude-session-cost.ts
packages/cezar/src/core/inactivity-deadline.ts
packages/cezar/src/core/claude-ui-mapper.ts
packages/cezar/src/core/tool-display.ts
packages/cezar/src/core/runner-model-catalog.ts
packages/cezar/src/core/claude-model-catalog.ts
```
External packages pulled in by that closure: `@open-mercato/cezar-contract` (MIT, in `packages/contract`), `smol-toml`, `zod`.

## 4. Replacement log (filled in Phase 1a)
| Capability | Replaced by | Written from | Date |
|---|---|---|---|
| Claude model discovery | `packages/mathlab/src/providers/cli-discovery.ts` (`discoverClaudeModels`, `parseClaudeListModels`) | the `list_models` control request answered by Claude Code 2.1.334 (`claude -p --input-format stream-json`), recorded in `test/fixtures/claude-list-models.jsonl` | 2026-12-01 |
| Codex model discovery | same file (`discoverCodexModels`, `parseCodexModelList`) | `codex app-server` JSON-RPC (`initialize` → `initialized` → `model/list`, `nextCursor` paging) of codex-cli 0.172.0, recorded in `test/fixtures/codex-model-list.json` | 2026-12-01 |
| Restricted CODEX_HOME | `packages/mathlab/src/providers/codex-home.ts` | MathLab's isolation requirement (no user AGENTS.md/skills/plugins/MCP/tools) and `codex features list` output under the generated config | 2026-12-01 |
| cezar runner smoke script | removed; `scripts/smoke-discovery.ts` | — | 2026-12-01 |

Result: the import closure of `src/cli.ts`, `src/server/app.ts` and `eval/run.ts` contains no file under
`packages/cezar` or `packages/contract` (test `independence.test.ts`; CI job `mathlab-independence.yml` deletes both
packages and runs the type-check and the full MathLab suite).

Rule: replacements are written from the CLIs' public behaviour and MathLab's own requirements, not by copying or
renaming cezar source (Directive §1).

## 5. Third-party code
No third-party source is vendored into `packages/mathlab*`. Dependencies are listed in `THIRD_PARTY_NOTICES.md`.
External tools (Lean, Mathlib, SymPy, Tectonic, official CLIs) run as separate processes — see `LICENSE_AUDIT.md`.
