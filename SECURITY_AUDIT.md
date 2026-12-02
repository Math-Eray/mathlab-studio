# Security audit (Phase 0, initial)

Scope: `packages/mathlab`, `packages/mathlab-web` at `ef0a4bd`. v1 controls are documented in `SECURITY.md`; this
file records findings and their status.

| ID | Finding | Severity | Status |
|---|---|---|---|
| S-1 | `tools/python.ts` falls back to an unpinned system `python3` when the uv/SymPy cache is missing (ef0a4bd). The run result records `deps: []` but not the interpreter or package versions, so a counterexample "confirmed" this way is not reproducible. Fails safe when SymPy is absent (no confirmation). | Medium (reproducibility) | Open → Phase 1 (record versions; label such results non-pinned) |
| S-2 | MathLab bundles ~7.8k lines of cezar code (33 files) into the engine via three provider imports; any vulnerability there ships with MathLab. | Low/Medium (supply chain) | Open → Phase 1a removes the imports |
| S-3 | Antigravity `agy` is policy-gated: Google's FAQ says wrapping `agy` in third-party apps is unsupported on consumer plans. The gate (explicit user acknowledgement) works; the user chose manual handoff on 2026-12-01. | Policy | Mitigated |
| S-4 | Resolved-issue dedup can turn a REVISE into PASS when a reviewer repeats an issue without new evidence — applies to adversarial review too. | Medium (correctness gate) | Open — user decision requested (DECISION_LOG Q5) |
| S-5 | CI runs the full cezar suites on every MathLab change: long feedback loop; failures outside MathLab block merges. | Low (process) | Open → Phase 1b adds a MathLab-only job |

Not found in this pass: secrets in the repository (MathLab keys live in the Keychain; `.env.example` is cezar's file with
every variable commented out), and network from the sandbox (`tools/sandbox.ts` Seatbelt profile adds `(deny network*)`;
no caller passes `allowNetwork`; on other OSes it is a scrubbed subprocess without network isolation, labelled as such).
A full threat model (prompt injection through literature, tool output, handoff imports) is Phase 7 work.
