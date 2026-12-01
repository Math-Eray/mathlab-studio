# MathLab Studio — Architecture

MathLab Studio is a compound AI system for mathematical research, built on a fork of
[cezar](https://github.com/open-mercato/cezar) (MIT). It is *not* a new model: the unified
interface `mathlab-research-v1` is a software layer that orchestrates third-party models and
local tools under a deterministic state machine.

```
┌──────────────── Desktop (MathLab Studio.app) ────────────────┐
│  packages/mathlab-web  React 19 · Vite · Tailwind v4 · xyflow · KaTeX
│     Overview · New research · Workflow graph · Agents · Proof explorer
│     Reviews · Verification · Literature · Memory · Paper · Events · Settings
└───────────────▲──────────────────────────────────────────────┘
                │ HTTP + SSE, 127.0.0.1 only (Host/Origin/JSON guards)
┌───────────────┴──────────── packages/mathlab ────────────────┐
│ server/app.ts      /api/v1  (research lifecycle, events, data views)
│ engine/            orchestrator.ts  deterministic state machine
│                    states.ts        transition table (refuses unearned moves)
│                    prompts.ts       role prompts
│ providers/         Unified Model Gateway (Provider interface §3.5)
│   claude-cli.ts    official Claude Code CLI, isolated (no user CLAUDE.md/MCP/tools)
│   codex-cli.ts     official Codex CLI in cezar's restricted CODEX_HOME
│   api-providers.ts Gemini API · OpenAI API · Meta Model API (Muse) — API mode only
│   handoff.ts       Manual Handoff (Gemini subscription, personal Muse agent)
│   registry.ts      run-mode enforcement, policy-gated Antigravity, defaults
│   mock.ts          TEST-ONLY
│ memory/            node:sqlite + FTS5
│   db.ts            working · episodic (append-only, hash chain) · semantic · failure
│                    literature · procedural · counters · leases · artifacts · usage
│   proof-graph.ts   dependency graph, cycle detection, invalidation, versions
│   retrieval.ts     FTS5 · exact · lexical vector · failure similarity
│ context/manager.ts priority/budgeted context, protected sections, untrusted wrapping
│ tools/             sandbox.ts (Seatbelt) · python.ts (SymPy/mpmath/Z3) · lean.ts
│ literature/        arXiv · OpenAlex · zbMATH Open · Semantic Scholar · OEIS · Crossref
│ export/package.ts  frozen manuscripts, full/partial research packages
│ skills.ts + skills/ 20 default skills (guidance only, no permissions)
└───────────────▲──────────────────────────────────────────────┘
                │ reuses (imports) cezar's runner layer
┌───────────────┴──────────── packages/cezar (upstream) ───────┐
│ core/runner-factory.ts, codex-restricted-home.ts, *-model-catalog.ts,
│ antigravity-runner.ts …  (process supervision, model discovery, isolation)
└──────────────────────────────────────────────────────────────┘
```

## Research state machine

`CREATED → PLANNING → LITERATURE_RESEARCH → (WAITING_FOR_LITERATURE) → FORMALIZING_PROBLEM →
PARALLEL_PROVING → CANDIDATE_SELECTION → COUNTEREXAMPLE_SEARCH → ADVERSARIAL_REVIEW →
(PROOF_REPAIR ↺) → FORMAL_VERIFICATION → MANUSCRIPT_GENERATION → FINAL_REVIEW → NOVELTY_AUDIT →
WAITING_FOR_HUMAN → READY_FOR_EXPORT → COMPLETED`, with terminal `PARTIAL_RESULT`, `STAGNATED`,
`REFUTED`, `FAILED`, `BUDGET_EXCEEDED` and interrupts `PAUSED`/`WAITING_FOR_HUMAN` that remember
their `resume_state`. Rollbacks: review failure → repair; Lean failure → retry/repair; final review
failure → repair (math) or manuscript (exposition); known result → manuscript (reframe) → new
triple review on the new hash.

Every model call goes through `ResearchEngine.callModel`:
input schema (context builder) · output schema (zod → JSON Schema → provider-native structured
output) · timeout (45 min) · retry policy (transient/invalid output ×3, never on limits/auth/policy)
· error classification (`ProviderError.kind`) · idempotency key (sha256 of node, slot, input,
round) so a resumed or crashed run replays finished nodes from `node_runs` · usage accounting in
atomic counters · append-only events · cancellation (AbortSignal → SIGTERM/SIGKILL).

## Key invariants (enforced in code, covered by tests)

- The original statement is frozen (`original-problem.json`, written with `wx`, SHA-256 in DB).
- First-round solvers get isolated contexts (no other candidate/review/confidence).
- Solver strategy (`solverStrategy`): `parallel` (original) or `escalate` (Settings default since 2026-12-01): one
  solver at a time in roster order; the engine moves to the next solver only on mathematical stuckness (a round
  without a usable candidate, or the candidate still failing review after `escalateAfterRepairs` repairs). This is
  not a provider fallback: usage limits, sign-in, policy and install errors still block the study, and only
  user-configured solver slots are used. Every switch is an event (`solver.escalated`).
- A reviewer `PASS` with any CRITICAL/MAJOR issue is downgraded to `REVISE` (`enforceVerdict`).
- Final review: fresh sessions, isolated contexts, same manuscript hash; no majority vote; a missing reviewer is
  never a pass; reviews of an older hash never count. Without `finalReviewers` the original rule applies (three
  reviewers, strict triple pass). With `finalReviewers` (Settings default: Claude only; Claude + Muse available)
  exactly those slots must all PASS; the manifest records `reviewStatus.policy`/`policyPass` and `strictTriplePass`
  stays false, so a single-reviewer pass is never presented as a triple review.
- Lean: guards (sorry/admit/axiom/unsafe/native_decide/custom syntax/imports), statement lock,
  kernel check, `#print axioms` ⊆ trusted set. Mathlib (when used) is a pinned, read-only workspace reached through a recorded `LEAN_PATH`; it is never
  the sandbox's working directory nor writable. Automatic tactics (`exact?`, `simp?`, `aesop`, `decide`) produce candidate
  files that pass through exactly the same checks.
- Counterexamples need a sandboxed computation printing `COUNTEREXAMPLE_CONFIRMED` *and* a
  referee PASS before `REFUTED`.
- No automatic fallback between providers; Subscription Mode refuses paid-API slots.
- Unverified (`MODEL_CLAIMED`) knowledge is never served as fact and cannot be promoted globally.
- Export refuses mock output outside tests; manifests carry hashes, models, verification status.
- Mechanical items are programmatic (`engine/mechanical.ts`): the verification box and the Lean appendix are
  rendered through fixed templates from the Lean run (version, toolchain, full file SHA-256, statement hash,
  theorem name, axioms, verification time); writer text may not imitate them. Before any final reviewer is
  called, the frozen manuscript must reproduce those sections byte-for-byte, the Lean source must hash to the
  run's file hash, and every Lean declaration quoted in the paper must match the `.lean` file verbatim
  (whitespace-insensitive); otherwise the research stops with an error. A writer's misquote is sent back to the
  writer before the manuscript is frozen.
- Review rules: a CRITICAL/MAJOR final-review issue that is only about a program-guaranteed mechanical item is
  recorded as MINOR (original severity kept); an issue that restates one already marked resolved, without new
  concrete evidence, is stored as DUPLICATE and does not block. A REVISE is turned into PASS only if *every*
  blocking issue was such a duplicate or mechanical item; REJECT/INCONCLUSIVE are never upgraded. The model's
  own verdict is kept as `modelVerdict`.

## Decisions

- **Own engine, not cezar's workflow engine**: cezar workflows are git-diff/worktree centric;
  research needs typed artefacts, isolation rules and a proof graph. The runner layer is reused.
- **Own Claude adapter**: cezar's runner appends to Claude Code's default system prompt, which
  loads the user's personal CLAUDE.md into context (measured ~56k tokens vs ~0.9k isolated).
- **cezar server left unmodified**: mounting MathLab into it would pull sources outside cezar's
  `rootDir` and break its build; MathLab runs its own loopback server. Upstream merges stay clean.
- **SQLite via `node:sqlite`**: no native module to rebuild for Electron/Tauri/Windows.
- **Packaging**: self-contained `.app`: a small native Swift/Cocoa shell owns the engine process (embedded Node +
  esbuild bundle) and opens the UI in the user's Edge (user preference over an embedded web view). Tauri remains an
  option if an embedded window is wanted later (needs a Rust toolchain).
