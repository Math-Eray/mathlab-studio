# Development Plan

| Phase | Scope | State |
|---|---|---|
| 0 Audit | candidates, providers, licenses, architecture | Done (BASE_PROJECT_AUDIT, PROVIDER_COMPATIBILITY, LICENSE_REVIEW, ARCHITECTURE) |
| 1 Providers | Claude CLI, Codex CLI, Gemini API, Meta API, handoff, policy gate | Done; Gemini/Meta API untested live (no keys) |
| 2 Core workflow | planner, literature, parallel solvers, reviewer, repair, state machine | Done; real Claude-only E2E run |
| 3 Memory | SQLite, checkpoints, failure memory, proof graph, context, retrieval, recovery | Done (lexical vectors, no neural embeddings) |
| 4 Math engine | Lean 4 (core), SymPy/Z3, counterexamples, formalization loop | Done; Mathlib project setup not automated |
| 5 Final pipeline | manuscript, triple review, novelty, citations, approval, export | Done |
| 6 Desktop | UI, `.app`/`.dmg` | Done (launcher app); Tauri shell + Windows installer pending |
| 7 Hardening | tests, security, recovery, packaging | Partial — see IMPLEMENTATION_STATUS |

## Next steps (priority order)
1. Full default-roster E2E once the Codex quota resets (GPT solver + Gemini handoff + Claude reviewer).
2. Evaluation harness: datasets A–M as fixtures with metrics (False Proof Acceptance Rate first).
3. `mathlab lean setup-mathlib` (pinned Mathlib + cache) and Mathlib search tool.
4. Tauri shell (reuse `packages/desktop`), notarized builds, Windows x64 installer + Credential Manager.
5. Docker sandbox backend for non-macOS hosts.
6. PDF/BibTeX import into the Literature Library; zbMATH formula search.
7. Neural embeddings (optional, local) for semantic retrieval.
