# License Review

| Component | License | How it is used | Obligation | Status |
|---|---|---|---|---|
| Cezar (open-mercato/cezar) | MIT, © 2026 Patryk Lewczuk | Forked as the base of this repository | Keep the copyright and permission notice | `LICENSE` kept verbatim; upstream README/AGENTS/SECURITY preserved in `docs/upstream/`; attribution in `NOTICE` |
| MathLab additions (`packages/mathlab`, Research UI) | MIT (same as base) | New code | — | `packages/mathlab/LICENSE` |
| Codex CLI | Apache-2.0 | Invoked as an external process (the user's installed binary) | None for invocation; not redistributed | OK |
| Claude Code CLI | Anthropic commercial terms | Invoked as an external process; unmodified; not redistributed | Follow usage policy (personal use on plan) | OK |
| Antigravity `agy` | Google terms | Not used by default (policy) | — | Gated |
| Lean 4 / Lake | Apache-2.0 | External toolchain installed by elan | None for invocation | OK |
| Mathlib | Apache-2.0 | Optional dependency of generated Lean projects | Keep notice if vendored (it is not) | OK |
| SymPy | BSD-3-Clause | Run in a sandboxed subprocess | None for invocation | OK |
| Tectonic | MIT | External LaTeX engine | — | OK |
| Node `node:sqlite` (SQLite) | Public domain | Built into Node 22 | — | OK |
| arXiv / OpenAlex / Crossref / Semantic Scholar / zbMATH Open / OEIS APIs | Each has its own terms (arXiv API ToU, OpenAlex CC0 data, Crossref etiquette, S2 API ToS, zbMATH Open CC-BY-SA data, OEIS CC-BY-SA) | Metadata lookup with polite rate limits; full texts only where openly licensed | Attribute sources in literature records; respect rate limits | Implemented with per-source attribution |

No GPL/AGPL code is linked into the product. AionUi (Apache-2.0) was audited but no code was copied.
