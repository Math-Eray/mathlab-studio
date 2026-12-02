# MathLab Studio 2.0 — master plan

Specification: `MathLab_Studio_2.0_Master_Prompt.md` (Master Directive), executed in its phase order (§25).
This file tracks phases and acceptance criteria; details live in `ARCHITECTURE_V2.md`, `MIGRATION_PLAN.md`,
`DECISION_LOG.md`, `TEST_REPORT.md`, `BENCHMARK_REPORT.md`.

| Phase | Scope | Acceptance criteria | Status |
|---|---|---|---|
| 0 Audit & baseline | repository audit, tests, baseline tag, competitive research, v2 design, migration matrix, baseline eval | baseline tag pushed; all checks green and recorded; docs below exist and every factual claim has a source or a command that reproduces it | **DONE (2026-12-01)** — real-model baseline BLOCKED (needs consent, D-002) |
| 1 Independent core | own provider discovery/Codex home (no cezar import), ActionRecord + event store, kernel budget service, tool version capture | `packages/mathlab` tests pass with `packages/cezar` absent; ActionRecord written for every model/tool call (test); replay of a recorded run reproduces the state (test); v1 behaviour unchanged (all v1 tests) | TODO |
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

## Next (Phase 1, first steps)
1. Own Claude model discovery and Codex model discovery + restricted CODEX_HOME (replace the three cezar imports), with fixture-based behaviour tests.
2. CI job: `test:mathlab` with `packages/cezar` removed.
3. `actions` table + append-only hash-chained `ledger_events`; every `callModel` and tool call writes an ActionRecord.
4. Tool version capture (Lean, Python interpreter + packages, uv) in every tool result (closes S-1).
