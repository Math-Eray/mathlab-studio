# Research algorithms

Status of every entry: **proposed, not implemented, not validated.** Each needs (1) a related-work survey, (2) a
formal problem statement, (3) an implementation behind the kernel's `SearchPolicy`/`Router`/`Verifier` interfaces,
(4) a comparison against the v1 linear policy and simple baselines on the same suite, budget and success criterion,
(5) ablations. Results go to `BENCHMARK_REPORT.md`; nothing is called original before step 1 is done.

| ID | Candidate (Directive §24) | Measurable hypothesis | First experiment | Related work to check first |
|---|---|---|---|---|
| A | Verification-guided hypergraph search | at equal budget, more *verified* targets than best-first without verification signals | AND/OR search with Lean/SymPy outcomes as node values vs plain best-first, on the Lean suite | Aristotle hypertree search, HTPS, AlphaProof |
| B | Negative mathematical knowledge | fewer repeated failures without lowering solve rate (no wrong pruning) | failure memory used for pruning vs not; measure repeated-failure rate and false prunes | OProver repair memory, LeanAgent | — Phase 3a implements the mechanism (`strategies.ts`: exclude failures here, deprioritise failures elsewhere); not yet measured |
| C | Evidence-calibrated routing | better verified-results-per-call than static routing | contextual bandit on verification outcomes vs static roster vs escalate | routing/bandit literature, Harness² | — Phase 3b implements calibrated + Thompson routing (`routing.ts`); only a synthetic simulation so far (static 70 / calibrated 113 / Thompson 107 of 200); real-model measurement pending |
| D | Semantic-constrained proof discovery | fewer accepted-but-misaligned proofs (false acceptance) at equal solve rate | firewall checks inside the search loop vs only at the end; injected-assumption suite | AIProver semantic certificates, FormalEvolve |
| E | Budget-constrained strategy evolution | positive held-out gain under a fixed budget, verifiers untouched | (1+1) evolution over policy weights with held-out test | Harness², AIProver HarnessEvolve |
| F | Cross-problem verified lemma reuse | time-to-first-verified-result drops on related problems without unsound reuse | lemma bank with signature matching vs none | LeanAgent, OProver |

Initial scoring function (ARCHITECTURE_V2 §5): `Score(a|G) = w1·P + w2·I + w3·V + w4·R + w5·D − w6·C − w7·K` —
a starting point to log and evaluate, not a validated algorithm.
