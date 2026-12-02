# MathLab Studio — Architecture

MathLab Studio is a compound AI system for mathematical research, that began as a fork of
[cezar](https://github.com/open-mercato/cezar) (MIT) and is standalone since MathLab 2.0 Phase 1c. It is *not* a new model: the unified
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
│                    actions.ts       ActionRecord ledger (every model/tool call)
│                    states.ts        transition table (refuses unearned moves)
│                    prompts.ts       role prompts
│ providers/         Unified Model Gateway (Provider interface §3.5)
│   claude-cli.ts    official Claude Code CLI, isolated (no user CLAUDE.md/MCP/tools)
│   codex-cli.ts     official Codex CLI in MathLab's restricted CODEX_HOME (codex-home.ts)
│   cli-discovery.ts live model lists from the Claude and Codex CLIs (no model call)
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
  research needs typed artefacts, isolation rules and a proof graph. (v1 reused cezar's runner layer;
  replaced by MathLab's own provider runtime in 2.0 Phase 1a, and the cezar packages removed in Phase 1c.)
- **Own Claude adapter**: cezar's runner appends to Claude Code's default system prompt, which
  loads the user's personal CLAUDE.md into context (measured ~56k tokens vs ~0.9k isolated).
- **Own loopback server** (`server/app.ts`), not cezar's server (v1 decision; cezar is gone since Phase 1c).
- **SQLite via `node:sqlite`**: no native module to rebuild for Electron/Tauri/Windows.
- **Packaging**: self-contained `.app`: a small native Swift/Cocoa shell owns the engine process (embedded Node +
  esbuild bundle) and opens the UI in the user's Edge (user preference over an embedded web view). Tauri remains an
  option if an embedded window is wanted later (needs a Rust toolchain).

## Persistent experience library and GitHub research sync (2.0)

**Experience library** (`packages/mathlab/src/experience/`). SQLite stays the source of truth: tables `experiences`, `experience_versions`, `experience_uses`, `experience_links` and the FTS5 index `experiences_fts`. Entries are distilled deterministically, with no model calls, from what the engine already records:
- hypergraph Theorem/Lemma/Counterexample/FormalProof nodes;
- strategy outcomes across projects;
- the `failures` table;
- grouped review issues;
- open frontier nodes.

The status comes from the evidence level: FORMAL → FORMALLY_VERIFIED, COMPUTATIONAL → EXACT_COMPUTATION, SOURCE/GIVEN → SOURCE_BACKED, REVIEWED → RIGOROUS_PROOF_REVIEWED or CONDITIONAL. Method track records are HEURISTIC. Only FORMALLY_VERIFIED, EXACT_COMPUTATION and SOURCE_BACKED count as trusted (the existing promotion policy).

`ExperienceService` batches engine events (1.5 s debounce per study) into one distill plus a Markdown refresh.

The Markdown under `~/.mathlab/research-memory/` is a regenerable projection:
- INDEX.md, the category files, `domains/`, `methods/`;
- `projects/<id>/` with STATE, SUMMARY, RESEARCH_LOG, VERIFIED_LEMMAS, FAILED_APPROACHES, OPEN_OBLIGATIONS, THEOREM_REGISTRY and PROOF_GRAPH;
- `experiences.json` and MANIFEST.json (schema version plus a sha256 per file).

Each entry has a stable id `EXP-<domain>-<n>`, a version, a `supersedes` link and a content hash.

Revocation archives the old version, marks the entry REFUTED and calls `KnowledgeBanks.revoke`. It then either refutes the node (when a verified counterexample is given) or re-evaluates the hypergraph (`recompute`), and flags dependent entries `needs_review`.

Context: `ResearchEngine.baseContext` adds an `experience` section capped at 10 % of the context budget, 1,500 tokens and 6 entries. It holds other studies' entries only. Each entry is labelled `[TRUSTED …]` or `[LEAD …]` and carries its source `experience:<id>@v<n>`. The section is always wrapped as untrusted data and never contains reviewer verdicts, chat history or personal memory.

`mathlab-research-memory.zip` contains the Markdown, the structured entries, the research state, proofs, certificates, source records and BUNDLE_MANIFEST.json. Import checks format, schema, hashes and unlisted files; it restores only studies that are new to this device, as PAUSED. It downgrades all imported evidence to MODEL_CLAIM (the original level is kept in the payload) and merges entries as UNVERIFIED unless matching local evidence exists.

**GitHub research sync** (`packages/mathlab/src/github/sync.ts`, `readme.ts`).
- The default candidate repository is `Math-Eray/001`. Nothing is written until the user binds a repository; binding checks gh login and write access.
- Modes: local-only, review-before-push (the default), auto-milestone and auto-pr.
- A deterministic milestone detector reacts only to recorded state:
  - `lean.result ok` → formal;
  - transition to REFUTED → counterexample;
  - manuscript frozen → paper-draft;
  - final decision passed → paper-final;
  - COMPLETED/PARTIAL → research-summary;
  - new trusted theorem/lemma entries → theorem/lemma.
- Jobs live in `sync_jobs` (idempotent by content hash).
- Each job prepares files in the local clone on the research branch. An OEIS study goes into the existing `results/oeis-<id>/` directory, in a `mathlab-<study>/` subfolder (README, PROOF, RESEARCH_SUMMARY, LIMITATIONS, NOVELTY_REPORT, `paper/`, `formalization/`, `certificates/`, `experiments/`, `manifest.json`).
- Only the marked block `<!-- mathlab:begin ID -->…<!-- mathlab:end ID -->` of the root README is updated. A new project gets one overview row and a new section.
- Before each commit the job checks: git status / path whitelist, evidence, a sensitive-data scan, README consistency (markers, links, anchors, `$` balance, Lean theorem names, ✅ only with evidence, overview status, date, duplicates) and file integrity, and records the diff.
- Files are staged by explicit path. Commits follow `research|formal|compute|paper|docs|memory(<project>): …` and are authored by the gh user's noreply identity.
- Pushes go only to an allowed research branch and never force. A rejected push becomes CONFLICT; network errors become FAILED and can be retried; auto-pr keeps one PR open via gh.

## Research entry points: recovery from GitHub and Muse discovery

**Recovery** (`src/recovery/`).
- `repo.ts` keeps a read-only clone per repository in `~/.mathlab/github-cache/` (separate from the sync clone) and checks out the chosen branch detached.
- `discover.ts` recognises projects without assuming one layout: a README overview table with `<a id>` sections, then `results/<dir>`, then OEIS ids in file names. For each project it collects status-table claims (✅/🔢/🟨/⬜ with headings), Lean files, papers, scripts, certificates, docs, the last commit touching them, and the recovery mode: `local-checkpoint` (the study recorded in a MathLab package exists here), `bundle-checkpoint` (a memory bundle) or `reconstruct`.
- `recover.ts` assesses each claim:
  - `LEAN_REBUILT` (trusted only after a sandboxed rebuild with standard axioms);
  - `LEAN_FOUND_NOT_REBUILT`, `LEAN_HAS_SORRY`, `LEAN_MISSING`, `LEAN_AXIOM`;
  - `NOT_REPRODUCED`, `PAPER_ONLY`, `CONDITIONAL`.
- `recover.ts` also extracts definitions, assumptions, failed approaches, counterexamples, dependencies, algorithms, bounds, certificate hash checks, references, bottlenecks and what could not be recovered. Every artifact is recorded with path, commit and SHA-256.
- `recover.ts` writes IMPORT_REPORT, RESEARCH_SUMMARY, VERIFIED_RESULTS, UNVERIFIED_CLAIMS, OPEN_OBLIGATIONS, RESEARCH_PLAN, THEOREM_REGISTRY, PROOF_GRAPH and STATE.
- Plan options are ranked deterministically: recorded open problems first, plus related results and experience affinity. Solved projects get generalisation or proof-improvement options.
- `continueResearch` creates a study, or resumes an exact checkpoint. It seeds the hypergraph with imported claims (MODEL_CLAIM unless rebuilt), and adds failed approaches and unverified references.
- The study is linked to the project in `recovery_links`. GitHub sync then writes back into the same project directory and README section. The report is shown to models as untrusted `history`.

**Discovery** (`src/discovery/`).
- `MuseDiscovery` sends a structured request through the existing Muse email bridge, or falls back to a manual handoff. Request state is persisted (`discovery_requests`): DRAFT, WAITING_MUSE, WAITING_MANUAL, IMPORTED, INVALID, FAILED or TIMEOUT. Waiting is never shown as active research.
- Muse's reply is validated against a zod candidate schema; invalid candidates are reported and duplicates skipped.
- `prior-work.ts` searches arXiv, OpenAlex, Semantic Scholar, zbMATH and OEIS, the open-problem index and the experience library. It extracts claimed progress (resolution / partial / bound / computation), methods and obstacles, and classifies the problem as CONFIRMED_OPEN, APPARENTLY_OPEN, PARTIALLY_SOLVED, ALREADY_SOLVED or UNKNOWN.
- Cited DOIs and arXiv ids are resolved. Ranking uses configurable weights (value 25 %, fit with experience 25 %, feasibility 20 %, originality 15 %, formalisation 10 %, compute 5 %) and explains every score.
- Starting a candidate freezes its statement and creates a study. It imports references (VERIFIED only when resolved) and imports others' progress as `known-literature` experience: UNVERIFIED, with SOURCE_BACKED recorded as the claimed status. It seeds the candidate's lemmas as open nodes and puts the dossier into the model context.
- Auto Select is explicit, threshold-gated and budgeted. Discovery memory (`discovery_memory`) records proposals, rejections, problems already solved in the literature, starts and per-domain outcomes; the outcomes adjust future compatibility scores.

**Seed memory** (`src/experience/seed/bootstrap.ts`).
- Licence audit per source, then deterministic extraction. Mathlib declarations are re-checked with MathLab's own Lean/Mathlib (`#check`, `#print axioms`).
- Records go through the regular `mergeEntries` import (`origin: 'seed'`; only locally Lean-checked entries keep FORMALLY_VERIFIED). formal-conjectures feeds the separate `problem_index`.
- Contamination quarantine runs against `eval/problems.json` and miniF2F. The `clean-eval` memory profile, used by the benchmark harness, excludes all imported knowledge.
- Retrieval now treats “same domain” as a bonus to an existing match only.
