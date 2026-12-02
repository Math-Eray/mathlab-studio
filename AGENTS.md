# AGENTS.md — working in MathLab Studio

MathLab Studio is a standalone repository (it began as a fork of cezar; since MathLab 2.0 Phase 1c
no cezar code is left — see `NOTICE` and `docs/upstream/`). Code lives in `packages/mathlab`
(engine, server, CLI, eval) and `packages/mathlab-web` (desktop UI). The 2.0 plan is `MASTER_PLAN.md`
(spec: `MathLab_Studio_2.0_Master_Prompt.md`); decisions go into `DECISION_LOG.md`.

Before changing anything, read `IMPLEMENTATION_STATUS.md` (current state and BLOCKED items),
`ARCHITECTURE.md` (invariants) and `SECURITY.md`.

Rules:
- Never weaken an invariant listed in ARCHITECTURE.md ("Key invariants") without a test proving
  the new behaviour and a note in IMPLEMENTATION_STATUS.md.
- No model output may move the state machine: transitions live in `engine/states.ts`.
- Never add an automatic provider fallback, never hard-code model ids into the workflow
  (defaults live in `providers/registry.ts` and are user-editable), never mark mock output as real.
- Mock providers are for tests only (`MATHLAB_TEST=1`).
- Every model call and tool call goes through the ActionRecord ledger (`engine/actions.ts`); do not
  call a provider or a tool around it.
- Verify with: `npm run test:mathlab`, `npm run typecheck`, `npm run build` (CI runs the same).
- Commits are authored as the repository owner; no AI attribution lines.
