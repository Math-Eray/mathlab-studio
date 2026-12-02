# MathLab Studio 2.0 — master plan

Specification: `MathLab_Studio_2.0_Master_Prompt.md` (Master Directive), executed in its phase order (§25).
This file tracks phases and acceptance criteria; details live in `ARCHITECTURE_V2.md`, `MIGRATION_PLAN.md`,
`DECISION_LOG.md`, `TEST_REPORT.md`, `BENCHMARK_REPORT.md`.

| Phase | Scope | Acceptance criteria | Status |
|---|---|---|---|
| 0 Audit & baseline | repository audit, tests, baseline tag, competitive research, v2 design, migration matrix, baseline eval | baseline tag pushed; all checks green and recorded; docs below exist and every factual claim has a source or a command that reproduces it | **DONE (2026-12-01)** — real-model baseline BLOCKED (needs consent, D-002) |
| 1 Independent core | own provider discovery/Codex home (no cezar import), ActionRecord + event store, kernel budget service, tool version capture | `packages/mathlab` tests pass with `packages/cezar` absent; ActionRecord written for every model/tool call (test); replay of a recorded run reproduces the state (test); v1 behaviour unchanged (all v1 tests) | DONE 2026-12-01 (see TEST_REPORT "Phase 1") |
| 1c Standalone repository | remove cezar packages, tooling, workflows and docs; own root package.json, lockfile, CI | `npm ci`, typecheck, tests, web build and engine bundle pass in the standalone tree; licence + attribution kept | DONE 2026-12-01 |
| 2 Research hypergraph | AND/OR hypergraph, versions, branch manager, invalidation, migration of v1 proof graph | semantics tests of §4 in ARCHITECTURE_V2 (failed route ≠ refuted; version invalidation; cycle detection; dedup); v1 runs migrate losslessly | **2a DONE** 2026-12-01 (hypergraph core, engine records into it, migration, API); **2b DONE** 2026-12-01 (branch manager, scheduler + `best-first` policy behind `searchPolicy`, kernel-enforced branch budgets, snapshot rollback, incremental re-verification); benefit **not yet measured** on a benchmark (see BENCHMARK_REPORT) |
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

## Phase 2a result (2026-12-01)
- `memory/hypergraph.ts`: AND-routes (OR = several routes per target), versioned statements with identity
  (canonical statement hash, signature hash of definitions + assumptions), evidence levels
  NONE < MODEL_CLAIM < REVIEWED < COMPUTATIONAL < SOURCE < FORMAL < GIVEN, incremental least-fixed-point
  establishment, local route failure with FailedAttempt nodes, refutation only with ≥ COMPUTATIONAL evidence,
  revision → STALE routes → NEEDS_REVERIFICATION, cycle rejection, de-duplication, signature-checked cross-research
  reuse, content-addressed snapshots (D-015).
- `engine/research-graph.ts`: the run is recorded into the graph (plan decomposition, candidates as routes, review →
  step evidence or failed route, counterexample → refutation, Lean → FORMAL). v1 decisions unchanged (mock eval
  identical to the baseline). `GET /api/v1/research/:id/hypergraph`.
- `memory/hypergraph-migrate.ts`: lossless migration of v1 proof graphs.

## Phase 2b result (2026-12-01)
- `engine/scheduler.ts`: actions enumerated from the hypergraph (repair the failed route; review an unreviewed
  alternative route), scored with the logged terms P, I, V, R, D, C, K (weights `w0-2026-12-01`, no model confidence);
  policies `v1-linear` (baseline) and `best-first`.
- `engine/branches.ts`: branches with priority, ResearchBranch nodes, branch expansion budget (`maxBranches`) and
  per-branch action budget (`maxActionsPerBranch`) charged and enforced by the kernel.
- Engine: under `searchPolicy: best-first`, a failed review lets the scheduler switch to another solver's candidate
  on a new branch instead of repairing (decision + all terms + a snapshot logged); default stays `v1-linear`.
- Local repair / rollback: `revise` re-verifies only dependents (`dependents`, incremental recompute); `rollback` to a
  snapshot (content hash checked), exposed as `POST /research/:id/hypergraph/rollback`, ledgered, refused while running.
- Dynamic research plan: the planner's decomposition is a graph route that later candidates share sub-goals with;
  re-planning during a run is left to Phase 3 (needs lemma-level proving actions).

Evidence so far: on a scripted two-solver run where the first candidate fails review, `best-first` reaches the same
result with one model call fewer than `v1-linear` (test). On the mock benchmark suite the policies are identical
because no adversarial review fails there (0 of 15) — the suite cannot measure this; a real-model comparison is needed.

## Next (Phase 3 — Research Intelligence)
Lemma-level actions on the graph (prove / review / formalize one open premise), multi-strategy proof search and
counterexample search as scheduler actions, adaptive model routing from recorded outcomes, knowledge base and context
engine over the graph. Benchmark: a mock suite with failing reviews (built from recorded real failures, not tuned to
the policy) and the real-model baseline on the user's Mac (D-002).
