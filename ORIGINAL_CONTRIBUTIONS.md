# Original contributions

Honest inventory. "Original" here means *written for MathLab*, not *new to the world*: no novelty claim is made for
any item without a literature check and an experiment (Directive §24, §26).

## Written for MathLab (v1, as of `ef0a4bd`)
| Item | Where | Evidence it works | Novelty claim |
|---|---|---|---|
| Research state machine with isolation, no-majority final review, PASS-with-MAJOR downgrade | `engine/` | tests + one real end-to-end run | none (engineering) |
| Statement lock + Lean guard + axiom whitelist + mechanical manuscript checks | `tools/lean.ts`, `engine/mechanical.ts` | tests incl. tampering; real Lean kernel test | none |
| Subscription-safe provider policy (no paid-API fallback) | `providers/registry.ts` | tests | none |
| Muse email bridge | `email/`, `providers/muse-email.ts` | verified live 2026-12-01 | none |
| Evaluation harness with hard budget | `eval/` | tests (mock) | none |
| Escalating solver strategy | `engine/orchestrator.ts` | tests (mock) | none — a common pattern |

## Proposed research directions (not results)
See `RESEARCH_ALGORITHMS.md`. Each is a hypothesis to test, related work to be surveyed first.

## Reused ideas (credited)
Tree / hypertree search (AI Scientist-v2, Aristotle), lemma decomposition with revision of unproved lemmas (Aristotle),
verified-proof retrieval memory (OProver), certificates as optimisation signal (AIProver), harness optimisation loop
(Harness²) — sources in `COMPETITIVE_RESEARCH.md`. Using an idea is credited; it is not claimed as MathLab's.
