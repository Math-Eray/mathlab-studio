# Implementation Status

> **MathLab 2.0 (Master Directive):** Phases 0, 1, 1c (standalone repository) 2 (research hypergraph, scheduler, branches) 3 (context engine, local repair, routing, knowledge banks) 4 (firewall, evidence ledger, formal alignment) 5 (benchmark arena, strategy release — infrastructure; real-model numbers pending) and 6 (workspace pages, modes, demo) done 2026-12-01 — see `MASTER_PLAN.md`. The tables below describe v1 as of
> baseline `ef0a4bd` (branch `baseline/mathlab-v1.0`); v2 progress is tracked in `MASTER_PLAN.md` / `MIGRATION_PLAN.md`.

Persistent progress record (spec §27). Read this first after any interruption.
Status words: **DONE** (implemented + verified as stated), **PARTIAL**, **BLOCKED** (needs
something outside the code: an account, a key, a toolchain, a vendor permission), **TODO**.

Last updated: 2026-12-01.

## Definition of Done (spec §28)

| Requirement | Status | Evidence / gap |
|---|---|---|
| Installs and runs on macOS Apple Silicon | DONE | `release/MathLab Studio.app` + `.dmg` (ad-hoc signed, not notarized); bundled engine started from the app and checked |
| Built on an audited existing harness | DONE | cezar fork (BASE_PROJECT_AUDIT.md); since Phase 1 MathLab imports no cezar code — own model discovery and restricted Codex home (PROVENANCE §4) |
| ≥2 authorised, real providers in automated research | PARTIAL | Claude: full real E2E run. Codex: real calls + model discovery verified, but the ChatGPT Plus Codex quota was exhausted during testing (resets 2026-12-01 ~02:18) so the default-roster E2E with a GPT solver is not yet run |
| GPT, Gemini, Claude each have an official path or labelled handoff | DONE | Codex CLI · Gemini API (needs key) + Manual Handoff (default) · Claude Code CLI |
| Muse retrieval or handoff | DONE | Manual Handoff + optional Meta Model API (no key yet → untested live) + independent database layer |
| Real math problem input | DONE | UI/CLI; statement frozen + hashed |
| GPT + Gemini independent solving | PARTIAL | Engine enforces isolation (tested with mocks; real run used two Claude solvers, labelled). Real GPT+Gemini pair pending quota / a handoff answer |
| Claude adversarial review | DONE | Real reviews; PASS-with-MAJOR downgrade enforced |
| Rollback + repair after failed review | DONE | Real run: review/final-review failures → targeted repair |
| Long-term research memory | DONE | SQLite layers, failure memory, global promotion gate |
| Proof dependency tracking | DONE | proof graph with invalidation; UI explorer |
| Pause and resume | DONE | in-process, cross-process (DB flag) and after a hard kill (verified on the real run) |
| Real Lean verification | DONE | Lean 4.36.0 kernel; real run passed with axioms {propext, Quot.sound} |
| Three-model independent final review; no fake pass | DONE (engine) / PARTIAL (models) | Engine verified; the real run used three Claude models (labelled), not GPT+Gemini+Claude. **User decision 2026-12-01:** new studies use a configurable final-review policy, default Claude only (Claude + Muse or the triple rule selectable in Settings). Invariant changed with tests (`test/policy.test.ts`): still no majority vote, missing reviewer never passes, manifest records the policy and keeps `strictTriplePass` false. |
| Solver strategy (one model at a time, switch when stuck) | DONE (tests) / unverified live | **User decision 2026-12-01**, Settings default `escalate`. Switch triggers: no usable candidate in a round, or the candidate still fails review after `escalateAfterRepairs` (default 3) repairs; limits/auth never switch (tested). Existing studies keep `parallel`. Not yet observed in a real run; the trigger thresholds are a first guess to be tuned with the evaluation harness. |
| Novelty and citation audit | DONE | DB search + auditor slot; Crossref/arXiv resolution |
| LaTeX, PDF, reproducible package | DONE | frozen hashed manuscripts, sandboxed Tectonic, full/partial packages with manifest + sha256 list |
| Distinguish verified / unfinished / refuted | DONE | `mainResultStatus` + UI labels |
| Core math evaluation + security tests | PARTIAL | automated tests incl. §25 categories A,B,C,E,F,G,H,I,K,L,M; metric-producing evaluation harness added (mock-verified only, see below) |
| No unauthorised paid API | DONE | Subscription Mode refuses API slots; no fallback code path exists |
| No credential leakage | DONE | official CLIs own logins; Keychain for keys; redaction; sandbox denies credential dirs |

## Components

| Component | Status | Notes |
|---|---|---|
| Phase 0 docs | DONE | BASE_PROJECT_AUDIT, PROVIDER_COMPATIBILITY, LICENSE_REVIEW, ARCHITECTURE |
| Claude provider (subscription) | DONE | isolated flags verified (0.9k vs 56k tokens); structured output; usage-limit detection verified on a real limit |
| Codex provider (subscription) | DONE | restricted CODEX_HOME; real usage-limit detected; structured output verified on plain exec |
| Codex isolation in restricted home | PARTIAL | MathLab's own `providers/codex-home.ts` (Phase 1); feature flags verified with `codex features list`; a signed-in live call inside it not made yet (needs the user's Mac) |
| Gemini API / OpenAI API / Meta Model API | BLOCKED | implemented; no API keys configured → not live-tested |
| Google subscription via agy | DONE (user-accepted risk) | agy 1.5.20; real structured call to Gemini 4 Neon; default for solver:gemini and final:gemini (`gemini-4-neon-xhigh`); limitation: global AGENTS.md is injected |
| Gemini Deep Think, student-plan specifics | BLOCKED | needs the user's account pages; no official programmatic access found |
| Personal Muse agent | DONE (live) | Email bridge verified 2026-12-01: request sent from the user's Gmail to their @muse.ai agent, Muse replied by email after ~3 min (DKIM/SPF/DMARC pass), reply imported automatically and validated; references without DOI/arXiv stay UNVERIFIED |
| State machine, budgets, stagnation, idempotency | DONE | |
| Memory (SQLite/FTS5, proof graph, retrieval) | DONE | "vector" retrieval is a local hashed lexical vector, not neural embeddings |
| Context manager | DONE | protected sections never truncated; untrusted wrapping |
| SymPy / Z3 sandbox | DONE (macOS) | Seatbelt; other OS = scrubbed subprocess (labelled) |
| Lean 4 core verification | DONE | Phase 7: full suite and trust suite re-run with real Lean 4.36.0 (FINAL_AUDIT.md) |
| Mechanical manuscript checks (box/appendix generated from the Lean run, verbatim statement check before final review, mechanical-issue and resolved-issue review rules) | DONE (tests) / unverified live | 16 tests incl. tampered-hash and tampered-statement cases, using mock models and a fake `lean` binary; not yet exercised in a real research run with real Lean and real reviewers. Quoted-statement check covers Lean code quoted in verbatim/lstlisting/minted/`\texttt`/`\verb`; natural-language theorem text cannot be matched mechanically and stays with the reviewers. Duplicate detection is lexical (threshold 0.55) — paraphrases with very different wording can slip through, and that is the safe direction (they still block). |
| Mathlib | DONE (code + tests) / unverified live | `npm run mathlab -- lean setup-mathlib`: pinned workspace `~/.mathlab/lean/mathlib-v4.36.0` (Mathlib tag v4.36.0 = commit fc4f59e5, whose lean-toolchain is exactly leanprover/lean4:v4.36.0 — compatible, no downgrade; setup refuses if another Lean version answers), `lake update` + `lake exe cache get`, LEAN_PATH recorded, smoke compile, package files made read-only. Proofs are checked with plain `lean` + that LEAN_PATH in the proof's own directory; the Mathlib workspace is not in the sandbox's writable set. **Setup was not run against the real network/elan here** (tested with an injected command runner); the real-Mathlib test (a `ring` lemma passes, a wrong statement is rejected) is skipped until setup has been run on the Mac. |
| Lean feedback + automatic tactics | DONE (tests) / unverified live | After a compile failure: `exact?` / `simp?` (suggestion re-checked), `aesop` (Mathlib only), `decide`, each as a complete file through the full guard + kernel + axiom check, no model call. The next formalizer attempt gets a structured summary (line, column, message, source line, ≤3 unsolved goals per error, ≤5 errors) instead of the raw log. Automation acts on the whole goal only (not on individual `sorry` holes). With Lean/Mathlib missing, Strict mode now pauses with the install command instead of spending 4 model calls. Tested with a fake `lean`; real `exact?`/`simp?` output formats were matched against both known "Try this" styles but not observed live. |
| Literature clients | DONE | arXiv, OpenAlex, zbMATH Open, Semantic Scholar, OEIS, Crossref |
| PDF/BibTeX import into library | TODO | handoff import accepts JSON/text; PDF parsing not implemented |
| Skills (20 defaults, user install) | DONE | guidance only; no permissions |
| Local API + SSE | DONE | loopback guards verified |
| Desktop UI | DONE | all spec §20 views; screenshots taken during development |
| One-step start from source | DONE (tested on Linux; Finder double-click not tested here) | `Start MathLab.command` (double-click) / `npm run mathlab:start` → `packages/mathlab/scripts/start.sh`: Node ≥20 check (adds Homebrew/nvm paths that Finder omits), `npm ci` only if the lockfile changed, UI build only if sources are newer, opens the UI when the server answers, reuses a running instance. |
| macOS app + dmg | DONE | native Swift/Cocoa shell (Dock icon, menu, ⌘Q stops engine, SIGTERM-safe), opens the UI in the user's Edge; embedded Node + bundle; app icon; installed to /Applications; ad-hoc signed, not notarized |
| Tauri shell | BLOCKED | needs a Rust toolchain on the build machine |
| Windows x64 build | TODO | code is cross-platform (no native modules); installer and Credential Manager not done; untested on Windows |
| OpenAI-compatible endpoint | TODO | REST API exists; OpenAI-compatible shim not built (and must stay local-only) |
| Evaluation harness with metrics (§25) | DONE (mock) / unverified live | `packages/mathlab/eval/` (README there): 15 own problems (5 intro, 5 medium, 5 core-Lean), configs A/B/C, metrics, ablations (`--no-literature`, `--no-adversarial-review`, `--solvers`), JSON + Markdown summary with comparison, hard call/token/time budget, mock mode for CI; `npm run mathlab:eval`. 11 tests. **Not yet run against real models** (needs your consent and a `--max-calls` limit) and **not yet run with a real Lean**: the Lean reference proofs in the bank were not kernel-checked here. Token limit can overshoot by the calls in flight. |

## Verification log (real runs)

- 2026-11-30 19:2x — Cezar runners: real `gpt-6.2-sol` (low) and `claude-haiku-5-5` calls answered "101 OK".
- 2026-11-30 19:3x — Codex `exec` with user config loaded the user's global AGENTS.md (isolation bug found → restricted home). Then **ChatGPT Plus Codex usage limit reached** (reset "Dec 1st, 2026 2:18 AM").
- 2026-11-30 19:3x → 21:1x — `res_9bc105ac0cdd4bb9`, "Sum of the first n odd numbers", Strict Formal, Claude-only roster (labelled slots, haiku/sonnet/opus 5.5):
  planning → literature (24 real records) → Lean statement formalized + independently aligned → two solvers → adversarial review → **Lean kernel PASS** → manuscript → triple review **REVISE×3** → repair → … ;
  **Claude Pro session limit** hit at MANUSCRIPT_GENERATION → PAUSED with reset 21:00 → resumed;
  final reviewers **REJECT** manuscript v4 — correctly: a sanitizer bug had deleted the body → fixed (command-only sanitizer, structural gate, compile feedback, Lean appendix);
  process **killed** mid-FORMAL_VERIFICATION → resumed from the DB (stale lease taken over), Lean PASS again;
  **cross-process pause** honoured at the FINAL_REVIEW boundary; sandboxed Tectonic cache path bug found and fixed; PDF rebuilt in place (hash unchanged).
  **Outcome: PARTIAL_RESULT** — main result FORMALLY_VERIFIED (Lean 4.36.0, axioms propext + Quot.sound); final manuscript v7: final:claude-sonnet PASS, final:claude-opus PASS, final:claude-haiku REVISE (1 MAJOR: verification box lacked the Lean file hash) → strict triple pass NOT met; stopped by the final-review round cap of this run's small budget. Partial package: `~/.mathlab/research-projects/res_9bc105ac0cdd4bb9/exports/` (25 files incl. paper.pdf, proof.lean, manifest).

## Bugs found by real runs and fixed
1. Codex loads global AGENTS.md/skills despite `--ignore-user-config` → restricted CODEX_HOME.
2. Claude default system prompt pulls personal CLAUDE.md → isolated flags.
3. Lost updates to working-memory counters (stale snapshot saves) → atomic counter table.
4. No cross-process run exclusion → leases with heartbeat + dead-pid takeover.
5. LaTeX sanitizer deleted whole lines (body vanished) → command-only removal + structural gate.
6. Tectonic cache not writable in Seatbelt → correct cache path; infra errors no longer sent to the writer.
7. Stagnation never reset on progress; manuscript defects routed to proof repair → fixed routing.
8. Formal attempt budget not reset for a new candidate → fixed.
9. Final-review cap counted review rows instead of rounds → counts distinct manuscript hashes.
10. Export mapped reviews to gpt/gemini/claude files by substring → exact slot mapping + `final-review-<slot>.json`.
11. Verification box lacked the Lean file hash / statement-hash definition (the MAJOR issue of the last reviewer) → added; takes effect for new manuscripts.
12. Follow-up to 11: the box printed a truncated hash and was still prose → replaced by a fixed template filled from the Lean run (full hash, theorem name, verification time), checked byte-for-byte before final review; reviewers may no longer block on these items.
13. With Lean not installed, FORMAL_VERIFICATION crashed (ENOENT writing `formal-verification.json` into a directory `verifyLean` had not created) and paused the research with an error → directory created first (found by the evaluation harness).

## Next actions
0. (done) Muse email live test. Optional: ISBN resolution (Open Library) so textbook references can be verified.
1. After the Codex quota resets: run the default roster (GPT solver + Gemini handoff + Claude reviewer + triple review) end to end.
2. Evaluation harness with metrics; Mathlib setup; Tauri/Windows packaging (see DEVELOPMENT_PLAN.md).

## Experience library and GitHub research sync (branch `mathlab-2.0/experience-sync`)

| Component | Status |
|---|---|
| Experience library (SQLite, FTS, versions, uses, links), deterministic distiller, batched service | Implemented, unit-tested |
| Markdown projection `~/.mathlab/research-memory/` + MANIFEST | Implemented, tested (byte-identical regeneration, hashes) |
| Retrieval into model context (budgeted, TRUSTED/LEAD labels, untrusted wrapping) | Implemented; verified in a full mock run |
| Revocation → history, REFUTED, dependants flagged, hypergraph re-evaluated | Implemented, tested |
| `mathlab-research-memory.zip` export/import (integrity, schema, duplicates, conflicts, no auto-trust) | Implemented, tested incl. tampering |
| GitHub sync engine (modes, milestones, queue, retry, conflict, PR) | Implemented, tested against temporary local git repos with a fake gh client |
| README generator/validator for the 001 layout | Implemented, tested; also checked offline against a copy of the current 001 README (block placed inside the A063880 section, no line removed) |
| UI: Experience library page, GitHub sync page | Implemented; previewed on a copy of the local database |
| CLI: `mathlab memory …`, `mathlab github-sync …` | Implemented (not covered by automated tests) |

Not verified: a real push or PR against `Math-Eray/001` (needs the user to bind the repository and approve a push); Lean-backed `formal` milestones end-to-end with a real Lean proof; Windows/Linux zip fallback (`tar -a`).

## Research entry points and seed memory (branch `feature/recovery-and-discovery`)

| Component | Status |
|---|---|
| Repository discovery (README table / results dirs / OEIS names), recovery report (9 files), claim assessment, plan options | Implemented, tested on fixtures; run read-only on Math-Eray/001@418f8950 (5 projects; A063880: 15 imported claims, 5 open, 11 recorded failed approaches) |
| Exact checkpoint (local study / memory bundle), reconstruction, duplicate detection, continuation, sync back to the same project | Implemented, tested |
| Sandboxed Lean rebuild of a repository's own project | Implemented (explicit button); **not run** — it downloads the repository's pinned Mathlib (001 pins Lean 4.33.1) |
| Muse discovery: request, email/manual channels, timeout, retry, validation, literature/prior-work dossier, ranking, start, auto select, discovery memory | Implemented, tested with mock Muse replies and stub literature; literature check run live on a mock candidate (OpenAlex + zbMATH answered, arXiv/Semantic Scholar did not) |
| Real Muse round trip | **Not verified** (needs the user's Muse email bridge) |
| Seed memory v1 | Imported into `~/.mathlab/mathlab.db`: 1,345 entries (396 Mathlib theorems re-checked with Lean 4.36.0 / Mathlib v4.36.0, 949 unverified leads), 5,096 problems indexed (1,887 open). Reports in `docs/memory-seed/`; zip in `~/.mathlab/seed/v1/` |
| Mathlib setup | Fixed two bugs that made `lean setup-mathlib` always fail (smoke file imported a removed module; status flagged optional LEAN_PATH entries) |
| UI redesign (portfolio style), three entry points, evidence drawer, stat strip, timeline, narrow-window drawer | Implemented; previewed in light/dark and at 375 px |

## Study chat, per-step models, live activity (branch `feature/study-chat-models`)
- Study chat (`src/engine/chat.ts`, `/research/:id/chat`): background answers from the chosen provider with bounded study context; repository/literature text is wrapped as untrusted. Researcher guidance is stored in the study and injected into every later step's context. Tested with mock providers. Verified with one real Claude Opus 5.5 answer on a copy of the local database.
- Per-step model picker beside the route, and live activity (internal step, model, elapsed time, streamed output, sub-steps). Model changes are allowed while a study runs. Previewed.
- `/research/:id/sources`: experience entries used, skills, strategy version and policy.
- Fixes:
  - Studies created from “Continue from GitHub” and “Discover with Muse” now get the Settings defaults and the released strategy, like Custom studies.
  - Experience retrieval ignores generic words; it matches on shared content terms, or on a single rare mathematical term.
