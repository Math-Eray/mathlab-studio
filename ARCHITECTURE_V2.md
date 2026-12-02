# MathLab Studio 2.0 — target architecture (Phase 0 design)

Status: **design, not implemented** unless a row in `MIGRATION_PLAN.md` says otherwise. Highest specification:
`MathLab_Studio_2.0_Master_Prompt.md` (the Master Directive). v1 invariants in `ARCHITECTURE.md` stay in force until a
v2 module replaces them *with tests proving equal or stronger behaviour*.

## 1. Starting point (measured, 2026-12-01, commit ef0a4bd)

- MathLab code: `packages/mathlab` (51 TS files, ~6.8k lines) and `packages/mathlab-web` (18 files, ~1.9k lines).
- MathLab imports **three** modules from the cezar fork, all in the provider layer:
  `codex-restricted-home.ts`, `codex-model-catalog.ts` (Codex provider) and `claude-model-catalog.ts` (Claude provider).
  Their transitive closure is **33 files / ~7.8k lines** of cezar code plus `@open-mercato/cezar-contract`,
  `smol-toml`, `zod`. Everything else in MathLab uses only Node built-ins and ordinary libraries.
- The repository also contains ~570k lines of cezar (`packages/cezar`, `packages/web`, `packages/contract`, …) that
  MathLab does not use; CI spends most of its time on cezar's suites.
- The research engine is a **linear state machine** (`engine/states.ts`, `engine/orchestrator.ts`, ~1k lines) with a
  proof graph used mainly for display and invalidation.

## 2. Layering

```
┌──────────────────────────── Research Workspace UI (mathlab-web) ────────────────────────────┐
│ Command Center · Hypergraph · Observatory · Proof/Formal workspaces · Ledger · Arena · Settings │
└──────────────────────────────────────── API v2 (loopback) ───────────────────────────────────┘
┌──────────────────────────────────────── Research Kernel ────────────────────────────────────┐
│ Action Runtime  ── Scheduler/Budget Allocator ── Policy Engine (search strategies, routing)   │
│ Hypergraph Manager (AND/OR, versions, invalidation) ── Branch Manager ── Checkpoints          │
│ Verification Coordinator (layers 1–8) ── Evidence Ledger ── Semantic Firewall                 │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
┌──────── Model Gateway ────────┐ ┌──────── Tool Runtime ────────┐ ┌──── Knowledge System ────┐
│ provider SDK, capability       │ │ Lean/Mathlib, SymPy/Z3, CAS,   │ │ working / episodic /       │
│ registry, routing, usage,      │ │ literature clients; sandbox,   │ │ theorem & lemma banks,     │
│ subscription/API policy        │ │ version pinning, certificates  │ │ failure memory, retrieval  │
└────────────────────────────────┘ └────────────────────────────────┘ └────────────────────────────┘
┌──────────────────── Event Store (append-only, hashed) + SQLite (local-first) ──────────────────────┐
```

Rules:
- Kernel modules depend on interfaces, never on a provider or tool implementation (dependency injection).
- No model output moves state: the kernel validates every action result against a schema and a precondition table
  (successor of today's `states.ts`).
- Every action is an **ActionRecord** (§3) written to the event store before and after execution.

## 3. ActionRecord (the unit of research work)

Fields (Directive §3): `id`, `kind`, `inputStateRef`, `statementVersion`/`statementHash`, `preconditions`,
`executor` (agent role + slot), `model` (provider, model id, reported version), `policyVersion`, `toolVersions`,
`contextSnapshotHash`, `output` (schema-validated), `resources` (tokens, cost, wall time, tool time),
`dependsOn` (action ids + hypergraph nodes), `evidenceLevel`, `verificationStatus`, `failure` (typed), timestamps,
`replay` (enough to re-run deterministically or replay the recorded output).

Lifecycle: `PLANNED → LEASED → RUNNING → (SUCCEEDED | FAILED | CANCELLED | BLOCKED)`; leases expire so a crashed
worker's action is re-leased; idempotency keys (already in v1 `node_runs`) carry over.

## 4. Mathematical Research Hypergraph

Nodes (Directive §4): ResearchProblem, MathematicalStatement, Conjecture, Definition, Assumption, Theorem, Lemma,
Corollary, ProofCandidate, FormalProof, Counterexample, ProofStrategy, ResearchBranch, LiteratureReference,
Experiment, Review, VerificationCertificate, OpenQuestion, FailedAttempt.

Edges: requires, proves, disproves, derives, equivalentTo, generalizes, specializes, contradicts, supports, refutes,
cites, repairs, formalizes, dependsOn, supersedes. **Hyperedges**: `AND(target ← {premises})`, `OR(target ← {routes})`.

Semantics that the kernel enforces (tests required for each):
- A target is *established* only if some OR-route has all AND-premises established at a sufficient evidence level.
- A failed route marks only that route; the target stays open (no "conjecture refuted" from a failed proof).
- A statement is versioned and hashed; editing it creates a new version, and dependents of the old version are invalidated.
- Cycle detection on `requires`/`dependsOn`; shared sub-goals are one node (dedup by canonical statement hash).
- Reuse of a verified lemma requires matching definitions/assumptions (signature check), else it is a different node.

Storage (implemented, Phase 2a): `hg_nodes` (with `lineage`/`version`), `hg_routes` + `hg_route_premises` (AND-hyperedges;
several per target = OR), `hg_edges`, `hg_snapshots`; code `memory/hypergraph.ts`, semantics in DECISION_LOG D-015. The v1
`proof_nodes/proof_edges` graph migrates with `memory/hypergraph-migrate.ts`.

## 5. Search and scheduling

Strategies (Directive §5) are pluggable `SearchPolicy` objects choosing the next action from the frontier:
best-first, beam, BFS/DFS, AND/OR (AO*-style), MCTS adapted to DAGs with shared nodes, progressive widening, portfolio.
Scoring starts with the Directive's linear form `Score = w·[P, I, V, R, D, −C, −K]`, with **all terms logged** and
weights versioned. Model self-reported confidence is never used as a probability; P and K are estimated from recorded
outcomes (verification results per strategy/model/domain) with uncertainty.

Budgets are enforced by the kernel, not by agents: tokens, wall time, API cost, tool time, Lean time, parallel workers,
branch expansions. The v1 evaluation `BudgetGuard` (reserve-before-call) is the model for this.

## 6. Model Gateway

One provider interface (v1 `providers/types.ts` already is MathLab's own) with: capability registry, health, usage,
structured output, cancellation, rate limits, subscription-vs-API policy (no silent switch to paid API — v1 invariant).
Routing policies: static (v1), rule-based, contextual bandit, performance-calibrated — each must beat static on the
benchmark before becoming default. **Phase 1 replaces the three cezar imports** (§1) with MathLab implementations.

## 7. Verification, Semantic Firewall, Evidence Ledger

- Layers 1–8 (Directive §13) become explicit `Verifier` plug-ins producing typed **certificates**; v1 already has
  layers 1 (structural gate), 3 (isolated adversarial review), 4 (SymPy/Z3 sandbox), 5 (Lean kernel + axiom check),
  7 (citation check) partially, and the mechanical manuscript checks.
- Evidence labels: FORMALLY_VERIFIED, EXACTLY_COMPUTED, AI_REVIEWED, HUMAN_REVIEWED, EMPIRICALLY_SUPPORTED,
  PARTIAL_RESULT, UNVERIFIED, REFUTED, KNOWN_RESULT, STAGNATED — a claim may carry several.
- Semantic Firewall: original statement lock (v1 has hash lock), assumption ledger, quantifier/domain tracking,
  independent double formalisation + reverse translation, counterexample-based alignment; when equivalence is not
  provable the result is "needs human review", never "aligned".
- Evidence Ledger: append-only, hash-chained records from claim → statement version → proof → reviews → certificates;
  invalidation propagates through the hypergraph. Hashes prove record integrity only.

## 8. What stays from v1

Kept as-is or evolved (not rewritten): SQLite store and migrations, idempotency cache, sandbox (Seatbelt/scrubbed
process), Lean verifier + guard + Mathlib setup, mechanical manuscript checks, literature clients, citation checks,
export packages, evaluation harness (grows into the Benchmark Arena), provider implementations (minus cezar imports),
Muse email bridge, UI shell. Each keeps its tests; v2 modules wrap them behind kernel interfaces.

## 9. Non-goals for now

Distributed execution, Kubernetes, a Rust rewrite, Windows/Linux packaging claims (untested platforms are not claimed),
any learned routing or strategy evolution before the benchmark can measure it.
