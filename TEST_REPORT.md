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

## Phase 1 — 2026-12-01 (branch `mathlab-2.0/phase-1`)

| Check | Environment | Result |
|---|---|---|
| `npm run test:mathlab` | Linux container, Node 22, uv + SymPy, codex-cli 0.172.0 and Claude Code 2.1.334 installed (not signed in), no Lean | 111 passed, 1 skipped (real-Mathlib) |
| same with `MATHLAB_UV_BIN=` (no uv) | | 111 passed, 1 skipped |
| `vitest --root packages/mathlab` + `tsc` with `packages/cezar` and `packages/contract` **deleted** | | 111 passed, 1 skipped; tsc pass |
| `npx tsc -p packages/mathlab/tsconfig.json`, `npx tsc --noEmit -p packages/mathlab-web/tsconfig.json`, `npm run build:mathlab-web` | | pass |
| Live discovery (`npm run smoke -w packages/mathlab`) | no model call | claude: 5 models (default, opus, fable, sonnet, haiku); codex: 11 models |
| Mock eval, suite `full`, the four Phase 0 configs | same flags as `eval/baselines/v1.0-mock` | identical: A 8/12 · 15 calls; B 8/10 · 17 calls; C escalate+final:claude 8/10 · 80 calls; C parallel+triple 8/10 · 115 calls |

New tests:
- `independence.test.ts`: Claude/Codex discovery parsers against recorded CLI output; hidden-model skipping and
  paging de-dup; restricted home (config, auth symlink only to a regular file, env keeps PATH/HOME/CODEX_HOME/LANG
  only); live: `codex features list` shows the required features off; live discovery for both CLIs; import closure
  has no cezar path.
- `actions.test.ts`: one ActionRecord per model call attempt (incl. a schema failure) and per tool call; closed
  actions immutable/undeletable; forged row detected by `verify`; usage limit recorded as BLOCKED; **replay**: a fresh
  engine fed only the recorded outputs reaches the same state with the same action sequence and output hashes.
- `engine.test.ts` D-011: a reworded objection in the second adversarial review stays REVISE (fails on the old code,
  where it became PASS).
- `eval.test.ts`: `--final-reviewers` with an unknown slot is refused (S-7).

Not verified here: the restricted home with a signed-in Codex account and a real `codex exec` call (needs the user's
Mac); real-model baselines (D-002).

## Phase 1c — standalone repository, 2026-12-01 (branch `mathlab-2.0/phase-1c`)

Tree after removing cezar: 2 workspaces (`packages/mathlab`, `packages/mathlab-web`), 203 installed packages.

| Check | Result |
|---|---|
| `npm ci` from an empty `node_modules` | pass (lockfile pruned of the removed workspaces) |
| `npm run typecheck` (engine + web) | pass |
| `npm run test:mathlab` and root `npm test` | 111 passed, 1 skipped |
| `npm run build` (web UI) | pass |
| esbuild engine bundle (as `package-macos.sh`) + `node mathlab.mjs providers` | builds and runs |

The new `.github/workflows/ci.yml` runs the same steps on every PR to `main`; CodeQL kept.

## Phase 2a — research hypergraph, 2026-12-01 (branch `mathlab-2.0/phase-2`)

| Check | Result |
|---|---|
| `npm run test:mathlab` | 128 passed, 1 skipped |
| `npm run typecheck`, `npm run build` | pass |
| Mock eval, `full` suite, four Phase 0 configs | identical to v1.0 baseline (15 / 17 / 80 / 115 calls; same pass counts) |

New tests:
- `hypergraph.test.ts` (12): AND needs all premises and step evidence; OR any route, strongest level; multi-level
  incremental propagation; failed route never refutes, other routes still establish; all routes failed → OPEN;
  refutation needs ≥ COMPUTATIONAL, refuted premise fails its routes but not their targets, hypotheses not refutable;
  revision → SUPERSEDED/STALE/NEEDS_REVERIFICATION and re-establishment on the new version; direct and indirect cycle
  rejection; de-duplication (whitespace-insensitive, case- and signature-sensitive) with shared sub-goal propagation;
  content-addressed snapshots; cross-research reuse only with identical signature and only of established nodes.
- `research-graph.test.ts` (5): happy path establishes the main statement at REVIEWED through the reviewed route
  (planned decomposition stays OPEN); repair → first route FAILED with the review reason, repair route ESTABLISHED and
  linked by `repairs`; exhausted repairs leave the statement OPEN; confirmed counterexample → REFUTED with a
  COMPUTATIONAL counterexample node; v1 migration lossless (node/edge counts, every v1 id present, GIVEN hypotheses,
  idempotence guard); the API serves the graph.

## Phase 2b — scheduler, branches, rollback, 2026-12-01 (branch `mathlab-2.0/phase-2`)

| Check | Result |
|---|---|
| `npm run test:mathlab` | 137 passed, 1 skipped |
| `npm run typecheck`, `npm run build` | pass |
| Mock eval `full`, config C, `--search-policy v1-linear` vs `best-first`, parallel+triple and escalate+final:claude | identical (8/10 passed; 115 and 80 calls); scheduler never fired: 0 of 15 adversarial reviews failed on this suite |

New tests: `scheduler.test.ts` (7) — action enumeration (plan routes excluded), all score terms logged, diversity and
repeat-risk terms, policy choice, exhausted branches excluded; branch expansion and per-branch budgets enforced;
engine: on a two-solver run with a failing first review, `v1-linear` repairs and `best-first` reviews the other
candidate on a new branch (one call fewer, decision logged, both establish the statement in the graph); without an
alternative `best-first` repairs like v1; a branch budget of 1 stops the research (`scheduler.exhausted`); rollback via
the API restores the decision snapshot and is ledgered; rollback refused while running. `hypergraph.test.ts` (+2):
revision re-verifies only dependents; rollback reproduces the snapshot hash and can be undone.

## Phase 3a — context engine, local repair, strategy memory, 2026-12-01 (branch `mathlab-2.0/phase-3`)

| Check | Result |
|---|---|
| `npm run test:mathlab` | 150 passed, 1 skipped |
| `npm run typecheck`, `npm run build` | pass |

New tests (`lemma-search.test.ts`, 13): context engine keeps protected items, adds only established premises,
includes failed attempts, tracks undefined symbols, raises ContextOverflow instead of truncating; strategy memory
exclusion/deprioritisation/ranking and counterexample-first; local repair proves + reviews only the flagged lemma and
merges (no full repair, one adversarial review); a rejected lemma proof rotates strategy with the failure in context;
a suspected-false lemma gets a counterexample hunt, a sandbox-confirmed one refutes the lemma and falls back to repair
(theorem not refuted); "no counterexample" → Experiment without evidence; attempt limit → fallback and not offered
again; non-local objection → v1 repair; v1-linear never does lemma work; S-8 pinned; measured context sizes
(477 vs 1,760 tokens, same calls). Scheduler tests now use a proof-step objection so they keep testing repair vs
alternatives.

## Phase 3b — routing and knowledge banks, 2026-12-01 (branch `mathlab-2.0/phase-3`)

| Check | Result |
|---|---|
| `npm run test:mathlab` | 160 passed, 1 skipped |
| `npm run typecheck`, `npm run build` | pass |
| Mock eval `full`: A, B, C escalate+final:claude, C parallel+triple, C escalate + best-first | 15 / 17 / 80 / 115 / 80 calls, same pass counts as the v1.0 baseline |

New tests (`routing.test.ts`, 10): static = roster order; API slots excluded in subscription and hybrid mode;
calibrated follows verified outcomes with domain → task scoping; rule-based; Thompson reproducible and exploring less
with more evidence; synthetic two-arm simulation (static 70 / calibrated 113 / Thompson 107 of 200); engine: escalate +
calibrated starts with the better-recorded solver and records the review outcome, static logs no routing; knowledge
banks: tiers, frontier, exact-first search, revoke hides from search and reuse (and unrevoke restores), strategy list /
delete / export through the API.

## Phase 4 — mathematical trust, 2026-12-01 (branch `mathlab-2.0/phase-4`)

| Check | Result |
|---|---|
| `npm run test:mathlab` (with and without uv) | 174 passed, 2 skipped (real Mathlib; real-Lean equivalence — run on the user's Mac) |
| `npm run typecheck`, `npm run build` | pass |
| Mock eval `full`, four Phase 0 configs | identical to v1.0 (15 / 17 / 80 / 115 calls); the eval supplies the locked statement, so alignment adds no calls there |

New tests: `evidence.test.ts` (4) — labels for a reviewed/approved run, ledger trace and record hashes (immutable
reviews, edited candidate detected), package export + `verifyPackage` detects edited, unlisted and forged files,
labels follow invalidation, REFUTED and FORMALLY_VERIFIED (AI-aligned qualifier), evidence API. `formal-trust.test.ts`
(11, 1 needs Lean) — statement-context guard rules, guard stops verifyLean before Lean, theorem→proposition, IDENTICAL /
NO_LEAN, real-Lean equivalence (skipped here), blind back-translation by another provider without the original,
a differing back-translation stops for a person and confirmation records a human basis, `ai-single`, independent
formalization identical vs cross-checked, certificate content and hash. `lemma-search.test.ts`: S-8 now closed
(firewall sends the candidate back; no manuscript).

## Phase 5 — benchmark arena and strategy release, 2026-12-01 (branch `mathlab-2.0/phase-5`)

| Check | Result |
|---|---|
| `npm run test:mathlab` | 186 passed, 2 skipped (need real Lean) |
| `npm run typecheck`, `npm run build` | pass |
| Mock eval `full`, four Phase 0 configs | same calls as v1.0 (15 / 17 / 80 / 115); strict solve rate 8/15 each |
| Trust suite `--config T` (no Lean) | 0/22 attacks accepted; 7 undecided |

New tests (`arena.test.ts`, 12): Wilson / McNemar / bootstrap values; miniF2F import (488, splits, provenance, licence,
Mathlib flag); held-out refusal and explicit access; Lean file assembly from the problem preamble; strict metrics count
unrun/undecided/errors; paired comparison; trust suite has no false acceptance and catches a lax verifier; CLI refuses
held-out without `--final-test`, logs it, aggregates `--repeats`, `--paired` report; release: protected/unknown/invalid
parameters refused, candidate → gates → human approval → production → `policyFrom` defaults → rollback, gate failures
(lost problem, false acceptance, cost), mock never released, runner refuses held-out, CLI end to end (mock).

## Phase 6 — workspace, 2026-12-01 (branch `mathlab-2.0/phase-6`)

| Check | Result |
|---|---|
| `npm run test:mathlab` | 190 passed, 2 skipped |
| `npm run typecheck`, `npm run build` | pass |
| UI smoke (`packages/mathlab-web/scripts/ui-smoke.py`, headless Chrome against the real server on demo data) | 14/14: 9 pages without page errors; hypergraph draws; paired comparison; mode preset; knowledge revoke/restore |
| Manual walkthrough (screenshots, light/dark, zh/en) | hypergraph selection + highlight, evidence, observatory, arena, strategy lab; create a study with Deep Solve through the form (config verified via API); snapshot rollback through the button (main ESTABLISHED → OPEN as recorded before the decision) |

New tests: `workspace-api.test.ts` (4) — modes (available presets, explicit values win, unavailable refused with
reason, no mode keeps defaults), observatory endpoints, arena listing by run id (path traversal → 404) and paired
comparison, strategy approval/rollback refusals. Known environment-only issue: the GitHub project list on the desk
returns 502 without a `gh` login.

## Phase 7 — final audit, 2026-12-01 (branch `mathlab-2.0/phase-7`)
- With real Lean 4.36.0 (cloud workspace): `npm run test:mathlab` **193 passed, 1 skipped** (real Mathlib). Typecheck and
  web build pass; `npm ci` with npm 10 passes on a clean copy.
- New tests: real-Lean equivalence rejects a narrowed statement as `TRIVIAL` and reports two different non-trivial
  statements as `NOT_PROVED`; hypergraph differential test (8 random DAGs × 40 random operations vs a from-scratch
  fixpoint) and a chain-scaling test.
- Fixed: "no Lean" tests now use the code's Lean resolver, so they cannot run against a real Lean in `~/.elan/bin`.
- UI smoke (real Chrome + demo server): OK. Trust suite with real Lean: FAR 0/24, FRR 0/5. Details: FINAL_AUDIT.md.

## English-only interface, 2026-12-02 (branch `english-only`)
- `test/english-ui.test.ts`: no Chinese text in the web UI sources, the engine (outside the four input parsers) or the macOS app;
  the input parsers use Chinese only inside regular expressions.
- Real browser on demo data: all 25 routes (12 pages + 13 study tabs) scanned for Chinese in visible text, titles, labels,
  placeholders and options — none found. UI smoke: OK (its "new research" step now opens `#/new/custom`, the page that
  moved in PR #13).
