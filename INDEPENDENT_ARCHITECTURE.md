# Independent architecture

What "independent of cezar" means for MathLab, measured and planned. Design detail: `ARCHITECTURE_V2.md`;
steps: `MIGRATION_PLAN.md` § Cezar independence plan; evidence: `PROVENANCE.md`.

## Current dependency on cezar (2026-12-01)
- **Code:** three imports in the provider layer → 33 cezar files (~7.8k lines) bundled into the engine.
- **Build/CI:** MathLab lives in cezar's npm workspace and CI; cezar's suites run on every MathLab change.
- **Runtime concepts:** none beyond the three imports — MathLab's state machine, store, sandbox, tools, verifiers,
  server and UI are its own code.

## Target
1. `packages/mathlab` imports nothing from cezar (Phase 1a) — enforced by a test that runs the import-closure script
   on MathLab's entry points and fails on any path under `packages/cezar` or `packages/contract`.
2. MathLab tests and the macOS bundle build with cezar absent (Phase 1b).
3. Repository layout decided with the user (D-004): standalone, done in Phase 1c; cezar's history, licence and attribution preserved.

## Kept on purpose
Ordinary third-party components (React, SQLite via `node:sqlite`, Lean, Mathlib, SymPy, hono, zod) — independence does
not mean re-implementing mature libraries (Directive §1).
