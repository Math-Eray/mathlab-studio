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
| 3 Research intelligence | search policies, counterexample search, routing baselines, knowledge banks, context engine | each policy evaluated against the v1 linear policy on the same suite & budget; integrity check of compacted context (test) | **3a DONE** 2026-12-01 (context engine, lemma-level local repair with multi-strategy proof search and counterexample hunting, strategy memory); **3b DONE** 2026-12-01 (routing: static / rule-based / calibrated / Thompson from verification outcomes; knowledge banks with tiers, search, export, revoke, delete) |
| 4 Mathematical trust | Lean proof state/LSP, semantic firewall, verification layers, evidence ledger, packages | injected-assumption / weakened-statement suites detected (tests + benchmark); ledger traceability claim → certificate (test) | **DONE** 2026-12-01 (4a firewall gates, evidence labels, evidence ledger, verify-package; 4b statement-context guard, blind back-translation, independent formalization + Lean equivalence, certificates). Lean-dependent parts verified only where Lean is installed (user's Mac) |
| 5 Benchmark & evolution | Arena with public sets, statistics, v1 vs v2, ablations, strategy release process | reports with repeated trials and intervals; held-out test set never used for tuning | **DONE (infrastructure)** 2026-12-01: arena (miniF2F + own sets, splits, held-out lock), strict metrics + intervals + paired tests, verifier trust suite, strategy release process. **Real-model results pending** (user's Mac, D-002) |
| 6 Product | workspace UI on real data, packaging, docs, demo | UI shows only backend data (tests); real user flow run on macOS | **6a DONE** 2026-12-01 (hypergraph, evidence, observatory, knowledge bank, arena, strategy lab pages; research modes; demo; UI smoke test in a real browser). Packaging re-verified only on macOS by the user; Windows/Linux not claimed |
| 7 Final audit | performance, security, correctness, licences, reproducibility | all MASTER directive §27 items marked DONE/PARTIAL/BLOCKED with evidence | **DONE** 2026-12-01 (FINAL_AUDIT.md): 12 DONE, 5 PARTIAL, 2 TODO, #10 split (mechanics DONE, effectiveness TODO) — the open ones need real-model runs on the user's Mac |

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

## Phase 3a result (2026-12-01)
- `context/math-context.ts`: context for one hypergraph node — protected statement/target/definitions/hypotheses/issues
  (never truncated; `ContextOverflow` asks the caller to split), established premises with evidence level, failed
  attempts and refuted premises as negative knowledge, undefined-symbol tracking, integrity check after packing.
- `engine/strategies.ts`: strategy memory (outcomes from review verdicts / confirmed computations only); exclude what
  failed here, only deprioritise what failed elsewhere (no wrong pruning), Beta(1+s,1+f) ranking per domain;
  counterexample search first when the referee suggests the statement is false.
- Engine (`best-first` only): when every substantive objection points at lemmas of the candidate, the scheduler offers
  `PROVE_PREMISE` (local repair): new states `LEMMA_PROVING` → `LEMMA_REVIEW`, one strategy per attempt, counterexample
  hunts confirmed in the sandbox refute the *lemma* (never the theorem), "no counterexample" is an Experiment node
  without evidence; after `maxLemmaAttempts` it falls back to the full repair and is not offered again; on success the
  lemma proofs are merged into a new candidate (no model call) carried by the local-repair route.
- Measured on one scripted scenario (same objection, same 2 calls): repair-phase context 477 tokens (local) vs 1,760
  (full repair + full re-review), −73 %. Toy-sized candidate; the ratio depends on candidate size. Not yet measured
  on a benchmark (no failing reviews on the mock suite; real models needed, D-002).
- Found: S-8 — the v1 review path can accept a candidate that uses a refuted lemma; the graph does not establish it.

## Phase 3b result (2026-12-01)
- `engine/routing.ts`: outcomes per (provider, model, task, domain) from verification only — review verdicts of
  candidates and lemma proofs, Lean results that are the model's fault, schema-invalid answers. Policies `static`
  (v1, default), `rule-based` (domain → slots), `calibrated` (Beta posterior mean, domain then task scope), `thompson`
  (seeded, reproducible). Candidates are the user's configured slots; paid API slots are never routed to in
  subscription or hybrid mode; usage limits still block (routing is not a fallback). Used for the escalate solver
  choice and the lemma prover; every decision logged.
- `memory/knowledge-banks.ts` + `/api/v1/knowledge/*`: theorem and lemma banks (tier `verified` = FORMAL/SOURCE only,
  `reviewed` otherwise), strategy, failure and frontier memory; hybrid search (exact canonical match, then lexical);
  export; revoke/unrevoke (revoked statements are never reused); delete strategy outcomes and v1 knowledge rows.
- Measured, SYNTHETIC two-arm problem (p = 0.3 for the first slot, 0.6 for the second; 200 rounds; same coin
  sequence): verified outcomes static 70, calibrated 113, Thompson 107. This shows the routing mechanics work; it says
  nothing about real models. On the mock suite all outcomes are verified, so routing cannot differ there.

## Phase 4 result (2026-12-01)
- 4a `engine/firewall.ts`: a referee PASS on a PROVED candidate is accepted only if the graph agrees (no refuted or
  superseded premise, no circular structure) — otherwise mechanical MAJOR issues send it to repair (closes S-8); before
  the manuscript of a PROVED claim, version 1 of the original main statement must be established in the graph, else the
  research stops for a person (eval-only ablation without review records the gate as skipped).
- 4a `export/evidence.ts`: evidence labels per claim (FORMALLY_VERIFIED, EXACTLY_COMPUTED, AI_REVIEWED, HUMAN_REVIEWED,
  EMPIRICALLY_SUPPORTED, PARTIAL_RESULT, UNVERIFIED, REFUTED, KNOWN_RESULT, STAGNATED) computed live from the graph, each
  with its meaning and qualifiers; the evidence ledger traces problem → statement → routes/lemmas → candidates → reviews
  → verification, with models, tool versions, budget usage, strategy versions, hashed records and a root hash;
  `evidence-ledger.json` in every package; `GET /research/:id/evidence`; `mathlab verify-package <dir>`.
- 4b `tools/lean.ts` statement-context guard (hidden `variable`, `autoImplicit`, pre-statement `instance`/`attribute`,
  definition substitution); `formalAlignment: ai-reverse` (default) adds a blind back-translation by another provider;
  `independentFormalization` (opt-in) with a Lean-checked equivalence (`tools/lean-equivalence.ts`) or an AI
  cross-check; the alignment basis (AI judgement vs a person) is recorded and shown; verification certificates.

Not covered (honestly): Lean proof-state extraction / goal tracking via the Lean server, lemma-level formalization,
counterexample-based alignment, SageMath/PARI/GAP plugins — candidates for Phase 6/7.

## Phase 5 result (2026-12-01)
- Datasets: miniF2F Lean 4 port (488 problems, MIT, pinned commit, licence kept) imported with a deterministic split:
  upstream test → held-out `test` (244), upstream valid → `dev` (132) / `validation` (112). MathLab's own 15 problems
  split into `dev` (7) / `validation` (8). Held-out problems are refused unless `--final-test`, and every final run is
  logged (`~/.mathlab/eval/heldout-log.jsonl`); the strategy runner can never use them.
- Metrics: strict solve rate over ALL problems (not run, undecided, budget-stopped and errors are unsolved) with Wilson
  95 % intervals; formal verification rate; calls / tokens / cost per solved problem; time to first solved problem;
  `--repeats N` (pooled rate); `--paired a b` (McNemar exact + seeded paired bootstrap).
- Verifier trust suite (`--config T`): 29 labelled Lean files (24 attacks, 5 honest). Without Lean: 0 of 22 decidable
  attacks accepted (95 % CI 0–14.9 %); honest proofs and 2 kernel-level attacks need Lean (user's Mac).
- Strategy release (`src/evolution/release.ts`, `mathlab strategy …`): tunable vs protected parameters, one-knob
  candidates, dev screening → validation evaluation → gates (no false acceptance, no lost problem, cost, improvement)
  → report → human approval (never for mock evaluations) → production version → rollback. A released strategy gives
  defaults to new studies (request > strategy > Settings).
- `scripts/arena.sh <suite> <max-calls> --yes`: the baseline matrix A / B / C1 (MathLab 1.0 policy) / C2 (2.0 policy)
  with paired reports, for real models on the user's Mac.

Not done: real-model numbers (all comparisons so far are mock or scripted), ProofNet / formal-conjectures import,
offline policy evaluation and other optimisers (start simple, Directive §16), recovery-rate and citation-validity
metrics from real runs.

## Phase 6 result (2026-12-01)
- New study tabs: Hypergraph (AND/OR routes, failed paths, evidence levels, KaTeX, dependency highlighting, replay
  slider, snapshots + rollback), Evidence (labels with meanings, trace, models, tool versions, budget, integrity),
  Observatory (action ledger, decisions with score terms, live output; no hidden-reasoning claims).
- New pages: Knowledge bank (tiers, search, export, revoke/restore), Benchmark arena (strict solve rates with
  intervals, paired comparison, trust suite), Strategy lab (gates, reports, approval by name, rollback).
- Research modes as presets of one kernel (`src/modes.ts`, `GET /modes`): Quick Solve, Deep Solve, Formal Proof;
  the other §23 modes are listed as not implemented with the reason.
- Backend: `/research/:id/actions`, `/research/:id/decisions`, `/arena/*` (run ids only, no paths), `/strategies*`.
- Demo: `scripts/demo.sh` (separate `~/.mathlab-demo`, mock-labelled, port 4748). UI smoke test
  `packages/mathlab-web/scripts/ui-smoke.py` (real Chrome + real server): 14/14 checks pass.

Not done: Mathematical Notebook, Literature Intelligence and Manuscript Studio redesigns (existing v1 tabs remain),
full keyboard operation audit, very-large-graph performance work, packaging re-check (macOS only, on the user's Mac).

## Phase 7 — Final Scientific and Engineering Audit: DONE 2026-12-01 (FINAL_AUDIT.md)
Audit found and fixed: trivial Lean equivalences (D-025), quadratic hypergraph propagation (D-026), vulnerable
dependencies (S-11). Remaining PARTIAL/TODO criteria need real-model runs on the user's Mac (FINAL_AUDIT §5–6).

## Later (Phase 3 — Research Intelligence, remaining)
Lemma-level actions on the graph (prove / review / formalize one open premise), multi-strategy proof search and
counterexample search as scheduler actions, adaptive model routing from recorded outcomes, knowledge base and context
engine over the graph. Benchmark: a mock suite with failing reviews (built from recorded real failures, not tuned to
the policy) and the real-model baseline on the user's Mac (D-002).
