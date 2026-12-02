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

## Real-model baseline
Approved by the user (D-002). Has to run on the user's Mac, where the CLIs are signed in; always with a hard limit, e.g.
`npm run mathlab:eval -- --real --config A --suite smoke --max-calls 3 --yes`, then config C on `smoke` with
`--max-calls 40`. Not run yet.

## Public benchmarks
Not run yet. Licence status (COMPETITIVE_RESEARCH.md): miniF2F Lean 4 port and ProofNet are MIT, formal-conjectures is
Apache-2.0 — usable in Phase 5; PutnamBench and `openai/miniF2F` need a licence check first.
