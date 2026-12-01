# AGENTS.md — working in MathLab Studio

MathLab Studio is a fork of cezar (upstream guide: `docs/upstream/cezar-AGENTS.md`, which still
applies to `packages/cezar`, `packages/web`, `packages/desktop`). MathLab code lives in
`packages/mathlab` (engine, server, CLI) and `packages/mathlab-web` (desktop UI).

Before changing anything, read `IMPLEMENTATION_STATUS.md` (current state and BLOCKED items),
`ARCHITECTURE.md` (invariants) and `SECURITY.md`.

Rules:
- Never weaken an invariant listed in ARCHITECTURE.md ("Key invariants") without a test proving
  the new behaviour and a note in IMPLEMENTATION_STATUS.md.
- No model output may move the state machine: transitions live in `engine/states.ts`.
- Never add an automatic provider fallback, never hard-code model ids into the workflow
  (defaults live in `providers/registry.ts` and are user-editable), never mark mock output as real.
- Mock providers are for tests only (`MATHLAB_TEST=1`).
- Keep upstream cezar files unmodified where possible so upstream merges stay clean.
- Verify with: `npm run test:mathlab`, `npx tsc -p packages/mathlab/tsconfig.json`,
  `npx tsc --noEmit -p packages/mathlab-web/tsconfig.json`, `npm run build:mathlab-web`.
- Commits are authored as the repository owner; no AI attribution lines.
