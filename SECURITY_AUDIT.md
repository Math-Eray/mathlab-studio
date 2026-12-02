# Security audit (Phase 0, initial)

Scope: `packages/mathlab`, `packages/mathlab-web` at `ef0a4bd`. v1 controls are documented in `SECURITY.md`; this
file records findings and their status.

| ID | Finding | Severity | Status |
|---|---|---|---|
| S-1 | `tools/python.ts` falls back to an unpinned system `python3` when the uv/SymPy cache is missing (ef0a4bd). The run result records `deps: []` but not the interpreter or package versions, so a counterexample "confirmed" this way is not reproducible. Fails safe when SymPy is absent (no confirmation). | Medium (reproducibility) | Fixed in Phase 1: every run carries `versions` (`runner` uv/python3/none, uv version, interpreter, sympy/mpmath/z3 versions); `runner: python3` marks a non-pinned result; the versions are stored on the SYMPY ActionRecord |
| S-2 | MathLab bundles ~7.8k lines of cezar code (33 files) into the engine via three provider imports; any vulnerability there ships with MathLab. | Low/Medium (supply chain) | Fixed in Phase 1a: no cezar file in MathLab's import closure (test + CI job) — was: Open → Phase 1a removes the imports |
| S-3 | Antigravity `agy` is policy-gated: Google's FAQ says wrapping `agy` in third-party apps is unsupported on consumer plans. The gate (explicit user acknowledgement) works; the user chose manual handoff on 2026-12-01. | Policy | Mitigated |
| S-4 | Resolved-issue dedup can turn a REVISE into PASS when a reviewer repeats an issue without new evidence — applies to adversarial review too. | Medium (correctness gate) | Fixed in Phase 1: dedup only in final review (D-011) |
| S-5 | CI runs the full cezar suites on every MathLab change: long feedback loop; failures outside MathLab block merges. | Low (process) | Mitigated in Phase 1: `mathlab-independence.yml` is a MathLab-only job (runs without cezar); the cezar suites still run in `ci.yml` |
| S-6 | codex-cli 0.172.0 keeps the `unified_exec` feature `true` even when the restricted config sets it `false`. Mitigated by `shell_tool = false`, `sandbox_mode = "read-only"`, `approval_policy = "never"`, the sealed HOME and the scrubbed env; not by the flag itself. The test checks the features that must be off (`MUST_BE_DISABLED`). | Low (defence in depth) | Open — recheck on each Codex CLI update |
| S-8 | A candidate that uses a lemma refuted by a confirmed counterexample can still pass the adversarial review and reach the manuscript (v1 decision path); the hypergraph correctly does not establish the statement (test in `lemma-search.test.ts`). | Medium (correctness gate) | Fixed in Phase 4a (`firewall.ts`, test in `lemma-search.test.ts`) |
| S-9 | Statement weakening through the Lean file around the locked statement (`variable`, `autoImplicit`, pre-statement instances/attributes, redefining a name the statement uses) was not detected by v1's guard | Medium (formal correctness) | Fixed in Phase 4b (`statementContextIssues`, tests in `formal-trust.test.ts`) |
| S-10 | v1 locked the formal statement on a single AI alignment verdict | Medium (alignment) | Mitigated in Phase 4b: blind back-translation by another provider must agree; basis recorded as AI judgement; human confirmation recorded separately and shown in labels and certificates |
| S-11 | Vulnerable dependencies (nodemailer SMTP command injection, hono XSS in hono/jsx, @hono/node-server path parsing; dev: vitest mocker, nanoid, postcss) | High (nodemailer) | Fixed in Phase 7: upgraded, `npm audit` reports 0; lockfile regenerated |
| S-12 | Lean equivalence accepted automation proofs of `P ↔ Q` for two independently true statements (narrowed formalization passed as equivalent) | High (math trust) | Fixed in Phase 7 (D-025): triviality check, result `TRIVIAL`; real-Lean test |
| S-7 | Eval: `--final-reviewers` with a name that is no final-reviewer slot ran the suite and reported every problem as failed (found while re-running the baseline in Phase 1). | Low (misleading results) | Fixed in Phase 1: the eval refuses the flag (test in `eval.test.ts`) |

Not found in this pass: secrets in the repository (MathLab keys live in the Keychain; `.env.example` is cezar's file with
every variable commented out), and network from the sandbox (`tools/sandbox.ts` Seatbelt profile adds `(deny network*)`;
no caller passes `allowNetwork`; on other OSes it is a scrubbed subprocess without network isolation, labelled as such).
A full threat model (prompt injection through literature, tool output, handoff imports) is Phase 7 work.
