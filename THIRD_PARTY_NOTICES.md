# Third-party notices

Direct dependencies of MathLab's packages (`packages/mathlab`, `packages/mathlab-web`), with the licence declared in
each installed package's `package.json` (read from `node_modules`, 2026-12-01). Transitive dependencies are governed by
`package-lock.json`; a full transitive licence report is Phase 7 work.

| Package | Version | Licence | Used by |
|---|---|---|---|
| @hono/node-server | 2.1.3 | MIT | mathlab (runtime) |
| hono | 4.12.29 | MIT | mathlab (runtime) |
| imapflow | 1.7.8 | MIT | mathlab (runtime) |
| mailparser | 3.15.1 | MIT | mathlab (runtime) |
| nodemailer | 7.0.13 | MIT-0 | mathlab (runtime) |
| zod | 4.6.7 | MIT | mathlab (runtime) |
| @types/mailparser | 3.9.0 | MIT | mathlab (dev) |
| @types/node | 22.20.7 | MIT | mathlab (dev) |
| @types/nodemailer | 8.0.2 | MIT | mathlab (dev) |
| @dagrejs/dagre | 3.1.1 | MIT | mathlab-web (runtime) |
| @xyflow/react | 12.12.0 | MIT | mathlab-web (runtime) |
| clsx | 2.1.1 | MIT | mathlab-web (runtime) |
| katex | 0.16.47 | MIT | mathlab-web (runtime) |
| lucide-react | 1.24.0 | ISC | mathlab-web (runtime) |
| react | 19.2.7 | MIT | mathlab-web (runtime) |
| react-dom | 19.2.7 | MIT | mathlab-web (runtime) |
| tailwind-merge | 3.6.0 | MIT | mathlab-web (runtime) |
| tailwindcss | 4.3.2 | MIT | mathlab-web (runtime) |
| @tailwindcss/vite | 4.3.2 | MIT | mathlab-web (dev) |
| @types/react | 19.2.17 | MIT | mathlab-web (dev) |
| @types/react-dom | 19.2.3 | MIT | mathlab-web (dev) |
| @vitejs/plugin-react | 6.0.3 | MIT | mathlab-web (dev) |
| typescript | 7.0.2 | Apache-2.0 | mathlab-web (dev) |
| vite | 8.1.4 | MIT | mathlab-web (dev) |

cezar (MIT, © 2026 Patryk Lewczuk): no cezar code is shipped or present since Phase 1c; the project's origin is acknowledged in `NOTICE`, licence text in `docs/upstream/cezar-LICENSE`.

External programs (not redistributed, invoked as processes): Lean 4 / Lake (Apache-2.0), Mathlib (Apache-2.0, fetched
by `lake`), Python + SymPy (BSD-3-Clause) / mpmath (BSD-3-Clause) / z3-solver (MIT) via uv, Tectonic (MIT), Claude Code
CLI, Codex CLI (Apache-2.0), Antigravity `agy` (Google terms).

Datasets (redistributed, in `packages/mathlab/eval/datasets/`): miniF2F Lean 4 port — github.com/yangky11/miniF2F-lean4
at commit 5746b7d6c47855ce1294bed87329618ff7f1bc31, MIT License, Copyright (c) Meta Platforms, Inc. and affiliates; the
licence is kept next to the data as `minif2f-lean4.LICENSE`. Converted (theorems renamed to `mathlab_main`, split
labels added) by `scripts/import-minif2f.mjs`.

## Fonts bundled in the web UI (SIL Open Font License 1.1)
- Instrument Serif — Copyright 2022 The Instrument Serif Project Authors (via @fontsource/instrument-serif)
- Hanken Grotesk — Copyright 2021 The Hanken Grotesk Project Authors (via @fontsource/hanken-grotesk)
- JetBrains Mono — Copyright 2020 The JetBrains Mono Project Authors (via @fontsource/jetbrains-mono)

## Seed research memory (data imported into the user's local library, not shipped in this repository)
See `docs/memory-seed/MEMORY_SOURCE_INDEX.md` and `docs/memory-seed/LICENSE_AUDIT.md`. Imported records keep source, commit, path, file hash, licence and attribution: Mathlib (Apache-2.0, The Mathlib Community), google-deepmind/formal-conjectures (Apache-2.0), kbr-/math-research (CC BY 4.0 research material, Kamil Braun), lisresearchgroup/math-rsi (MIT), uclanlp/continual-graph-memory and nonibytes/danus (Apache-2.0), lean-dojo/LeanDojo and LeanDojo-v2 (MIT). sjtuytc/ResearchMathAgent: no licence file, nothing imported.
