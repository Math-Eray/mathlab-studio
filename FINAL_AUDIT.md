# MathLab Studio 2.0 — final scientific and engineering audit (Phase 7)

Date: 2026-12-01. Commit audited: `main` after PR #9 plus the Phase 7 branch. Directive §25 Phase 7, §26, §27.
Status words as in IMPLEMENTATION_STATUS.md: **DONE**, **PARTIAL**, **BLOCKED** (needs something outside the code), **TODO**.

Where this audit ran: a Linux cloud workspace with **real Lean 4.36.0** (kernel only, no Mathlib) and **no model
logins**. Everything below that says "mock" used the test providers, which are labelled as mock in every report.

## 1. Phase 7 checks

| Check | Result | How to reproduce |
|---|---|---|
| Full test suite with real Lean | **193 passed, 1 skipped** (the skip needs real Mathlib) | `npm run test:mathlab` with `lean` on PATH or in `~/.elan/bin` |
| Typecheck, web build, `npm ci` with npm 10 | pass | `npm run typecheck && npm run build`; `npm ci` |
| Verifier trust suite, real Lean kernel | **false acceptance 0/24** (95 % Wilson CI 0–13.8 %), **false rejection 0/5** (CI 0–43.5 %), 0 undecided | `npm run mathlab:eval -- --config T` |
| Mock suite with the real Lean kernel | formal verification 5/5 for B and C (A: 3/5); strict solve rate A 11/15, B/C 13/15 — **mock models**, measures plumbing only | `npm run mathlab:eval -- --mock --suite full --config B` |
| Reproducibility | two runs of the same mock configuration give identical per-problem status and call counts | run the command above twice, compare `results.json` |
| Performance (no models) | see §3; one quadratic hot path found and fixed | `node --no-warnings --import tsx packages/mathlab/scripts/perf.ts 2000` |
| UI, real browser + real server (demo data) | **UI SMOKE: OK** — 9 pages, 5 flows, no page errors | `sh packages/mathlab/scripts/demo.sh` then `python3 packages/mathlab-web/scripts/ui-smoke.py` |
| Dependency audit | **0 vulnerabilities** after upgrades (was 1 high + 2 moderate in production deps: nodemailer SMTP injection, hono, @hono/node-server; plus dev-tool advisories in vitest/nanoid/postcss) | `npm audit` |
| Independence | no import from any cezar package (the packages are gone since Phase 1c); `test/independence.test.ts` passes | `npm run test:mathlab` |
| Licences | unchanged since Phase 5 audit (LICENSE_AUDIT.md): MIT project licence, upstream MIT notice kept, miniF2F-lean4 dataset MIT with its LICENSE shipped | — |

## 2. Defects found by this audit (all fixed, with tests)

1. **Lean equivalence could certify a narrowed statement (correctness, high).** The first run of the real-Lean
   equivalence test showed that automation proves `P₁ ↔ P₂` whenever both sides are true on their own — e.g. the
   locked `∀ n, 1 ≤ n → 0 < n` was "equivalent" to the narrowed `∀ n, 2 ≤ n → 0 < n`. Every two true propositions
   are logically equivalent, so such a proof says nothing about whether one formalization means the same as the other.
   Fix (`tools/lean-equivalence.ts`): before trying automation, the same automation tries to prove each side alone; if
   either side falls, automation-based equivalence is refused and the result is `TRIVIAL` (not evidence; the
   independent-formalization check then falls back to the AI cross-check exactly as for `NOT_PROVED`). `Iff.rfl`
   (definitional equality) is still accepted. Test: `test/formal-trust.test.ts` (real Lean).
   Residual limitation: statements that automation cannot prove alone but that are nevertheless both true can still
   be proved "equivalent" by a cleverer tactic; the tactic list is deliberately weak (DECISION_LOG D-025).
2. **"No Lean" tests ran against a real Lean (test correctness).** The tests detected Lean via `PATH` only, while the
   code also finds `~/.elan/bin/lean`; on a machine with elan but without PATH set, the "no Lean" branch was tested
   against a working Lean and failed. The tests now use the code's own resolver (`leanBinary()`).
3. **Hypergraph insertion was quadratic (performance).** `recompute` walked and re-evaluated the whole upward closure
   after every change, even when nothing changed: building a 2000-lemma chain took 200 s (100 ms per node and
   growing). Rewritten as ordered incremental propagation: non-forced changes (new route, new evidence, failed route)
   stop at once when the node's level does not change; forced changes (refutation, revision) propagate in dependency
   order and skip targets none of whose inputs changed. Results are unchanged: a differential test compares the stored
   levels with a from-scratch fixpoint after each of 320 random operations on 8 random DAGs
   (`test/hypergraph.test.ts`). Now 1.2–1.9 ms per node up to 10 000 nodes (§3).
4. **Vulnerable dependencies** (see §1). nodemailer 7 → 10 (Gmail bridge only uses `createTransport`/`sendMail`;
   tests pass). npm 10's `edgesOut` crash on this lockfile was worked around by regenerating the lockfile with npm 11;
   `npm ci` with npm 10 (CI) was checked on a clean copy.

## 3. Performance (Linux VM, Node 22, no models)

| Operation | n = 500 | n = 2 000 | n = 10 000 |
|---|---|---|---|
| build a chain of n lemmas (node + route each) | 0.65 s (1.3 ms/node) | 2.5 s (1.2 ms/node) | 19.3 s (1.9 ms/node) |
| — before the fix | 13.3 s (26.6 ms/node) | 199.8 s (99.9 ms/node) | not finished in 10 min |
| establish the deepest leaf → root established | 0.23 s | 0.82 s | 5.4 s |
| refute the leaf → whole chain withdrawn | 0.26 s | 1.1 s | 5.4 s |
| snapshot / rollback | 17 / 40 ms | 79 / 190 ms | 0.41 / 0.96 s |
| cross-research reuse lookup | 0.3 ms | 0.3 ms | 0.3 ms |
| action ledger: n model-call records / full audit | 0.5 s / 22 ms | 1.5 s / 35 ms | 8.7 s / 0.26 s |

A real research run has tens to a few hundred nodes and actions; model calls (seconds to minutes each) dominate by
orders of magnitude. The UI graph view was not measured at these sizes (MASTER_PLAN: very-large-graph UI work not done).

## 4. Forbidden problems (§26)

| Item | Finding |
|---|---|
| Fake agent / provider integration | Providers are the official CLIs or APIs; mock providers only under `MATHLAB_TEST=1` and labelled `mock` in every report and the demo |
| Fake benchmark / fabricated performance claims | No real-model number is claimed anywhere; every mock result is labelled as such; strict solve rate counts undecided as unsolved |
| Fake Lean verification / hardcoded success | Lean results come from the kernel with statement lock, guards and axiom check; trust suite measured with real Lean (§1); the equivalence hole found in §2.1 is closed |
| Fake math result / one formal proof reported as all claims | Evidence labels separate FORMAL / REVIEWED / MODEL_CLAIM per claim; certificates say what the Lean proof covers and what it does not |
| Fake citation | References without DOI/arXiv resolution stay UNVERIFIED |
| Fake progress | Status files use DONE/PARTIAL/BLOCKED/TODO; this audit downgrades nothing it did not re-run, and lists what it could not run (§5) |
| Unauthorized API usage | Subscription Mode refuses API slots; no automatic fallback; no paid call was made by this audit |
| Fabricated originality / superiority claims | ORIGINAL_CONTRIBUTIONS.md and COMPETITIVE_RESEARCH.md make no performance comparison with AlphaProof, Aristotle, Aletheia or others; none can be made without experiments |
| Hidden mock data | Demo uses a separate home (`~/.mathlab-demo`) and a "mock data" banner |

## 5. Acceptance criteria (§27)

Summary: 12 DONE (several "engine" — mechanics tested, real-model benefit not measured), 5 PARTIAL, 2 TODO, and #10 split
(budget mechanics DONE, effectiveness TODO).

| # | Criterion | Status | Evidence / reason |
|---|---|---|---|
| 1 | Runs research independently of the cezar runtime | **DONE** | standalone repo since Phase 1c; independence test |
| 2 | Real, authorised multi-vendor models | **PARTIAL** | Claude (full real run), Codex (real calls), Gemini via agy (real structured call), Muse (live email bridge). A real multi-vendor end-to-end run with a GPT solver is still pending (quota at the time) |
| 3 | Several parallel research branches | **DONE** | branch manager + kernel-enforced branch budgets (Phase 2b tests) |
| 4 | Dynamic decomposition | **DONE (engine)** | lemma decomposition, AND-routes, local repair (Phase 3a); benefit not measured with real models |
| 5 | Proof and counterexample search | **DONE (engine)** | multi-strategy lemma proving, sandbox-confirmed counterexamples |
| 6 | Reuse of verified knowledge | **DONE** | cross-research reuse by canonical statement + signature; knowledge banks with tiers and revocation |
| 7 | Detect and repair wrong proofs | **DONE (engine)** / real-run evidence from v1 | adversarial review, targeted repair; observed in a real v1 run |
| 8 | Real Lean/Mathlib verification | **PARTIAL** | real Lean kernel: DONE (this audit, trust suite, full test suite). Mathlib: code and tests with an injected runner; the real-Mathlib test still needs `lean setup-mathlib` on the Mac |
| 9 | Detect semantic changes of statements | **DONE** | firewall gates, statement-context guard, blind back-translation, Lean equivalence with triviality check (§2.1) |
| 10 | Effective scheduling under budget | **DONE (mechanics)** / effectiveness **TODO** | budgets enforced; `best-first` vs `v1-linear` effectiveness needs real-model runs |
| 11 | Recover from interruptions and crashes | **DONE** | pause/resume in-process, cross-process and after a hard kill (real run) |
| 12 | Complete research evidence | **DONE** | ActionRecord ledger on a hash-chained append-only log; evidence ledger with root hash |
| 13 | Reproducible research package | **DONE** | packages with manifest and hashes; `verify-package`; tamper tests |
| 14 | Real mathematical benchmark | **PARTIAL** | miniF2F-lean4 imported with splits and held-out lock; trust suite run with real Lean; **real-model runs BLOCKED here** (need the user's signed-in CLIs) |
| 15 | Fair comparison with MathLab 1.0 | **PARTIAL** | paired design (same problems, budget, McNemar + bootstrap) implemented and tested; real results pending (#14) |
| 16 | Measured benefit of strategy optimisation | **TODO** | release process refuses mock evaluations by design; needs real-model runs |
| 17 | Professional, stable desktop experience | **PARTIAL** | UI smoke OK; macOS app built in v1; notebook / literature / manuscript redesigns and keyboard audit not done |
| 18 | Licence, provenance and security audit | **DONE** | LICENSE_AUDIT, PROVENANCE, SECURITY_AUDIT S-1…S-11, `npm audit` clean |
| 19 | Separate verified from unverified progress | **DONE** | evidence levels and labels, `mainResultStatus`, certificates |
| 20 | Competitive advantage in measured dimensions | **TODO** | no experiment compares MathLab with another system; no such claim is made |

## 6. What has to happen next (outside this workspace)

On the user's Mac, where the model CLIs are signed in:

```sh
cd ~/Desktop/MathLab-Studio && git pull && npm ci
npm run mathlab -- lean setup-mathlib            # once; enables the real-Mathlib test and Mathlib proofs
npm run test:mathlab                              # expect 0 skipped after Mathlib setup
npm run mathlab:eval -- --config T                # trust suite on the Mac's Lean
sh packages/mathlab/scripts/arena.sh dev 40 --yes # real models, hard limit ≤ 160 calls; paired v1 vs v2 reports
```

The held-out miniF2F test split is run once, at the very end, with `--final-test`. Criteria 14–16 and 20 can only
move after these runs.
