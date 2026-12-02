# Test report

## Phase 0 baseline — 2026-12-01, commit `ef0a4bd` (branch `baseline/mathlab-v1.0`)

| Check | Environment | Result |
|---|---|---|
| `npm run test:mathlab` | Linux container, Node 22, uv + SymPy provisioned, no Lean | 95 passed, 1 skipped (real-Mathlib test: needs `setup-mathlib`) |
| `npm run test:mathlab` with `uv` removed from PATH | same, simulating CI | 95 passed, 1 skipped (python3 fallback from ef0a4bd) |
| `npx tsc -p packages/mathlab/tsconfig.json` | | pass |
| `npx tsc --noEmit -p packages/mathlab-web/tsconfig.json` | | pass |
| `npm run build:mathlab-web` | | pass |
| GitHub CI on `ef0a4bd` | Actions: Scope, CodeQL, typecheck/build/E2E/package, webhook ownership ×3 OS, server & cockpit unit suites ×3 | **all green** |
| User's Mac (macOS, real Lean 4.36.0) | `Install MathLab.command`, commit `dc3b76f` | 93 passed, 1 skipped incl. real Lean kernel test |

### Earlier CI failures (resolved)
- `dc3b76f`, `ef43da9`: "Server and cockpit unit suites" failed in `test/{engine,lean-tools,mechanical,policy}.test.ts`
  because the CI runner has no `uv` → every SymPy step paused the research. Fixed by `ef0a4bd` (sandboxed `python3`
  fallback). One upstream cezar test (`opencode-v2-runner` interrupt) also failed once and passed on re-run — flaky,
  outside MathLab.
- `dc3b76f`: CodeQL "incomplete string escaping" in `engine/mechanical.ts` → fixed by `ef43da9` (Copilot autofix).

## Phase 0 changes
- `eval/run.ts`: relative `--out` now resolves against the directory where `npm run` was invoked (`INIT_CWD`), not the
  package directory (bug found while saving the baseline). Covered by the existing eval tests + manual check.
