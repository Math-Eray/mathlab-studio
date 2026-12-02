# MathLab Studio 2.0 — master plan

Specification: `MathLab_Studio_2.0_Master_Prompt.md` (Master Directive), executed in its phase order (§25).
This file tracks phases and acceptance criteria; details live in `ARCHITECTURE_V2.md`, `MIGRATION_PLAN.md`,
`DECISION_LOG.md`, `TEST_REPORT.md`, `BENCHMARK_REPORT.md`.

| Phase | Scope | Acceptance criteria | Status |
|---|---|---|---|
| 0 Audit & baseline | repository audit, tests, baseline tag, competitive research, v2 design, migration matrix, baseline eval | baseline tag pushed; all checks green and recorded; docs below exist and every factual claim has a source or a command that reproduces it | **DONE (2026-12-01)** — real-model baseline BLOCKED (needs consent, D-002) |
| 1 Independent core | own provider discovery/Codex home (no cezar import), ActionRecord + event store, kernel budget service, tool version capture | `packages/mathlab` tests pass with `packages/cezar` absent; ActionRecord written for every model/tool call (test); replay of a recorded run reproduces the state (test); v1 behaviour unchanged (all v1 tests) | DONE 2026-12-01 (see TEST_REPORT "Phase 1") |
| 1c Standalone repository | remove cezar packages, tooling, workflows and docs; own root package.json, lockfile, CI | `npm ci`, typecheck, tests, web build and engine bundle pass in the standalone tree; licence + attribution kept | DONE 2026-12-01 |
| 2 Research hypergraph | AND/OR hypergraph, versions, branch manager, invalidation, migration of v1 proof graph | semantics tests of §4 in ARCHITECTURE_V2 (failed route ≠ refuted; version invalidation; cycle detection; dedup); v1 runs migrate losslessly | TODO |
| 3 Research intelligence | search policies, counterexample search, routing baselines, knowledge banks, context engine | each policy evaluated against the v1 linear policy on the same suite & budget; integrity check of compacted context (test) | TODO |
| 4 Mathematical trust | Lean proof state/LSP, semantic firewall, verification layers, evidence ledger, packages | injected-assumption / weakened-statement suites detected (tests + benchmark); ledger traceability claim → certificate (test) | TODO |
| 5 Benchmark & evolution | Arena with public sets, statistics, v1 vs v2, ablations, strategy release process | reports with repeated trials and intervals; held-out test set never used for tuning | TODO |
| 6 Product | workspace UI on real data, packaging, docs, demo | UI shows only backend data (tests); real user flow run on macOS | TODO |
| 7 Final audit | performance, security, correctness, licences, reproducibility | all MASTER directive §27 items marked DONE/PARTIAL/BLOCKED with evidence | TODO |

## Phase 0 deliverables
`COMPETITIVE_RESEARCH.md`, `ARCHITECTURE_V2.md`, `INDEPENDENT_ARCHITECTURE.md`, `MIGRATION_PLAN.md`,
`DECISION_LOG.md`, `TEST_REPORT.md`, `BENCHMARK_REPORT.md` (+ `packages/mathlab/eval/baselines/v1.0-mock/`),
`PROVENANCE.md`, `LICENSE_AUDIT.md`, `THIRD_PARTY_NOTICES.md`, `ORIGINAL_CONTRIBUTIONS.md`, `RESEARCH_ALGORITHMS.md`,
`SECURITY_AUDIT.md`, `FRONTIER_CONTRIBUTIONS.md`.

## Phase 1 result (2026-12-01)
1. Own Claude/Codex model discovery and restricted CODEX_HOME — the three cezar imports are gone (PROVENANCE §4).
2. CI job `mathlab-independence.yml`: type-check + full MathLab suite with `packages/cezar` and `packages/contract` deleted.
3. `actions` table (ActionRecord) on top of the existing append-only, hash-chained `events` log (D-014); every model
   call attempt and every tool call (literature, SymPy, Lean, Lean automation, citations, manuscript build, LaTeX) is
   recorded; closed actions are immutable; `ActionLedger.verify` audits table against ledger; replay test.
4. Tool versions: Python runner/interpreter/packages (S-1 closed), Lean version/toolchain/Mathlib on Lean actions.
5. Budgets: the kernel already enforces model calls, API cost, rounds, runtime, tool executions and stagnation
   (`callModel`/`checkBudget`); a unified budget *service* with per-branch allocation moves to Phase 2 with the scheduler.
6. Decisions: D-011 (dedup only in final review), D-012 (copyright), D-013 (Open Math Harness), D-014 (ledger).

## Next (Phase 2)
AND/OR research hypergraph (ARCHITECTURE_V2 §4) with its semantics tests, migration of the v1 proof graph, branch
manager and per-branch budget allocation. Real-model baseline: on the user's Mac (D-002).
