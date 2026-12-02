# Competitive research (Phase 0)

Date: 2026-12-01. Method: web search for primary sources (papers, official repositories, official blogs); licenses read
from each repository's `LICENSE` file on GitHub (`raw.githubusercontent.com/<repo>/HEAD/LICENSE`) on 2026-12-01.
Nothing here is based on access to closed systems' internals. "Not verified" means exactly that.

**Rules for using this file.** A capability is stated only as the source states it, with the source's own conditions
(compute budget, human involvement, benchmark version). Numbers from different papers are not comparable unless the
benchmark version, budget and success criterion match. No row here is evidence that MathLab matches or beats anything.

## Summary table

| System | Kind | Primary source | Code / license (checked 2026-12-01) | Usable by MathLab |
|---|---|---|---|---|
| The AI Scientist-v2 (Sakana AI) | end-to-end ML research agent, agentic tree search | arXiv:2504.08066 | `SakanaAI/AI-Scientist-v2`, *The AI Scientist Source Code License v1.0* (based on a Responsible AI license — not MIT/Apache) | ideas only; no code reuse without a separate license review |
| AlphaProof (Google DeepMind) | RL prover in Lean | Nature (2025), doi:10.1038/s41586-025-09833-y | closed | ideas only |
| Aletheia (Google DeepMind) | natural-language math research agent (generate / verify / revise) | arXiv:2602.10177 | `google-deepmind/superhuman` (Apache-2.0); the agent runs on Gemini Deep Think (closed) | ideas; Apache-2.0 material in that repo is reusable with notice |
| Aristotle (Harmonic) | Lean proof search + informal lemma pipeline + geometry solver | arXiv:2510.01346 | closed (product) | ideas only |
| Gauss (Math, Inc.) | autoformalization agent | math.inc blog; `math-inc/strongpnt` | Gauss closed; repo of outputs public | ideas only |
| OpenGauss (Math, Inc.) | Lean workflow orchestrator around `lean4-skills` | `math-inc/OpenGauss` | **no LICENSE file found at repo root** → not reusable until verified | ideas only |
| Numina-Lean-Agent | general coding agent (Claude Code) + Lean MCP tools | arXiv:2601.14027 (ICML 2026, PMLR v306) | `project-numina/numina-lean-agent`: **no LICENSE file found at repo root** | ideas only until verified |
| LeanDojo / ReProver | Lean data extraction + gym, retrieval-augmented prover | arXiv:2306.15626 (NeurIPS 2023) | MIT (`lean-dojo/LeanDojo`, `lean-dojo/ReProver`) | reusable as a dependency/tool with notice |
| LeanAgent | lifelong learning on Lean repos | arXiv:2410.06209 | `lean-dojo/LeanAgent`: **no LICENSE file found** | ideas only until verified |
| OpenProver | planner–worker–verifier ATP with Lean 4 | arXiv:2607.09217 | `kripner/OpenProver`, MIT-style permission notice © 2026 Matěj Kripner | reusable with notice |
| OProver (M-A-P) | trained agentic prover, retrieval of verified proofs + compiler feedback | arXiv:2605.17283 | Apache-2.0 (`multimodal-art-projection/OProver`) | reusable with notice (weights: check model card separately) |
| AIProver | autoformalization with certificate-driven evolving harness | arXiv:2610.05367 | not checked (no repository identified) | ideas only |
| Harness² (Google Research) | recursive harness optimisation (propose / probe / compose) | `google-research/harness2` README (arXiv id 2610.14224 seen only in secondary sources — verify) | Apache-2.0 | reusable with notice |
| MechMath Agent Team (MMAT) | control / execution / augmentation "harness architecture" for math research | arXiv:2607.04394 | not checked | ideas only |
| Open Math Harness (Open Math OS) | Rust capability-microkernel runtime: agents on open models, "Ultramath" parallel exploration, Lean-checked proof-search tree, project memory | `openmathmodel/open-math-harness` README (read 2026-12-01) | Apache-2.0 (LICENSE read 2026-12-01); full runtime needs the Open Math OS deployment (Linux + bubblewrap) | ideas + Apache-2.0 code with notice; not runnable standalone on macOS |
| Lean tooling: `lean-lsp-mcp`, `lean4-skills` | Lean LSP over MCP; Lean workflow skills | GitHub | MIT / MIT | reusable with notice |
| Mathlib 4 | Lean library | GitHub | Apache-2.0 | already used (pinned v4.36.0) |
| Benchmarks: miniF2F (Lean 4 port), ProofNet, PutnamBench, formal-conjectures | evaluation sets | GitHub | miniF2F-lean4 (`yangky11`): MIT · ProofNet: MIT · formal-conjectures: Apache-2.0 · PutnamBench, `openai/miniF2F`: **no LICENSE file found at root** | MIT/Apache sets usable with attribution; others blocked until verified |
| Claude Code, Codex, OpenHands, LangGraph, AutoGen, DSPy | general agent runtimes | vendor docs / repos | already audited for the v1 base choice (`BASE_PROJECT_AUDIT.md`) | patterns only; MathLab calls the official CLIs as external processes |

## Per system

### The AI Scientist-v2 (Sakana AI)
- **Source.** Yamada et al., arXiv:2504.08066 (2025); code `github.com/SakanaAI/AI-Scientist-v2`.
- **Core technique.** End-to-end hypothesis → experiment → analysis → paper loop; a *progressive agentic tree search*
  run by an experiment-manager agent (best-first tree search, configured in `bfts_config.yaml`); VLM feedback on figures.
- **Reported capability.** One of three fully AI-generated papers passed peer review at an ICLR 2025 *workshop*.
- **Limits stated by the authors.** Verifying AI output is time-intensive; weak at genuinely novel, high-impact
  hypotheses. Domain is ML experiments, not proofs.
- **Borrow.** Tree-structured branch management with a manager; explicit search configuration; reviewer as a component.
- **Not reusable.** Code is under a custom responsible-AI license → MathLab writes its own implementation.
- **MathLab design.** Branch Manager + Best-First / Beam strategies over the research hypergraph (Phase 2–3).
- **Fair comparison.** Not directly comparable (different domain). Compare the *search policy* only via ablation inside MathLab.

### AlphaProof (Google DeepMind)
- **Source.** Hubert et al., "Olympiad-level formal mathematical reasoning with reinforcement learning", Nature (2025).
- **Core technique.** RL in Lean; ~80 million auto-formalised statements for training; test-time RL (TTRL).
- **Reported capability.** With AlphaGeometry 2, 4/6 IMO 2024 problems (silver-medal level), problems manually
  formalised first. Nature Table 1 reports miniF2F-test 96.3%→99.6% and PutnamBench 27.9%→56.1% as compute rises from
  2 TPU-minutes to 500 TPU-days per problem.
- **Limits.** Closed; enormous compute; inputs were manually formalised.
- **Borrow.** Generate candidate answers then prove *or disprove* them in Lean; compute-vs-success curves as the
  honest way to report results.
- **Fair comparison.** Impossible at equal compute. Report MathLab's own budget curve on the same public benchmark split.

### Aletheia (Google DeepMind)
- **Source.** Feng et al., "Towards Autonomous Mathematics Research", arXiv:2602.10177; `google-deepmind/superhuman/aletheia`.
- **Core technique.** Natural-language generate → verify → revise loop on Gemini Deep Think; inference-time scaling;
  literature search and tools; self-filtering for reliability.
- **Reported capability.** Publication-grade papers (one without human intervention); semi-autonomous evaluation on
  700 Erdős problems with four resolved (AI grading plus human experts).
- **Limits.** Natural-language verification (no kernel guarantee); closed base model.
- **Borrow.** Reliability first (abstain rather than claim); explicit verifier role; research-level evaluation with experts.
- **MathLab design.** Layered verification with evidence labels; abstention is a first-class outcome.

### Aristotle (Harmonic)
- **Source.** The Harmonic Team, arXiv:2510.01346 (2025).
- **Core technique.** Lean proof search (hypertree over proof states) + informal pipeline that writes an informal proof,
  splits it into lemmas, formalises them, repairs with Lean feedback and revises unproved lemmas; a geometry solver.
- **Reported capability.** Formal solutions to five of six IMO 2025 problems (gold-medal-equivalent).
- **Borrow.** Lemma decomposition with iterative revision of the *unproved* lemmas only — directly applicable to
  MathLab's AND/OR hypergraph and verified-prefix reuse.

### Gauss and OpenGauss (Math, Inc.)
- **Source.** Math, Inc. announcement and `math-inc/strongpnt` (strong PNT in Lean, ~25k lines, ~3 weeks, with human
  scaffolding of key lemmas); later sphere-packing formalisation (Math, Inc., 2026).
- **OpenGauss.** A project-scoped Lean workflow orchestrator; proving/formalisation behaviour comes from
  `cameronfreer/lean4-skills` (MIT). OpenGauss itself: no LICENSE file found → treat as not reusable.
- **Borrow.** Blueprint-driven formalisation at project scale; session recovery; swarm tracking.
- **Open question raised by the community (Lean Zulip).** How statement faithfulness to the blueprint is ensured — the
  same problem MathLab's Semantic Verification Firewall must address.

### Numina-Lean-Agent
- **Source.** Liu et al., arXiv:2601.14027; ICML 2026.
- **Core technique.** A general coding agent (Claude Code) + `Numina-Lean-MCP` (Lean-LSP-MCP, LeanDex semantic search,
  an informal prover with generator/verifier).
- **Reported capability.** Putnam 2025 12/12 with Claude Opus 4.5; Brascamp–Lieb formalisation with mathematicians.
- **Borrow.** Tools-over-protocol instead of bespoke models; LSP-level Lean interaction; semantic premise search.
- **MathLab design.** Lean LSP / proof-state extraction behind MathLab's Tool Runtime (Phase 4), using MIT
  `lean-lsp-mcp` as an external tool if adopted.

### LeanDojo / ReProver / LeanAgent
- **Source.** Yang et al., arXiv:2306.15626 (NeurIPS 2023); Kumarappan et al., arXiv:2410.06209.
- **Core technique.** Programmatic Lean interaction and premise extraction; retrieval-augmented tactic generation;
  lifelong learning with curriculum and a dynamic knowledge database.
- **Borrow.** Premise selection; accessible-premise filtering; curriculum by difficulty; stability/backward-transfer metrics.
- **Reuse.** LeanDojo/ReProver are MIT. LeanAgent: no license file found.

### OpenProver, OProver, AIProver, MMAT
- **OpenProver** (arXiv:2607.09217): planner–worker–verifier, extends the Aletheia design with Lean 4; evaluated on
  ProofNet against a simple chain-of-thought baseline. MIT-style.
- **OProver** (arXiv:2605.17283): failed attempts revised with retrieved compiler-verified proofs and Lean feedback;
  verified proofs indexed into a retrieval memory between training iterations. Apache-2.0.
- **AIProver** (arXiv:2610.05367): verifiers return *certificates* (type correctness, completeness, semantic
  correctness) that drive both RL and an evolutionary search over the harness control flow (budget hooks, search
  gates, verification hook with ≤3 repairs).
- **MMAT** (arXiv:2607.04394): control / execution / augmentation planes; dynamic rerouting with independent
  verification of sub-results to stop error propagation.
- **Borrow.** Verified-proof retrieval memory (OProver); certificates as the optimisation signal and hooks as budget
  enforcement (AIProver); plane separation (MMAT) — all map to MathLab Phase 3–5.

### Open Math Harness (Open Math OS)
- **Source.** `github.com/openmathmodel/open-math-harness` README; Apache-2.0. First generation "Nucleus", Rust.
- **Core technique.** Capability-based microkernel: every agent is a confined process holding only granted
  capabilities; model output, tool results and repository content are untrusted and cannot approve actions or decide
  verification. *Ultramath*: several agents register directions (model-based duplicate check), share lemmas /
  counterexamples / failed approaches on a common board, a coordinator reviews reports. *Proof search*: a tree of saved
  candidate workspaces for a fixed Lean statement, an exploration policy picks branches, workers run in parallel; a
  proof counts only if it verifies against the original statement. Per-project memory consolidated into `MEMORY.md`
  with citation history.
- **Limits stated.** The full runtime depends on the Open Math OS deployment; Linux only (bubblewrap); no standalone
  local setup yet.
- **Borrow.** Capabilities as the permission model (MathLab Phase 7 security); shared board of lemmas/counterexamples/
  failed directions across branches (= MathLab negative knowledge, direction B); direction dedup before exploring;
  verification "against the original statement" only (MathLab already enforces the statement lock).
- **Fair comparison.** Not runnable on the user's macOS; compare designs, not numbers.

### Harness² (Google Research)
- **Source.** `google-research/harness2` README (Apache-2.0); paper "Harness²: Recursive Agent Harnessing for an Open World" (arXiv id not yet verified from a primary source).
- **Core technique.** Propose harness edits → probe candidates on the same task → compose; keeps model weights fixed.
- **Caution for MathLab.** Harness² works without ground-truth verifiers; MathLab must *not* let the optimiser touch
  verifiers, safety policy or budgets (Master Directive §16). MathLab's Strategy Evolution uses held-out evaluation
  sets with real verification only.

## What this means for MathLab 2.0

1. The strongest public systems separate **search** (tree/hypertree over proof states or lemmas) from **verification**
   (Lean kernel or an explicit verifier) and report compute budgets. MathLab 1.0 has verification but a fixed linear
   pipeline — the gap to close first is the research hypergraph + search (Phase 2–3).
2. Open, licence-clean building blocks exist for Lean interaction (LeanDojo, lean-lsp-mcp) and evaluation
   (miniF2F-lean4, ProofNet, formal-conjectures). PutnamBench and `openai/miniF2F` need a licence check first.
3. Fair comparison against closed systems is only possible on the same public split with reported budgets; MathLab will
   publish budget curves, never a single "beats X" number.

## Open items
- Verify licences where no LICENSE file was found (LeanAgent, numina-lean-agent, OpenGauss, PutnamBench, openai/miniF2F).
- Read the full Harness², AIProver and OProver papers before implementing anything inspired by them (Phase 5).

## Sources
- AI Scientist-v2: https://arxiv.org/abs/2504.08066 · https://github.com/SakanaAI/AI-Scientist-v2
- AlphaProof: https://doi.org/10.1038/s41586-025-09833-y · https://deepmind.google/blog/ai-solves-imo-problems-at-silver-medal-level/
- Aletheia: https://arxiv.org/abs/2602.10177 · https://github.com/google-deepmind/superhuman
- Aristotle: https://arxiv.org/abs/2510.01346
- Gauss: https://math-inc.github.io/strongpnt · Lean Zulip discussion archive (Machine Learning for Theorem Proving › Math, Inc, and Gauss)
- OpenGauss: https://github.com/math-inc/OpenGauss
- Numina-Lean-Agent: https://arxiv.org/abs/2601.14027 · https://proceedings.mlr.press/v306/liu26gp.html
- LeanDojo: https://arxiv.org/abs/2306.15626 · LeanAgent: https://arxiv.org/abs/2410.06209
- OpenProver: https://arxiv.org/abs/2607.09217 · OProver: https://arxiv.org/abs/2605.17283 · AIProver: https://arxiv.org/abs/2610.05367
- MMAT: https://arxiv.org/abs/2607.04394 · Harness²: https://github.com/google-research/harness2
