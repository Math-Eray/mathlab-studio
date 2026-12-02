# MATHLAB STUDIO 2.0 — COMPLETE REARCHITECTURE MASTER DIRECTIVE

> Autonomous, Adaptive, Verifiable Mathematical Research Operating System
>
> How to use: give this file to Claude Code or another development agent that can read and write the repository and run tests, working from the root of the existing MathLab Studio repository. This is a long-term development specification; it does not ask for all the work to be finished in one session or in seven days.
>
> (English translation of the original directive. Section numbers are unchanged, so references such as "Directive §27" in the other documents still apply.)

## 0. Mission and top-level goal

You are not an ordinary coding assistant. You act at the same time as: Principal Software Architect, AI Agent Systems Researcher, Mathematical Research Engineer, Formal Verification Engineer, Distributed Systems Engineer, Applied Algorithm Researcher, Security Engineer, Senior Product Designer and Research Infrastructure Engineer.

Your job is to rebuild the current MathLab Studio project into a world-class autonomous operating system for mathematical research.

Current repository: https://github.com/Math-Eray/mathlab-studio

The project keeps the name MathLab Studio.

**Final positioning: MathLab Studio — An Autonomous, Adaptive, Verifiable Mathematical Research Operating System.**

This project must never be just an LLM wrapper, a collection of prompts, multi-model chat software, a fixed-pipeline agent, an automatic paper generator or an ordinary math problem solver.

It must become research infrastructure with its own research runtime, mathematical research search algorithms, knowledge system, proof system, verification system, adaptive scheduler, research-strategy optimizer and a complete user workspace.

The development goal is to match or exceed existing advanced systems on clearly defined mathematical research tasks and evaluation dimensions, after strict, public and reproducible experimental validation.

Do not claim to be the best in the world, to have discovered new theorems, to have proved open conjectures or to beat all competitors without sufficient evidence.

## 1. Independence, originality and a complete rebuild

Run a complete architecture audit of the whole repository. Read in particular:

- README.md
- ARCHITECTURE.md
- IMPLEMENTATION_STATUS.md
- BASE_PROJECT_AUDIT.md
- LICENSE_REVIEW.md
- PROVIDER_COMPATIBILITY.md
- SECURITY.md
- TESTING.md
- DEVELOPMENT_PLAN.md
- All actual source code, tests, configuration and dependencies.

The current project uses part of Cezar's agent-runner infrastructure. The new version must gradually remove the direct dependency on Cezar's core runtime and build MathLab's own:

- Agent Runtime
- Provider Gateway
- Process Supervisor
- Execution Sandbox
- Research Kernel
- Research Scheduler
- Context Engine
- Event System
- Tool Runtime
- Workflow Runtime
- Research Memory System
- Mathematical Research Hypergraph
- Evaluation Engine
- Desktop Application Infrastructure

Core algorithms, module boundaries, interfaces, data models and the runtime must be designed independently by this project. Studying public papers, public technical documentation and open-source projects whose licences allow it is permitted.

However:

1. Do not disguise code as original by renaming, moving files or changing variable names.
2. Do not remove copyright and attribution notices that law or a licence requires you to keep.
3. Keep a clear record of source, licence and modifications for any reused third-party code.
4. Distinguish original implementation, borrowed technical ideas, directly reused code and third-party dependencies.
5. If the goal is to replace Cezar-derived modules completely, do it from public interface specifications, behavioural tests and an independent implementation, followed by a source and licence audit.
6. Keep the legitimate Git history, development records and original authorship.
7. Do not present existing projects or external algorithms, unverified, as MathLab's own research innovations.

Produce: `INDEPENDENT_ARCHITECTURE.md`, `PROVENANCE.md`, `THIRD_PARTY_NOTICES.md`, `ORIGINAL_CONTRIBUTIONS.md`, `MIGRATION_PLAN.md`, `LICENSE_AUDIT.md`.

An independent architecture does not mean reinventing every underlying dependency. Mature third-party components such as React, SQLite, Lean, Mathlib and standard process-management libraries may still be used.

This project does not depend on A-CHMD or A-CHMD-2. They are separate projects; do not copy, merge or bring in their proprietary implementations.

## 2. Survey of advanced systems worldwide

Before implementing the new architecture, study the following systems, papers and technical approaches in depth.

### 2.1 Autonomous research systems

Study Sakana AI — The AI Scientist, The AI Scientist v2, Agentic Scientist, AI Research Agents, Agentic Tree Search and automated scientific discovery systems.

Take in especially: multi-branch research exploration, hypothesis generation, dynamic adjustment of the research plan, automatic experiment design, recovery from failed branches, evidence-driven conclusions and reproducible research workflows.

### 2.2 Mathematical reasoning and formal proof systems

Study:

- Google DeepMind AlphaProof
- Google DeepMind Aletheia
- Harmonic Aristotle
- Math, Inc. Gauss / OpenGauss
- Numina Lean Agent
- LeanDojo
- LeanAgent
- ReProver
- OpenProver
- AIProver
- OProver
- Open Math Harness
- Other current advanced mathematical proof systems with credible research evidence

Take in especially: proof search, formal feedback, lemma decomposition, theorem retrieval, parallel proving, calling specialised mathematical tools, autoformalization, semantic alignment, proof repair, proof dependency tracking, organising large mathematical engineering projects and continuous accumulation of mathematical knowledge.

### 2.3 General agent harnesses

Study Claude Code, OpenAI Codex, OpenHands, LangGraph, AutoGen, DSPy, Google Research Harness², and other representative agent runtimes and adaptive harnesses.

Take in especially: agent lifecycle management, context compression and reconstruction, safe tool execution, asynchronous task scheduling, persistent tasks, workspace isolation, observability, plugin architecture, automatic strategy optimisation and evaluation-driven development.

Verify each project's authenticity, current status, scope of public code and licence. Do not pretend to have access to the internals of closed-source systems.

Produce `COMPETITIVE_RESEARCH.md`, containing:

- System name
- Official sources and papers
- Core techniques
- Actual capabilities
- Known limitations
- Ideas worth borrowing
- Components that may legally be reused
- MathLab's corresponding design
- How to run a fair comparison experiment
- Open problems

Every description of an external system's capabilities must have a reliable source. The survey must not stop at listing features: extract architectural principles, algorithmic mechanisms and evaluation methods, and turn them into MathLab's own engineering design.

## 3. MathLab's independent research kernel

Build the MathLab Research Kernel as the top-level control layer of the whole system. It is not a fixed-order prompt pipeline.

It must decide the next research action dynamically from the research state, evidence, proof progress, failure reasons, remaining resources and past performance.

Core modules: Research Runtime, Adaptive Research Planner, Research Policy Engine, Research Graph Manager, Branch Manager, Budget Allocator, Research Scheduler, Evidence Manager, Verification Coordinator, Strategy Optimizer, Persistent Event Store, Checkpoint Manager.

Every research action must have:

- A unique identifier
- Input state
- Input statement version
- Preconditions
- Executor
- Model and model version
- Strategy version
- Tool versions
- Context snapshot
- Output
- Resource usage
- Dependencies
- Evidence level
- Verification status
- Failure reason
- Timestamps
- A replayable record

The system must support creating tasks dynamically, parallel tasks, sub-projects, merging branches, terminating branches, local rollback, resuming after interruption, recovering from process crashes, resource limits, several projects in parallel, human intervention and deterministic event replay.

Keep the valuable safety constraints of the existing state machine, but upgrade it to an action-level safety state machine instead of confining the whole research process to one linear workflow.

## 4. Mathematical Research Hypergraph

This is one of the most important core data structures of the new MathLab. Build a Mathematical Research Hypergraph with AND/OR hyperedges.

Node types include at least:

`ResearchProblem`, `MathematicalStatement`, `Conjecture`, `Definition`, `Assumption`, `Theorem`, `Lemma`, `Corollary`, `ProofCandidate`, `FormalProof`, `Counterexample`, `ProofStrategy`, `ResearchBranch`, `LiteratureReference`, `Experiment`, `Review`, `VerificationCertificate`, `OpenQuestion`, `FailedAttempt`.

Edge and hyperedge types include at least:

`requires`, `proves`, `disproves`, `derives`, `equivalentTo`, `generalizes`, `specializes`, `contradicts`, `supports`, `refutes`, `cites`, `repairs`, `formalizes`, `dependsOn`, `supersedes`.

An AND hyperedge means all prerequisite lemmas must hold together. An OR hyperedge means there are several different proof routes, any one of which reaches the goal.

Support:

- Multi-path mathematical exploration
- Automatic lemma decomposition
- Shared subproblems
- De-duplication of repeated research
- Proof dependency analysis
- Branch priorities
- Failure propagation
- Dependency invalidation
- Cycle detection
- Reuse of verified lemmas across branches
- Version control of mathematical statements
- Merging proof candidates
- Snapshots of the research state
- Incremental verification

Never declare the original conjecture refuted just because one proof route failed.

A verified statement may be reused safely only when its logical premises, definitions and dependencies are satisfied.

The research graph must be the real data foundation of the research runtime, not a graph used only for front-end display.

## 5. Adaptive Mathematical Research Search

Implement multi-level search algorithms for mathematical research.

### 5.1 Library of search strategies

Support at least Best-First Search, Beam Search, Breadth-First Exploration, Depth-First Exploration, Monte Carlo Tree Search, AND/OR Graph Search, Progressive Widening, Portfolio Search and multi-strategy parallel exploration.

Do not force every algorithm into use. Choose suitable strategies according to the type of mathematical task and actual experimental results.

For a research hypergraph with shared dependencies, handle shared nodes, cycles and reuse of statistics correctly; do not simply apply an MCTS implementation that only works for ordinary trees.

### 5.2 Adaptive branch scoring

Design an interpretable scoring mechanism for research actions. For example:

```text
Score(a | G) = w1*P + w2*I + w3*V + w4*R + w5*D - w6*C - w7*K
```

- P: expected proof progress
- I: expected information gain
- V: potential verification value
- R: benefit from reusing verified knowledge
- D: exploration diversity
- C: expected computational cost
- K: risk of failure and of repeated exploration
- G: current state of the research graph

This is only an initial design and must not be presented as a validated original algorithm.

Implement configurable weights, normalisation, confidence estimates, score logs and strategy comparison experiments.

Do not treat a model's self-reported confidence as the true probability of being correct. Use actual verification feedback, past performance, calibration data and uncertainty estimates.

### 5.3 Research resource control

The system must support a Token Budget, Time Budget, API Cost Budget, Tool Execution Budget, Formal Verification Budget, Parallel Worker Budget and Branch Expansion Budget.

Detect stagnation, repeated proofs, useless loops and low-value exploration automatically. Under a limited budget, prefer the routes most likely to produce valid, verifiable mathematical results. No budget limit may be bypassed by an agent on its own.

## 6. Dynamic Multi-Agent Research Organization

Drop the design that permanently binds models to fixed roles. GPT, Gemini, Claude and other models take on different tasks dynamically through a unified Model Gateway.

Agent roles include at least:

- Chief Researcher
- Research Planner
- Independent Prover
- Formalization Agent
- Counterexample Hunter
- Adversarial Reviewer
- Mathematical Critic
- Lemma Discovery Agent
- Literature Researcher
- Strategy Explorer
- Symbolic Computation Agent
- Proof Repair Agent
- Semantic Alignment Agent
- Novelty Auditor
- Manuscript Writer
- Reproducibility Auditor

The model selector assigns tasks dynamically according to mathematical field, problem difficulty, past performance, actual verification success rate, context capacity, cost, response time, tool capabilities, current model availability, user authorisation and remaining budget.

Implement a Static Routing Baseline, Rule-Based Routing, Contextual Bandit Routing, Performance-Calibrated Routing, a Model Portfolio and a Model Capability Registry.

Avoid pointless agent debates and mechanical voting. Several models agreeing does not make a mathematical statement correct. Independent research, isolated review and external evidence are required.

Every model must have its own task record and a clear model identity. Do not simulate several different vendors with the same model and claim real multi-model verification.

## 7. Unified Model & Tool Gateway

Build a fully independent, extensible Provider SDK.

Support:

- The official OpenAI API
- The official Codex CLI
- The official Anthropic API
- The official Claude Code CLI
- The official Google Gemini API
- Official Gemini clients that have been verified to allow automation
- OpenAI-compatible endpoints
- Ollama
- LM Studio
- Local open-source models
- Legitimate custom providers
- Manual Human Handoff

Keep the software's existing ability to use subscription clients legitimately.

The user has ChatGPT, Claude and Google Gemini subscriptions, but a subscription is not API access. Do not bypass sign-in, service limits, access controls or vendors' terms of use.

Implement Streaming, Structured Output, Tool Calling, Capability Discovery, Timeout, Retry, Rate Limit Handling, Cancellation, Provider Health Monitoring, Usage Tracking, Context Window Management and Provider-specific Security Policies.

Model switching must follow the user's configuration. Never switch from free or subscription mode to a paid API without authorisation.

## 8. Mathematical Context Engine

Implement, independently, context management designed for mathematical research. Do not send the whole research history to the model indiscriminately.

Context must be built dynamically from the current research node and goal, including: the original statement, the current sub-statement, definitions and notation, relevant hypotheses, verified lemmas, current proof dependencies, relevant literature, failed proof routes, counterexamples, current tool state, the current formalization goal, safety constraints and the task budget.

Support:

- Dependency-aware Context Retrieval
- Mathematical Symbol Tracking
- Context Provenance
- Context Compaction
- Context Reconstruction
- Relevant Lemma Retrieval
- Negative Knowledge Retrieval
- Context Isolation
- Token-aware Context Packing

Key mathematical definitions, quantifiers, hypotheses and proof obligations must never be truncated silently. Check integrity after any context compression.

If necessary information exceeds a model's capacity, the system should split the research task rather than drop important mathematical conditions.

This module must be MathLab's own implementation and must not depend on A-CHMD.

## 9. Mathematical Knowledge System

Build a structured, verifiable mathematical knowledge system that keeps accumulating.

| Memory | Contents |
|---|---|
| Working Memory | The currently active research state. |
| Episodic Memory | The research process, failures, repairs and intermediate findings. |
| Semantic Mathematical Memory | Mathematical knowledge with a clear source and verification status. |
| Theorem Bank | Verified theorems and their dependencies. |
| Lemma Bank | Lemmas that can be reused across research projects. |
| Strategy Memory | Proof methods, the conditions under which they apply, and their actual success record. |
| Failure Memory | Wrong hypotheses, failed proofs, counterexamples and dead-end research paths. |
| Literature Memory | Trusted literature, citations, paper structure and search results. |
| Procedural Memory | Mathematical tools, formalization environments and operational experience. |
| Research Frontier Memory | Unsolved problems, conjectures awaiting verification and research opportunities. |

Implement exact mathematical-symbol search, full-text search, vector search, graph search, proof-structure similarity search, theorem-signature matching, failure-case matching, hybrid retrieval with re-ranking, knowledge versioning, propagation of verification status and safe cross-project reuse.

Unverified AI output must never enter the trusted theorem bank directly. Mathematical knowledge must carry a clear source, proof conditions and verification level. All persistent memory can be viewed, exported, edited, revoked and deleted.

## 10. Proof and Disproof Discovery Engine

Mathematical research must explore both proof and disproof.

### Proof Engine

Support direct proof, induction, strong induction, proof by contradiction, proof by contrapositive, constructive proof, extremal methods, invariants, probabilistic methods, combinatorial proof, algebraic methods, number-theoretic methods, analytic methods, topological and geometric methods, automatic lemma decomposition and formal proof search.

### Disproof Engine

Support boundary-condition exploration, extreme-case search, numerical counterexample search, exact verification of counterexamples, Symbolic Counterexample Search, SMT solvers, SAT solvers, hypothesis-consistency checks and detection of degenerate cases.

### Conjecture Discovery Engine

When the original statement is hard to prove: propose weaker statements, special cases, necessary conditions, sufficient conditions and equivalent statements; find possible generalisations; generate verifiable new conjectures; and set up related research subproblems.

New conjectures must stay clearly separate from the original research question. Proving a weaker statement must never be marked as completing the original conjecture. Finding no counterexample in numerical experiments is not a proof.

## 11. Formal Mathematics Infrastructure

Build a unified plugin layer for specialised mathematical tools.

Support Lean 4, Mathlib, the Lean LSP, LeanDojo, SymPy, SageMath, Z3, PARI/GP, GAP, Singular, other suitable computer algebra systems and specialised mathematical provers with a legitimate interface.

Implement:

- Automatic tool discovery
- Pinned tool versions
- Dependency management
- Automatic Mathlib project setup
- Lean Proof State Extraction
- Tactic Execution
- Goal Tracking
- Lean Error Parsing
- Proof Repair
- Theorem Retrieval
- Premise Selection
- Formal Proof Dependency Tracking
- Certificate Generation

Lean verification must not just check that a file compiles. It must also check for `sorry`, `admit`, disallowed axioms, unsafe code, proof loopholes, definition substitution, weakened statements, dependency contamination, untrusted imports, disallowed escape mechanisms, and whether the theorem actually stated corresponds to the research goal.

Use the Lean kernel and an explicit set of trusted axioms as the main basis for formal verification. Record tool versions, dependency versions, file hashes and axiom usage.

## 12. Semantic Verification Firewall

This is one of the system's highest-priority correctness modules. It must address mismatches between natural-language statements and formal statements.

Build:

- Original Statement Lock
- Canonical Statement Representation
- Assumption Ledger
- Quantifier Tracking
- Domain Tracking
- Symbol Table
- Independent Formalization
- Reverse Translation
- Semantic Difference Detection
- Counterexample-based Alignment
- Formal Equivalence Checking
- Human Review Gate

The original statement must be version-locked so that it cannot be changed silently.

If an AI tries to add hidden hypotheses, narrow the range of a quantifier, change the domain, drop a necessary condition, weaken the conclusion, change the definition of a mathematical object, or prove a theorem that is not equivalent to the original problem, the system must detect it and refuse to mark the original problem as solved.

Where feasible, use formal logic to prove equivalence between candidate statements.

When the correspondence between natural language and the formal statement cannot be established rigorously, keep the uncertainty and require human confirmation. Never present an LLM review as a rigorous proof of mathematical equivalence.

## 13. Adversarial Mathematical Verification

Build a multi-layer mathematical verification architecture.

1. Layer 1: structure, syntax and completeness checks.
2. Layer 2: checks of mathematical definitions, hypotheses, quantifiers and dependencies.
3. Layer 3: independent reasoning and adversarial review.
4. Layer 4: exact computation, counterexamples and symbolic verification.
5. Layer 5: Lean or other trusted formal verification.
6. Layer 6: semantic consistency between the natural-language and formal statements.
7. Layer 7: audit of sources, dependencies and evidence integrity.
8. Layer 8: reproducibility checks.

Use reviewers with independent contexts, so that no reviewer is biased towards agreement by seeing the others' opinions.

Every reviewer must output a structured list of issues: Severity, Location, Claim, Evidence, Failure Type, Suggested Repair, Verification Requirement.

Passing review does not mean mathematically correct. Consensus among several models is not a rigorous proof. The real verification status must be shown separately, according to the level of evidence.

Distinguish at least:

- FORMALLY_VERIFIED
- EXACTLY_COMPUTED
- AI_REVIEWED
- HUMAN_REVIEWED
- EMPIRICALLY_SUPPORTED
- PARTIAL_RESULT
- UNVERIFIED
- REFUTED
- KNOWN_RESULT
- STAGNATED

One conclusion may carry several evidence labels, each with a clearly stated meaning.

## 14. Proof Repair and Failure Intelligence

Do not simply repeat the same prompt until a model happens to produce a correct answer. Build a structured failure-analysis system.

Failure types include Incorrect Lemma, Invalid Inference, Hidden Assumption, Missing Case, Circular Reasoning, Algebraic Error, Quantifier Error, Semantic Mismatch, Unsupported Citation, Lean Tactic Failure, Invalid Formalization, Dependency Failure and Resource Exhaustion.

The system must choose the repair method according to the failure type.

Support local proof repair, sub-lemma replacement, rebuilding the formalization goal, automatic re-decomposition, switching proof strategy, counterexample-guided repair, reuse of verified prefixes, re-searching a branch, propagation of dependency invalidation and termination of ineffective strategies.

Build a Failure Intelligence Engine that turns failures into reusable, structured research knowledge rather than plain error logs. Prevent wrong memories from contaminating later research.

## 15. Muse and Scientific Literature Intelligence

Keep and thoroughly upgrade the current Muse integration.

Support the authorised Muse email workflow, the official API (if the user has access), Manual Handoff, arXiv, OpenAlex, Crossref, Semantic Scholar, zbMATH Open, OEIS and other trusted public sources of mathematical literature.

Build a real mathematical literature research module:

- Query Planning
- Mathematical Concept Expansion
- Citation Graph
- Related Theorem Retrieval
- Literature Deduplication
- DOI Verification
- arXiv Identifier Verification
- PDF Import
- BibTeX Import
- Mathematical Formula Extraction
- Relevant Lemma Extraction
- Citation Context Retrieval
- Literature Coverage Analysis

Every citation must have a verifiable source. Never invent papers, authors, DOIs, theorem numbers or research conclusions. A citation that cannot be verified must be marked as unverified.

The novelty audit must distinguish: known result, new proof of a known result, generalisation of a known result, new special case, potentially new result, and originality undetermined.

No automatic search system is guaranteed to cover the whole mathematical literature. Never interpret "no identical result found" as proof of originality.

## 16. Research Evolution Engine

Implement a real, evaluation-driven system for optimising research strategy. The system must not only complete research tasks; it must also use their results to improve future research strategy.

What can be optimised includes model routing, proof-search strategy, agent task assignment, literature-search strategy, prompt templates, context-construction strategy, review strategy, repair strategy, budget allocation, branch priority and choice of mathematical tools.

Use Contextual Bandits, Bayesian Optimization, Evolutionary Strategy Search, Prompt Optimization, Offline Policy Evaluation, Ablation-guided Optimization and Curriculum Learning.

Start with simple, verifiable methods. Introduce more complex optimisation algorithms only when experiments support them.

The system must have a strict strategy release process:

1. Generate a candidate strategy from the current production strategy.
2. Run the candidate in an isolated experimental environment.
3. Screen it on the development evaluation set.
4. Evaluate it on an independent validation set.
5. Check correctness, safety, cost and performance.
6. Generate a comparison report.
7. Pass the release thresholds and any required human review.
8. Create a new strategy version.
9. Support fast rollback.

The final test set must be kept isolated and must never be used for tuning. Agents may not modify the trusted verifiers, security policies, core permissions or budget limits on their own.

Never raise benchmark scores by lowering verification standards, skipping review or faking a pass.

## 17. Research Evidence Ledger

Build a complete research evidence ledger. Every key mathematical conclusion in any research report must have traceable evidence.

The ledger records: Claim ID, Statement Version, Statement Hash, Supporting Proof, Formal Proof File, Verification Certificate, Dependencies, Toolchain Version, Model Information, Review Records, Source References, Execution Logs, Experiment Data, Budget Usage and Research Strategy Version.

Support append-only event records, hash checks, version tracking, integrity verification and export. Do not add a blockchain for marketing purposes.

A theorem in a paper must be traceable back through:

```text
original research question → mathematical statement → lemmas → proof candidate → review → verification → final conclusion
```

When evidence or a dependency becomes invalid, the status of the affected conclusions must update automatically. A hash only proves that a record is intact, not that its content is correct.

## 18. Research Benchmark Arena

Build an independent, professional and reproducible evaluation platform for mathematical research. This is a core module of the whole project, not an optional feature.

Study and integrate suitable mathematical evaluation sets, such as miniF2F, ProofNet, Lean Workbook, PutnamBench, FIMO, FrontierMath (only with legitimate access) and currently public benchmarks for mathematical reasoning and formal proof.

Verify each evaluation set's access rights, version, licence and usage rules. Also create MathLab's own manually verified evaluation sets.

Cover at least: basic mathematical reasoning, university mathematics, competition mathematics, lemma decomposition, autoformalization, Lean proofs, counterexample discovery, detection of wrong proofs, detection of semantic mismatch, detection of injected hypotheses, authenticity of literature, proof repair, long-horizon research tasks and recovery of interrupted research.

Establish baselines:

- Single model, direct solving
- Single model with tools
- Fixed multi-model pipeline
- MathLab Studio 1.0
- MathLab Studio 2.0

Add external advanced systems as comparisons when they can be accessed fairly.

Comparison experiments must control for: the same problems, the same model versions or clearly stated model differences, similar token budgets, similar computation time, similar cost, the same tool permissions, the same success criteria and the same test environment.

Record:

- Problem Solve Rate
- Formal Verification Rate
- Semantic Alignment Accuracy
- False Acceptance Rate
- False Rejection Rate
- Counterexample Discovery Rate
- Proof Repair Success Rate
- Time to First Verified Result
- Cost per Verified Result
- Token Efficiency
- Research Recovery Rate
- Citation Validity
- Reproducibility Rate
- Memory Reuse Benefit
- Search Efficiency

Use appropriate repeated trials, statistical analysis, uncertainty intervals and ablation experiments. Avoid test-set contamination and selective reporting. Unfinished runs, timeouts, exhausted budgets and failed verifications must all count in the statistics.

Never manufacture an advantage with data of different difficulty or unlimited extra compute. If MathLab does not beat a competing system, report the gap honestly and keep improving.

## 19. Research Manuscript Engine

Build a professional system for generating mathematical papers. A paper must be generated from recorded research evidence, not by letting a model invent research results freely.

Support LaTeX, PDF, Markdown, BibTeX, Lean Proof Files, Research Logs, Supplementary Materials, Experiment Data, Reproduction Scripts and an Artifact Manifest.

Standard structure: Abstract, Introduction, Related Work, Definitions, Preliminaries, Main Results, Proofs, Experiments, Limitations, Reproducibility, References.

Every main mathematical conclusion must be linked to the evidence ledger. Distinguish proved results, partial results, experimental observations, conjectures and open problems.

Never automatically invent academic authors, affiliations, endorsements from professors, experimental data or academic contributions. Disclose AI use according to the venue's policy. The user must review everything before it is published.

## 20. Research Runtime Engineering

Deliver world-class engineering quality.

Use a Modular Architecture, Clean Architecture, Domain-driven Design, an Event-driven Runtime, Typed Interfaces, Plugin Architecture, Dependency Injection, Structured Logging, Persistent Task Scheduling and Resource-aware Concurrency.

Take the current TypeScript/React stack as the default basis for migration. Consider moving a specific core module to Rust only when benchmarks, security requirements or maintainability show a clear advantage. Do not rewrite the whole stack just to look advanced.

Implement: task leases, idempotent operations, checkpoints, event sourcing, crash recovery, priority queues, a worker pool, backpressure, concurrency isolation, retry policies, cancellable tasks, local-first storage, data migrations, backup and restore, API versioning, and an observability interface compatible with OpenTelemetry.

Make single-machine operation reliable first. Distributed execution is an optional extension; do not force users to deploy Kubernetes or complex servers.

## 21. Security and Trust Architecture

All literature, web pages, model output, third-party agent output and tool results are treated as untrusted data by default.

Implement:

- Prompt Injection Defense
- Capability-based Permissions
- Process Sandboxing
- Filesystem Isolation
- Network Policy
- Secret Management
- Credential Redaction
- Input Validation
- Output Schema Validation
- Dependency Security Checks
- Artifact Integrity
- Audit Logging

No third-party model may control system permissions directly. Execution of mathematical code, Lean tools, Python, symbolic computation and literature parsing must have resource limits and suitable isolation.

Never read personal files, credentials, browser sessions, environment variables or other projects' secrets that are unrelated to the task. Agents must never upload private research automatically or call paid services without authorisation.

Any external communication, publication, email, upload or high-risk file change must follow the user's authorisation.

## 22. World-Class Research Workspace UI/UX

Improve the front end thoroughly, but never trade readability and stability for flashiness. The product is a professional research workstation, not ordinary chat software.

References: high-end IDEs, control interfaces of professional scientific instruments, Bloomberg-style information density, Mathematica notebooks, Linear's interaction design and high-quality data-visualisation tools.

Pages include at least:

1. Research Command Center
2. Research Hypergraph
3. Live Agent Observatory
4. Mathematical Notebook
5. Proof Explorer
6. Formal Verification Workspace
7. Literature Intelligence
8. Mathematical Knowledge Bank
9. Benchmark Arena
10. Strategy Evolution Lab
11. Evidence Ledger
12. Manuscript Studio
13. Model & Provider Settings
14. Research History

Put particular effort into the Research Hypergraph: live creation of research branches, AND/OR relations, proof paths, failed paths, verified lemmas, expandable nodes, rendered mathematical formulas, timeline replay, highlighted dependencies, automatic layout and performance on large graphs.

Agent Observatory: live task status, model identity, current research goal, budget consumption, explanations of research actions, tool calls, review and verification results.

Do not claim to show a model's hidden real thought process; show only the research artifacts, action records and status the system receives and is allowed to show.

Benchmark Arena: actual success rates, cost comparison, time comparison, ablation experiments, model performance, search-strategy performance and interactive data analysis.

All UI data must come from the real backend. Never present static fake data as a real run.

Design style: a refined dark research workstation, restrained blue-violet and teal status indicators, a high-quality typographic hierarchy, clearly rendered formulas, smooth animation that does not distract from reading, zoomable graphs, professional data visualisation, responsive layout, full keyboard operation and high-performance rendering.

Keep the macOS desktop application. Support Windows and Linux where possible, but do not claim support for any platform that has not actually been verified.

## 23. Research Modes

Design several research modes.

| Mode | Purpose |
|---|---|
| Quick Solve | Fast mathematical problem solving. |
| Deep Solve | In-depth proof with several models and strategies. |
| Formal Proof | Lean formal proof first. |
| Counterexample Search | Focused counterexample search. |
| Open Problem Research | Long-term exploration of open mathematical problems. |
| Literature Research | Research into the literature and related mathematical results. |
| Conjecture Discovery | Exploring new conjectures and generalisations. |
| Paper Verification | Reviewing existing papers and proofs. |
| Research Reproduction | Reproducing existing research results. |
| Autonomous Research | Long-term autonomous mathematical research within a user-specified budget and authorisation. |
| Strategy Lab | Evaluating and optimising research strategies. |

All modes share the underlying research kernel rather than each implementing a duplicate system.

## 24. The most important original research directions

Do not just combine all the existing tools. Develop MathLab's own algorithms of potential research value around the following candidate research directions.

### A. Verification-Guided Hypergraph Search

Use formal-verification signals, lemma dependencies and shared proof subgraphs to guide mathematical research search. Study whether this raises the rate of valid proofs found under the same budget.

### B. Negative Mathematical Knowledge

Study how to turn failed proofs, counterexamples, wrong hypotheses and ineffective strategies into negative mathematical knowledge that can be reused safely. Study whether it reduces repeated failures while avoiding wrong pruning.

### C. Evidence-Calibrated Model Routing

Decide model assignments from actual formal verification, semantic consistency, failure records and cost data, rather than from models' self-reported confidence.

### D. Semantic-Constrained Proof Discovery

Embed semantic-consistency constraints directly in the proof-search process rather than checking them only at the end.

### E. Budget-Constrained Research Evolution

Optimise mathematical research strategy under correctness constraints, computational budgets and verification requirements.

### F. Cross-Problem Verified Lemma Reuse

Study how to reuse verified mathematical lemmas safely across research projects, handling different definitions, contexts and formal dependencies correctly.

These names and directions are candidate research designs. They require a literature survey, a formal problem definition, an algorithm implementation, comparison experiments and ablations. Do not claim any of them is a world first without evidence.

## 25. Mandatory implementation order

Never delete all the current code at once and leave a project that cannot run. Use a verifiable, phased migration strategy.

### Phase 0 — Audit and Baseline

- Audit the whole project.
- Run the existing tests.
- Save the pre-competition / pre-rebuild baseline version.
- Record the features that actually work.
- Complete the survey of competing systems.
- Produce the new architecture design.
- Produce the feature migration matrix.
- Save comparison results for the original implementation.

### Phase 1 — Independent Core

- Independent runtime.
- Provider Gateway.
- Tool Runtime.
- Event Store.
- Security layer.
- Data model.

### Phase 2 — Research Hypergraph

- Mathematical research hypergraph.
- Branch management.
- Dynamic research planning.
- Task scheduling.
- Local repair and rollback.

### Phase 3 — Research Intelligence

- Multi-strategy proof search.
- Counterexample search.
- Adaptive model routing.
- Mathematical knowledge base.
- Context engine.

### Phase 4 — Mathematical Trust

- Lean and Mathlib.
- Semantic verification firewall.
- Adversarial review.
- Evidence ledger.
- Reproducible research packages.

### Phase 5 — Benchmark and Evolution

- Benchmark Arena.
- Baselines.
- Comparison experiments.
- Ablation experiments.
- Strategy evolution.

### Phase 6 — Product Excellence

- The new research workstation.
- Desktop packaging.
- Documentation.
- Demo.
- Real user-flow testing.

### Phase 7 — Final Scientific and Engineering Audit

- Performance testing.
- Security testing.
- Mathematical correctness testing.
- Independence and licence audit.
- Full feature testing.
- Comparison with competing systems.
- Check of experimental reproducibility.

Every phase must have a runnable deliverable. After finishing a module, actually test it; do not create empty interfaces, empty pages, TODOs or mocks and then claim it is done.

## 26. Problems that must not occur

Absolutely forbidden:

- Fake AI Agent
- Fake Benchmark
- Fake Math Result
- Fake Lean Verification
- Fake Research Paper
- Fake Citation
- Fake Provider Integration
- Fake Progress
- Hardcoded Success
- Hidden Mock Data
- Unauthorized API Usage
- Fabricated Performance Claims
- Fabricated Originality Claims
- Unverified Academic Claims

Do not hide weak core research ability behind a mass of complex features. Do not skip mathematical verification to finish a demo. Do not report one successful formal proof as if every natural-language research claim were correct.

Do not claim to beat AlphaProof, Aristotle, Aletheia or any other system without actual experiments.

## 27. Final acceptance criteria

The new MathLab Studio should demonstrate at least the following abilities:

1. Runs research tasks independently of the Cezar core runtime.
2. Supports real, authorised models from several vendors.
3. Handles several parallel mathematical research branches.
4. Decomposes mathematical statements dynamically.
5. Searches for proofs and counterexamples.
6. Reuses verified mathematical knowledge.
7. Identifies and repairs wrong proofs.
8. Performs real Lean/Mathlib verification.
9. Detects semantic changes to mathematical statements.
10. Schedules effectively under budget limits.
11. Recovers research tasks after interruptions and crashes.
12. Keeps complete research evidence.
13. Outputs reproducible research packages.
14. Runs real mathematical benchmarks.
15. Compares fairly with MathLab 1.0.
16. Measures the actual benefit of strategy optimisation.
17. Provides a professional, stable desktop research experience.
18. Passes licence, provenance and security audits.
19. Clearly separates verified conclusions from unverified research progress.
20. Shows a competitive advantage over existing systems in dimensions supported by experiments.

If any requirement is not met, mark it explicitly as PARTIAL, BLOCKED or TODO and record why.

## 28. FRONTIER//26 Hackathon compatibility

MathLab Studio is a project that existed before the competition.

Keep a clear record of contributions for the competition:

- Keep the pre-competition Git commit SHA.
- Keep the list of existing features.
- Record features developed during the competition separately.
- Create a separate development branch.
- Record real development time.
- Produce FRONTIER_CONTRIBUTIONS.md.
- Produce the competition demo documentation.
- Produce a real evaluation report.
- Keep third-party licences and attribution notices.

Follow the competition's official development period strictly. Do not present work finished before the competition as a contribution made during it. Do not lower verification standards because of the deadline.

For the competition version, prioritise a complete implementation of the core capabilities that form a closed loop: the research hypergraph, adaptive research search, semantic verification and the benchmark. The long-term full version continues to follow all the architecture requirements.

## 29. Autonomous Development Protocol

Start now.

Do not just output architecture suggestions, a development plan or sample code.

You need to actually read the repository, design modules, change code, migrate features, run tests, verify the mathematical tools, check the UI and keep solving the problems you find.

Finish the read-only audit and the architecture plan first, then do the actual rebuild. Save a recoverable baseline before any destructive refactoring.

Maintain these continuously updated files:

- MASTER_PLAN.md
- ARCHITECTURE_V2.md
- IMPLEMENTATION_STATUS.md
- MIGRATION_PLAN.md
- COMPETITIVE_RESEARCH.md
- ORIGINAL_CONTRIBUTIONS.md
- RESEARCH_ALGORITHMS.md
- BENCHMARK_REPORT.md
- SECURITY_AUDIT.md
- PROVENANCE.md
- DECISION_LOG.md
- TEST_REPORT.md

Every implementation must have real tests. Every scientific conclusion must have corresponding evidence.

When you hit a problem, investigate, fix and re-test on your own first rather than stopping early.

When you hit a missing account, an unauthorised service, a payment, a security restriction or a question that needs human mathematical judgement, record the blocker clearly and never fake a completed result.

Do all engineering work that needs no extra authorisation on your own first. Never force-push, delete remote history, publish an official release or make private research data public without explicit authorisation.

Keep the project runnable at every stage. Do not sacrifice existing reliable features. Do not add complexity for the sake of architectural complexity. Do not mistake the number of features for sophistication.

The final goal is a MathLab Studio 2.0 with a genuinely independent architecture, trustworthy mathematical research ability, an extensible research runtime, adaptive exploration algorithms, a rigorous verification system, continuous strategy optimisation, a professional user experience and publicly reproducible research results.

**Build a mathematical research system that earns its superiority through evidence, not marketing.**

Begin with the complete repository audit and baseline verification. Then proceed with the independent architectural redesign and implementation, one verified milestone at a time.
