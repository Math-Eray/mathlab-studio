# Migration plan v1 → v2

Rule (Directive §25): no big-bang rewrite. Every step keeps `npm run test:mathlab` green, adds tests for the new
behaviour, and leaves the app runnable. Baseline: `ef0a4bd` (branch `baseline/mathlab-v1.0`; tag `mathlab-v1.0-baseline` to be pushed by the owner) (95 passed,
1 skipped; CI green on PR #1).

## Feature migration matrix

Status of v1 is taken from `IMPLEMENTATION_STATUS.md` (verified live / tests only / blocked). "Phase" = when the v2
module takes over.

| v1 capability (module) | v1 status | v2 owner module | Change | Phase |
|---|---|---|---|---|
| Linear state machine (`engine/states.ts`, `orchestrator.ts`) | DONE, live run | Research Kernel: Action Runtime + Policy Engine | states become action preconditions; linear flow becomes the default *policy* so v1 behaviour is reproducible as a baseline | 1–2 |
| Idempotency cache, `node_runs`, `leases`, `checkpoints` (`memory/db.ts`) | DONE, crash recovery verified live | Event Store + Action leases | add ActionRecord table and append-only event hash chain; keep node_runs as the cache | 1 — DONE (`engine/actions.ts`) |
| `branches`, `candidates` tables | DONE | Branch Manager | branches become hypergraph `ResearchBranch` nodes | 2 |
| Proof graph (`memory/proof-graph.ts`, `proof_nodes/edges`) | DONE (display + invalidation) | Hypergraph Manager | migrate to AND/OR hypergraph with versions; data migration + tests | 2 |
| Budgets, stagnation (`orchestrator`), eval `BudgetGuard` | DONE | Budget Allocator | one kernel-level budget service for all resources | 1 → 2 (limits already enforced in the kernel; allocation per branch needs the Phase 2 scheduler) |
| Provider interface (`providers/types.ts`, registry) | DONE | Model Gateway | keep interface; add capability registry/health/usage APIs | 1 |
| Claude CLI provider | DONE, live | Model Gateway | replace `cezar/claude-model-catalog` import with own discovery | **1** |
| Codex CLI provider | DONE (restricted home not live-tested) | Model Gateway | replace `cezar/codex-restricted-home` + `codex-model-catalog` with own implementations from the public CLI behaviour | **1** |
| agy, Gemini/OpenAI/Meta API, handoff, Muse email | DONE / BLOCKED (no keys) | Model Gateway | unchanged | — |
| Solver strategy escalate / final-review policy | DONE (tests) | Policy Engine (routing) | becomes a routing policy among others | 3 |
| Context manager (`context/manager.ts`) | DONE | Context Engine | dependency-aware retrieval, symbol tracking, compaction integrity check | 3 |
| Memory / retrieval (`memory/retrieval.ts`, knowledge, failures) | DONE (lexical vectors) | Knowledge System | theorem/lemma banks with signatures, failure memory typed, promotion gates kept | 3 |
| Sandbox (`tools/sandbox.ts`), SymPy/Z3 (`tools/python.ts`) | DONE (macOS Seatbelt); python3 fallback added by ef0a4bd | Tool Runtime | record interpreter + package versions in every result (audit finding S-1) | 1 — DONE |
| Lean verifier, guard, Mathlib, diagnostics, automation | DONE (core live; Mathlib/automation tests only) | Tool Runtime + Verification layer 5 | add proof-state extraction / LSP; certificates | 4 |
| Mechanical manuscript checks, review rules | DONE (tests) | Verification Coordinator + Evidence Ledger | box/appendix become ledger views | 4 |
| Statement lock + alignment review | DONE (hash lock, AI alignment review) | Semantic Firewall | add assumption ledger, double formalisation, reverse translation | 4 |
| Literature clients, citation check | DONE | Literature Intelligence | DOI/arXiv verification records in ledger; PDF/BibTeX import (v1 TODO) | 4 |
| Export package, manuscript | DONE | Manuscript Engine | generated from ledger only | 4 |
| Evaluation harness (`eval/`) | DONE (mock) | Benchmark Arena | public benchmark adapters (miniF2F-lean4, ProofNet — MIT), statistics, v1-vs-v2 runs | 5 |
| UI (`mathlab-web`) | DONE | Research Workspace | new views on real API data only | 6 |
| macOS app, one-step start/installer | DONE (installer verified on the user's Mac 2026-12-01) | Desktop | keep | 6 |

## Cezar independence plan

1. **Phase 1a (code independence).** Re-implement the three imported capabilities inside `packages/mathlab/src/providers/`
   from the CLIs' public behaviour (documented flags, `--help`, observed JSON), with behaviour tests that run against
   recorded fixtures. Do **not** copy cezar source. `PROVENANCE.md` records what was replaced and how it was written.
2. **Phase 1b (build independence).** `packages/mathlab` builds and tests without `packages/cezar` present
   (CI job that deletes it in a temp checkout and runs `test:mathlab`). The macOS bundle no longer contains cezar code.
   — DONE with Phase 1 (2026-12-01).
3. **Phase 1c (repository).** Decide with the user (DECISION_LOG D-004): keep the fork layout, or move MathLab to a
   standalone repository/workspace with cezar removed from the build. Removing cezar packages is destructive and is
   not done without explicit approval; git history and the MIT notice are kept either way.
   — DONE 2026-12-01: user chose standalone; cezar packages (`cezar`, `contract`, `api-client`, `web`, `desktop`,
   `mobile`), their scripts, e2e tooling, workflows and docs removed in place (D-004). The last commit containing them
   is `1983406`.

## Rollback

Every phase lands as a branch + PR with its own tests. The baseline tag stays; the v1 linear policy remains selectable
until v2 policies beat it on the benchmark.
