# Decision log

| ID | Date | Decision | Why | Status |
|---|---|---|---|---|
| D-001 | 2026-12-01 | v2 work starts from PR #1 head `ef0a4bd` (incl. Gemini's commits), on branch `mathlab-2.0/phase-0`; PR #1 is not modified | user instruction ("use Gemini's new PR as the base"); avoid conflicts with the concurrent Gemini session | done |
| D-002 | 2026-12-01 | Real-model baselines are **not** run in Phase 0 | Directive §21/§29 and user rule: no paid/subscription quota without consent. Needed: consent + a hard `--max-calls` (estimate: config A smoke = 3 calls; C smoke ≈ 20–30 calls) | **BLOCKED — awaiting user** |
| D-003 | 2026-12-01 | Keep TypeScript/React stack; no Rust rewrite | Directive §20; no measured need | done |
| D-004 | 2026-12-01 | How to end the cezar fork layout (keep packages in repo vs standalone MathLab repo) | removing ~570k lines of cezar is destructive; history + MIT notice must be kept | **OPEN — ask user after Phase 1b** |
| D-005 | 2026-12-01 | Independence = re-implement the 3 imported cezar capabilities from public CLI behaviour, never by copying/renaming cezar source | Directive §1 items 1–5 | planned (Phase 1a) |
| D-006 | 2026-12-01 | v1 linear flow is kept as a selectable baseline policy | Directive §18 requires MathLab 1.0 as a baseline | planned |
| D-007 | 2026-12-01 | External code reuse only from repos with a verified permissive licence (MIT/Apache/BSD); repos with no LICENSE file are treated as not reusable | Directive §1, §2 | in force |
| D-008 | 2026-12-01 | Learned routing / strategy evolution only after the Arena can measure it on a held-out set | Directive §5.2, §16 | in force |
| D-009 | 2026-12-01 | Gemini's python3 fallback (ef0a4bd) is kept; its results must record interpreter/package versions and are not "exactly computed" unless pinned | reproducibility (SECURITY_AUDIT S-1) | planned (Phase 1) |
| D-010 | 2026-12-01 | Hackathon (FRONTIER//26) contribution baseline: needs the official start time from the user | Directive §28 | **OPEN — ask user** |

## Open questions for the user
1. D-002: may Phase 5 (or earlier) spend real model calls for baselines? With what hard limit?
2. D-004: after Phase 1b, keep the fork layout or move MathLab into its own repository?
3. D-010: official FRONTIER//26 start time (to separate pre-hackathon work).
4. "Open Math Harness" in the Directive §2.2: which system is meant? (not found under that name)
5. Should the resolved-issue dedup rule (v1 task A) stay active for adversarial review, or only for final review? (raised 2026-12-01)
6. Who holds the copyright of MathLab's own code (`packages/mathlab/LICENSE` currently names cezar's author; `NOTICE` names Jelly-RayTian)? (LICENSE_AUDIT L-1)
