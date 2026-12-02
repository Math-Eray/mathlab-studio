# Data contamination report (seed v1)

MathLab evaluation sets: `eval/problems.json` (dev/validation) and `eval/datasets/minif2f-lean4.json`. Seed items were compared against both (token-set Jaccard ≥ 0.5 with ≥ 5 shared tokens, or a named evaluation problem) and against benchmark names (miniF2F, IMO-ProofBench, FirstProofBench, ProofNet, PutnamBench, AIME, AMC, LeanDojo Benchmark).

- Quarantined (not imported): 0

## Excluded at source

- continual-graph-memory: problems/ (IMO-ProofBench, FirstProofBench, Erdős, ADE) and experiment answers — benchmark problems, answers and proof traces — excluded for benchmark isolation
- danus: examples/project/fact_graph (2 facts) — hand-authored illustrative sample, explicitly not verifier-accepted; also overlaps MathLab eval problem intro-01 (sum of the first n integers)
- leandojo: LeanDojo Benchmark / Benchmark 4 (Zenodo) — evaluation datasets — not downloaded, excluded for benchmark isolation

## Clean evaluation profile

Benchmark runs use the `clean-eval` memory profile: they see only experience MathLab distilled from its own studies, never seed or other imported knowledge. Mathlib itself is the source of LeanDojo Benchmark 4; seed Mathlib entries are therefore treated as benchmark-adjacent and are invisible to evaluation runs.
