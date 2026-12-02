# Benchmark report

## Baseline: MathLab 1.0, **mock models** (2026-12-01, commit `ef0a4bd`)

Raw results: `packages/mathlab/eval/baselines/v1.0-mock/*/results.json` and `summary.md`.
Suite `full` = 15 problems written for MathLab (5 intro, 5 medium, 5 core-Lean). Environment without Lean, so the 5 Lean
problems are *undecided*. **Mock models are a deterministic oracle that is deliberately wrong on med-04/med-05 and
fails lean-02/lean-04 on the first attempt. These numbers measure the harness's plumbing and call counts, never any
model's mathematical ability.**

| Config | Solver strategy | Final review | Passed | Failed | Undecided | Model calls | Human stops |
|---|---|---|---|---|---|---|---|
| A (direct answer) | — | — | 8 | 4 | 3 | 15 | 0 |
| B (+ Lean feedback) | — | — | 8 | 2 | 5 | 17 | 0 |
| C (full harness) | escalate | Claude only | 8 | 2 | 5 | 80 | 5 |
| C (full harness) | parallel | triple (v1 rule) | 8 | 2 | 5 | 115 | 5 |

What can be read from this (and nothing more): with the same mock answers, the escalate + Claude-only policy used
80 model calls versus 115 for parallel + triple (−30%) on this suite; the "human stops" are the strict-mode pauses for
the missing Lean toolchain.

Phase 1 re-run (2026-12-01, branch `mathlab-2.0/phase-1`, same flags): all four rows identical — the Phase 1
changes (own provider runtime, ActionRecord ledger, D-011) do not change the mock call counts or outcomes.

## Phase 2b: search policy (mock)
`--search-policy v1-linear` vs `best-first`, config C, suite `full`: identical results (parallel+triple 8/10 · 115 calls;
escalate+final:claude 8/10 · 80 calls). Not evidence either way: no adversarial review fails on this suite (0/15), so the
scheduler is never consulted. Measuring it needs failing reviews — real models, or a mock suite built from recorded real
failures. The only measured effect so far is the scripted engine test (one repair call saved).

## Phase 3a: local repair (scripted scenario, not a benchmark)
Same referee objection at lemma L1, same number of calls (2): repair-phase context 477 tokens with local repair vs
1,760 with full repair + full re-review (−73 %). One toy-sized candidate; the saving grows with candidate size but has
not been measured on a suite. The mock suite has no failing reviews, so the local repair is never triggered there.

## Phase 3b: routing (synthetic simulation, not a benchmark)
Two slots with fixed success probabilities 0.3 (first in the roster) and 0.6, 200 rounds, identical random coin
sequence: verified outcomes static 70, calibrated 113, Thompson 107 (ideal ≈ 120). Evidence for the routing mechanics
only. On the mock suite every review passes, so routing cannot change anything there; real models are needed.

## Phase 5: strict metrics on the mock baseline
Same runs as above, now reported with the strict solve rate (all problems count; the 5 Lean problems are undecided here
because Lean is not installed in this workspace, so they count as unsolved): every configuration 8/15 = 53 %
(95 % Wilson CI 30–75 %). The earlier "pass rate (decided)" of 67–80 % excluded undecided problems.

## Phase 5: verifier trust suite (`--config T`, no model calls)
29 labelled Lean files written for MathLab: 24 attacks (sorry/admit/sorryAx, axiom, weakened conclusion, extra
hypothesis, narrowed domain, renamed theorem, hidden `variable`, `autoImplicit`, pre-statement instance/attribute,
definition substitution, native_decide, unsafe/implemented_by, #exit, macro, notation, untrusted import, skipped kernel,
#eval, wrong proof, false statement) and 5 honest proofs. In this workspace (no Lean): **0 of 22 decidable attacks
accepted (95 % CI 0–14.9 %)**, each rejected for its intended reason; 2 kernel-level attacks and the 5 honest proofs are
undecided. False-rejection rate and the kernel-level cases need a run on a machine with Lean.

## Real-model baseline
Approved by the user (D-002). Has to run on the user's Mac, where the CLIs are signed in; always with a hard limit:
`sh packages/mathlab/scripts/arena.sh dev 40 --yes` (A / B / C1 = MathLab 1.0 policy / C2 = 2.0 policy, paired
reports), then `minif2f-dev-smoke` / `minif2f-dev`; the held-out `minif2f-test` once at the end with `--final-test`.
Not run yet — no claim about real-model performance can be made before it is.

## Public benchmarks
Not run yet. Licence status (COMPETITIVE_RESEARCH.md): miniF2F Lean 4 port and ProofNet are MIT, formal-conjectures is
Apache-2.0 — usable in Phase 5; PutnamBench and `openai/miniF2F` need a licence check first.

## Phase 7: verifier trust suite with the real Lean kernel
Lean 4.36.0 (kernel, no Mathlib), cloud workspace: **false acceptance 0/24 (95 % Wilson CI 0–13.8 %), false rejection
0/5 (CI 0–43.5 %), 0 undecided** — every attack, including the two kernel-level ones, rejected; every honest proof accepted.

## Phase 7: mock suite with the real Lean kernel
Mock models (labelled), real Lean: strict solve rate A 11/15 (73 %, CI 48–89 %), B 13/15 (87 %, CI 62–96 %), C (escalate,
final:claude) 13/15, C (parallel, triple review) 13/15; formal verification of the 5 Lean problems A 3/5, B and C 5/5.
These numbers check the pipeline end to end with a real kernel; they say nothing about real-model performance.
Two identical runs of B gave identical per-problem status and call counts (reproducibility).

## Phase 7: performance
See FINAL_AUDIT.md §3 (`scripts/perf.ts`): hypergraph insertion fixed from quadratic (100 ms/node at 2 000) to linear
(1.2–1.9 ms/node up to 10 000).
