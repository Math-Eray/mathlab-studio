# Licence audit (seed v1)

A repository licence is not assumed to cover the papers, datasets or third-party material inside it.

## kbr-/math-research

- Commit: `9ef864ca288651fc55d7df2c2b5bd838ff987234`
- Licence files: ATTRIBUTION.md, LICENSE, LICENSES, THIRD_PARTY_NOTICES.md
- Detected: MIT, CC-BY-4.0
- Third-party notices: ATTRIBUTION.md, THIRD_PARTY_NOTICES.md
- Decision: **partial** — MIT for software; CC BY 4.0 for original research writing and claim metadata (attribution required, changes indicated). Third-party papers keep their own rights and are NOT imported.
- Attribution: Kamil Braun, “Noemesis: A Framework for Autonomous Mathematical Research” (kbr-/math-research)

## lisresearchgroup/math-rsi

- Commit: `8db0fda3c6357d7e6d132e1a67956b36a8d7ba2d`
- Licence files: LICENSE
- Detected: MIT
- Third-party notices: none
- Decision: **partial** — MIT (repository LICENSE). Only case summaries and domain-skill descriptions are summarised; third-party tables, papers and datasets referenced by the cases are not imported.
- Attribution: SII MathRSI Team (lisresearchgroup/math-rsi), MIT

## uclanlp/continual-graph-memory

- Commit: `23367c6568c344d9c4dbf59be3f39b39f5d54324`
- Licence files: LICENSE
- Detected: Apache-2.0
- Third-party notices: none
- Decision: **partial** — Apache-2.0. Benchmark problems (IMO-ProofBench, FirstProofBench, Erdős runs) and manuscripts are excluded; only documented verification/evaluation lessons are summarised.
- Attribution: Authors of “Continual Graph Memory for Mathematical Research Agents” (uclanlp/continual-graph-memory), Apache-2.0

## lean-dojo/LeanDojo

- Commit: `7a9f600b250a89a62e991c05ffe81ba033018e6e`
- Licence files: LICENSE
- Detected: MIT
- Third-party notices: none
- Decision: **partial** — MIT. Software only; benchmark datasets (Zenodo) are separate and not imported. Only documented evaluation lessons are summarised.
- Attribution: LeanDojo Team (lean-dojo/LeanDojo), MIT

## lean-dojo/LeanDojo-v2

- Commit: `f3b01b180e7429ed5389c2409ed14ce9ede93987`
- Licence files: LICENSE
- Detected: MIT
- Third-party notices: none
- Decision: **partial** — MIT. Software only; no mathematical results.
- Attribution: LeanDojo (lean-dojo/LeanDojo-v2), MIT

## leanprover-community/mathlib4

- Commit: `fc4f59e577feb1a4956671bc04ac18aaaf8cd842`
- Licence files: LICENSE
- Detected: Apache-2.0
- Third-party notices: none
- Decision: **import** — Apache-2.0. Declarations, statements and docstrings at the pinned commit, with attribution; re-verified with MathLab’s own Lean/Mathlib.
- Attribution: The Mathlib Community (leanprover-community/mathlib4), Apache-2.0

## sjtuytc/ResearchMathAgent

- Commit: `d1fe055ea6f32a5b7e9efddc288e6bfbd25bb86a`
- Licence files: none
- Detected: none
- Third-party notices: none
- Decision: **reject** — No LICENSE file in the repository (the README shows an MIT badge whose link target does not exist). Without a licence grant, no content is imported; its listed datasets have their own licences and are not in the repository.
- Attribution: sjtuytc/ResearchMathAgent

## google-deepmind/formal-conjectures

- Commit: `fd5737c67684dc91279cdb2d54f7627e5e924b3c`
- Licence files: AUTHORS, LICENSE
- Detected: Apache-2.0
- Third-party notices: none
- Decision: **import** — Apache-2.0. Problem statements go to the separate open-problem index (questions, not theorems); proofs/answers recorded there are not imported as trusted results.
- Attribution: Google DeepMind and the Formal Conjectures authors (google-deepmind/formal-conjectures), Apache-2.0

## nonibytes/danus

- Commit: `91c05d74228469cd90826845bea7a2115a0c6470`
- Licence files: LICENSE
- Detected: Apache-2.0
- Third-party notices: none
- Decision: **partial** — Apache-2.0. The example fact graph is hand-authored sample data (not verified) and is rejected; only documented verification lessons are summarised.
- Attribution: Danus authors (nonibytes/danus), Apache-2.0
