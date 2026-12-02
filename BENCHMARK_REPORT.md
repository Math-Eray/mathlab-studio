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

## Real-model baseline
**BLOCKED** (DECISION_LOG D-002): requires the user's consent and a hard call limit.

## Public benchmarks
Not run yet. Licence status (COMPETITIVE_RESEARCH.md): miniF2F Lean 4 port and ProofNet are MIT, formal-conjectures is
Apache-2.0 — usable in Phase 5; PutnamBench and `openai/miniF2F` need a licence check first.
