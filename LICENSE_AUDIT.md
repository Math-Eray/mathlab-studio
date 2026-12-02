# Licence audit (Phase 0)

Builds on `LICENSE_REVIEW.md` (v1). Date 2026-12-01.

| Item | Licence | Evidence | Obligation | Status |
|---|---|---|---|---|
| Repository base (cezar fork) | MIT © 2026 Patryk Lewczuk | `docs/upstream/cezar-LICENSE` | keep notice | OK — cezar's source removed in Phase 1c; licence text kept, `NOTICE` attributes the origin; root `LICENSE` is now MathLab's (Ray Tian and Eric Zuo) |
| cezar code bundled in the engine (33 files) | MIT | `PROVENANCE.md` §3 | keep notice in the app bundle | OK — `package-macos.sh` copies `LICENSE` and `NOTICE` into `Contents/Resources`; moot after Phase 1a (closure empty) and Phase 1c (packages removed) |
| MathLab code | MIT | `packages/mathlab/LICENSE` | — | L-1 resolved 2026-12-01: holder is Ray Tian and Eric Zuo (D-012) in `packages/mathlab/LICENSE` and `NOTICE`; cezar's MIT notice for the base stays in the root `LICENSE` |
| npm dependencies (direct) | MIT, MIT-0, ISC, Apache-2.0 | `THIRD_PARTY_NOTICES.md` | notices | OK; transitive report TODO (Phase 7) |
| Lean 4, Mathlib | Apache-2.0 | upstream repos | none for invocation; notice if vendored (not vendored) | OK |
| SymPy, mpmath / z3-solver | BSD-3-Clause / MIT | PyPI metadata | none for invocation | OK |
| Evaluation problems (`eval/problems.json`) | MathLab's own | written 2026-12-01, note in file | — | OK |
| Candidate external benchmarks | miniF2F-lean4 MIT · ProofNet MIT · formal-conjectures Apache-2.0 | LICENSE files read 2026-12-01 | attribution; keep their licence files with any copy | usable — miniF2F-lean4 imported in Phase 5 with its LICENSE and provenance (THIRD_PARTY_NOTICES) |
| PutnamBench, `openai/miniF2F` | no LICENSE file at repo root | read 2026-12-01 | — | **blocked until verified** |
| Ideas from closed or non-permissive systems (AlphaProof, Aristotle, Gauss, AI Scientist licence) | — | COMPETITIVE_RESEARCH.md | no code reuse; cite papers when an idea is used | in force (D-007) |

No GPL/AGPL code is linked. No A-CHMD / A-CHMD-2 material is present or used (Directive §1).
