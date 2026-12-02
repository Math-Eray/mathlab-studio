# MathLab Studio

A local-first, multi-model **mathematical research harness**: GPT, Gemini and Claude (through
their official, user-signed-in clients or official APIs), Lean 4, SymPy/Z3 and scholarly
databases, orchestrated by a deterministic research state machine with persistent mathematical
memory, adversarial review, formal verification and reproducible research packages.

It does not generate "guaranteed original" papers. It labels every result by how it was
established — kernel-checked, AI-reviewed, or unverified — and stops honestly when it cannot do better.

- Began as a fork of [cezar](https://github.com/open-mercato/cezar) (MIT); standalone since MathLab 2.0 Phase 1c (see `NOTICE`).
- MathLab 2.0 progress: [MASTER_PLAN](MASTER_PLAN.md) · [DECISION_LOG](DECISION_LOG.md) · [TEST_REPORT](TEST_REPORT.md) · [BENCHMARK_REPORT](BENCHMARK_REPORT.md)
- Docs: [USER_GUIDE](USER_GUIDE.md) · [ARCHITECTURE](ARCHITECTURE.md) · [IMPLEMENTATION_STATUS](IMPLEMENTATION_STATUS.md) ·
  [PROVIDER_COMPATIBILITY](PROVIDER_COMPATIBILITY.md) · [SECURITY](SECURITY.md) · [TESTING](TESTING.md) ·
  [BASE_PROJECT_AUDIT](BASE_PROJECT_AUDIT.md) · [LICENSE_REVIEW](LICENSE_REVIEW.md)

```bash
npm ci
npm run build:mathlab-web
npm run mathlab -- providers        # what is installed, signed in, allowed
npm run mathlab -- serve            # UI + API on http://127.0.0.1:4747
npm run mathlab:start              # one step: install/build if needed, serve, open the UI (or double-click "Start MathLab.command")
npm run mathlab:eval -- --config C --suite smoke   # evaluation harness (mock models by default)
npm run mathlab:eval -- --config T                 # verifier trust suite (no model calls)
sh packages/mathlab/scripts/arena.sh dev 40 --yes  # real-model baseline matrix with paired reports
npm run mathlab -- strategy list                   # research strategy versions and releases
sh packages/mathlab/scripts/demo.sh                # workspace demo with mock-labelled data (separate home, port 4748)
npm run mathlab -- lean setup-mathlib              # pinned Mathlib v4.36.0 for the Lean checker
sh packages/mathlab/scripts/package-macos.sh   # release/MathLab Studio.app + .dmg
npm run test:mathlab
```

License: MIT (see LICENSE and NOTICE).
