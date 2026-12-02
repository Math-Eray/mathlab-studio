# Decision log

| ID | Date | Decision | Why | Status |
|---|---|---|---|---|
| D-001 | 2026-12-01 | v2 work starts from PR #1 head `ef0a4bd` (incl. Gemini's commits), on branch `mathlab-2.0/phase-0`; PR #1 is not modified | user instruction ("use Gemini's new PR as the base"); avoid conflicts with the concurrent Gemini session | done |
| D-002 | 2026-12-01 | Real-model baselines | user approved 2026-12-01 ("可以，一直都可以"). Must run on the user's Mac (the cloud workspace has no signed-in CLIs); every run still uses an explicit hard `--max-calls` (Directive §5.3) | approved — pending a run on the Mac |
| D-003 | 2026-12-01 | Keep TypeScript/React stack; no Rust rewrite | Directive §20; no measured need | done |
| D-004 | 2026-12-01 | How to end the cezar fork layout (keep packages in repo vs standalone MathLab repo) | user chose a standalone repository (2026-12-01, "独立仓库"). Done in place: `Math-Eray/mathlab-studio` is not a GitHub fork, so the cezar packages and tooling were removed from it (Phase 1c); git history, cezar's licence (`docs/upstream/cezar-LICENSE`) and the attribution in `NOTICE` are kept | done (Phase 1c) |
| D-005 | 2026-12-01 | Independence = re-implement the 3 imported cezar capabilities from public CLI behaviour, never by copying/renaming cezar source | Directive §1 items 1–5 | planned (Phase 1a) |
| D-006 | 2026-12-01 | v1 linear flow is kept as a selectable baseline policy | Directive §18 requires MathLab 1.0 as a baseline | planned |
| D-007 | 2026-12-01 | External code reuse only from repos with a verified permissive licence (MIT/Apache/BSD); repos with no LICENSE file are treated as not reusable | Directive §1, §2 | in force |
| D-008 | 2026-12-01 | Learned routing / strategy evolution only after the Arena can measure it on a held-out set | Directive §5.2, §16 | in force |
| D-009 | 2026-12-01 | Gemini's python3 fallback (ef0a4bd) is kept; its results must record interpreter/package versions and are not "exactly computed" unless pinned | reproducibility (SECURITY_AUDIT S-1) | planned (Phase 1) |
| D-010 | 2026-12-01 | Hackathon (FRONTIER//26) contribution tracking | user: not needed ("不用管这个") | closed |
| D-011 | 2026-12-01 | Resolved-issue dedup applies to **final review only**; adversarial review no longer downgrades/hides re-raised issues | user delegated the decision; adversarial review is the correctness gate — a repeated objection must keep blocking (SECURITY_AUDIT S-4) | done (Phase 1) |
| D-012 | 2026-12-01 | Copyright holder of MathLab's own code: Ray Tian and Eric Zuo | user answer | done (`packages/mathlab/LICENSE`, `NOTICE`) |
| D-016 | 2026-12-01 | Phase 2b ships the graph scheduler behind `searchPolicy` with default `v1-linear`; `best-first` is opt-in | Directive §5.2: the score is an unvalidated initial design; on the mock suite it cannot be measured (no failed reviews). Default changes only with benchmark evidence | done; revisit in Phase 5 |
| D-015 | 2026-12-01 | Hypergraph semantics: evidence order NONE < MODEL_CLAIM < REVIEWED < COMPUTATIONAL < SOURCE < FORMAL < GIVEN; "established" threshold REVIEWED (configurable); route level = min(step, premises); routes need their own step evidence; `requires` cycles rejected (equivalences are binary edges, not mutual routes); refutation needs ≥ COMPUTATIONAL; definitions/hypotheses are GIVEN and not refutable; statement identity includes the signature (definitions + assumptions); in 2a the graph is recorded next to the v1 decisions | Directive §4: a failed route must not refute; reuse only when premises/definitions match; no circular justification. Recording first and deciding later keeps the v1 baseline comparable | done (Phase 2a); threshold and order revisited with benchmark data in Phase 5 |
| D-014 | 2026-12-01 | The ActionRecord ledger reuses the existing `events` table (append-only by trigger, hash-chained) instead of a second `ledger_events` table; `actions` rows are immutable once closed | one chain to verify; the v1 chain was already tested; a second chain could drift | done (Phase 1) |
| D-013 | 2026-12-01 | "Open Math Harness" = `openmathmodel/open-math-harness` (Apache-2.0, Rust) | found by search | done (COMPETITIVE_RESEARCH) |

## Open questions for the user
None.
