# MathLab evaluation harness (spec §25)

Measures what a change to the harness does, on a fixed problem set, with a **hard budget**.

```bash
npm run mathlab:eval -- --config C --suite smoke                # mock models (default, offline, CI)
npm run mathlab:eval -- --config A --suite lean --compare latest
npm run mathlab:eval -- --real --config A --suite smoke --max-calls 3          # prints the estimate, calls nothing
npm run mathlab:eval -- --real --config A --suite smoke --max-calls 3 --yes    # real run on your Settings roster
```

## Problem bank (`problems.json`)

Format `mathlab-eval-problems/v1`. Each problem: `id`, `difficulty` (`intro` / `medium` / `lean`), `statement`
(natural language), optional `leanStatement` (must start with `theorem mathlab_main`), and `acceptance`:
`{ "kind": "answer", "answer": "23", "match": "integer" | "exact" | "set" }` or `{ "kind": "lean" }` (pass = the
Lean kernel accepts a proof of the locked statement, with only the trusted axioms). `reference` is used only by the
offline mock models and is never shown to a real model.

15 problems, written for this harness (no text copied from miniF2F, AoPS or contest collections):
5 intro, 5 competition-style medium, 5 with a core-Lean statement. Suites: `smoke` (3), `intro`, `medium`, `lean`, `full`.

## Configurations

| | what runs | pass criterion |
|---|---|---|
| **A** | one model, one direct answer per problem (Lean problems: one Lean check) | answer match / Lean pass |
| **B** | A + Lean feedback loop (`--lean-attempts`, default 3); a failure is fed back as a short summary, not the raw log. Answer problems behave exactly like A. | answer match / Lean pass |
| **C** | the full research harness (`ResearchEngine`) | Lean problems: kernel-checked; answer problems: the accepted candidate states the answer **and** the research got through final review |

C options: `--solvers N` (solver slots used, default 1), ablations `--no-literature`, `--no-adversarial-review`,
`--max-calls-per-problem N` (default 40). Ablations are honoured only inside the harness (`MATHLAB_EVAL=1`); a normal
research ignores them. For Lean problems C uses the suite's statement as the locked statement (no formalization call).

## Metrics and output

Per problem: pass (true/false, or `—` when undecidable, e.g. Lean not installed), status, model calls, tokens, API cost,
wall time, human interventions (times the run stopped for a person: handoff, sign-in, limit; reaching the final
approval is not counted), final research state (C).

Output: `~/.mathlab/eval/<runId>/results.json` and `summary.md` (`--out DIR` to change). `--compare latest` compares
with the newest earlier run of the same suite, config and mock/real mode; `--compare FILE` with a given results.json.

## Budget (hard)

`--max-calls` (required for `--real`), `--max-tokens`, `--max-minutes` (default 60) apply to the whole run. A call is
refused **before it starts** when `calls + in-flight ≥ max-calls`, or when the token/time limit is already reached;
from then on no further problem is started (they are reported as `NOT_RUN_BUDGET`). The token limit can be overshot by
at most the calls already in flight (tokens are known only after a call). Manual handoff / email providers (Muse) are
not counted: MathLab does not spend model quota for them, but they stop the run for a human, which is counted.

A real run prints an upper estimate of model calls first and does nothing without `--max-calls` and `--yes`; it is
refused when `MATHLAB_TEST=1`. Real runs use the roster in Settings (subscription mode: paid API slots are refused).

## Mock mode

The mock models are a deterministic, deliberately imperfect oracle (wrong on `med-04`/`med-05`; `lean-02`/`lean-04`
fail on the first Lean attempt), so A/B/C produce different numbers. Mock numbers measure the harness's plumbing,
never a model. Without Lean installed, Lean problems are reported as undecided (`LEAN_UNAVAILABLE`).
