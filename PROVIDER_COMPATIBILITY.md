# Provider Compatibility

Verified 2026-11-30 on the developer machine. "Verified" means a real call or real local
inspection; "(docs)" means only read in documentation/third-party reporting and still needs a
live check. Model names are never hard-coded into the research workflow: each run uses
`discover_models()` results and the user's per-role choice in Settings.

## Summary

| Provider | Access path used by MathLab | Subscription mode | Status |
|---|---|---|---|
| OpenAI (ChatGPT Plus) | Official Codex CLI bundled with ChatGPT.app (`codex-cli 0.171.0-alpha.13.2`), `codex exec --json --output-schema`, isolated `CODEX_HOME` | Allowed — official ChatGPT sign-in of the official CLI | **WORKING** (real call verified); usage limit was hit during testing — limit detection verified |
| Anthropic (Claude Pro) | Unmodified official `claude` CLI 2.1.311, `-p --output-format stream-json --json-schema`, isolated settings | Allowed for personal, individual use; counts against plan limits | **WORKING** (real calls verified) |
| Google (AI Pro, student) | **`agy` 1.5.20 (Antigravity CLI)** — enabled 2026-12-01 after the user explicitly accepted the policy risk; Gemini API (key) and Manual Handoff remain available | Against Google's consumer-plan FAQ; user-accepted risk | **WORKING** (real `gemini-4-neon-low` structured call); default model `gemini-4-neon-xhigh` |
| Muse (Meta) | **Email bridge** to the user's own Muse agent (`@muse.ai` address, Muse Mail) via Gmail IMAP/SMTP or Mail.app; Manual Handoff fallback; optional Meta Model API | Uses the user's own Muse subscription through its official email channel | Bridge implemented + tested with a fake transport; **live test pending** (needs the user's Muse address and app password / Mail.app) |
| Scholarly databases | arXiv API, OpenAlex, Crossref, Semantic Scholar, zbMATH Open, OEIS — public HTTP APIs | n/a | Implemented in `packages/mathlab/src/literature` |

## OpenAI

- Binary: `/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex` (not on PATH; MathLab
  probes this path and `CEZ_CODEX_BIN`/`MATHLAB_CODEX_BIN`). `codex login status` → "Logged in using ChatGPT".
- Real model ids from the account catalogue (`discoverCodexModels`, Cezar): `gpt-6.2-sol`
  ("GPT-6.2 Sol"), `gpt-6.2-astra` ("GPT-6.2 Astra"), `gpt-6.1-terra`, `gpt-6.1-sol`, `gpt-6-astra`,
  `gpt-6-sol`, `gpt-6-luna`, `gpt-5.6-*`. Efforts for 6.2 models: `low, medium, high, xhigh, max, ultra`.
  So both target models exist as real ids on this account.
- Isolation problem found: even with `--ignore-user-config --ignore-rules -c project_doc_max_bytes=0`,
  `codex exec` still loads `~/.codex/AGENTS.md` and user skills — in the test it began reading the
  user's personal profile file. Fix: MathLab runs Codex with its own `CODEX_HOME`
  (`~/.mathlab/codex-home`) containing a minimal `config.toml` and a **symlink** to the official
  `~/.codex/auth.json` (same pattern as Cezar's `codex-restricted-home.ts`). MathLab never opens,
  copies or transmits the credential; only the official binary reads it.
- Usage limit: a real `turn.failed` event — "You've hit your usage limit … try again at Dec 1st, 2026 2:18 AM".
  The provider maps this to `USAGE_LIMIT` with the reset time, the node pauses, nothing falls back
  to a paid API.
- Structured output: `--output-schema <file>` verified (returned `{"answer":101,…}`).
- Resume: `codex exec resume <thread_id>`; thread id comes from `thread.started`.
- API mode: `OPENAI_API_KEY` via Keychain, only when the user switches that role to API mode.

## Anthropic

- `claude auth status`: logged in via claude.ai, subscription `pro`.
- Anthropic's help centre (update 2026-10-07): with a plan sign-in, `claude -p` and the Agent SDK
  draw from subscription limits; the Claude Code legal page says limits assume ordinary individual
  use and products for other users must use API keys. MathLab is a single-user local tool and never
  exposes the subscription to other users (no network listener beyond loopback).
- Isolation: `--setting-sources project --strict-mcp-config --system-prompt <role prompt> --tools ""`
  in an empty per-call directory. Measured input: ~0.9k tokens vs ~56k with defaults (the default
  pulls the user's personal CLAUDE.md, which must not leak into research or review context).
  `--bare` is NOT usable in subscription mode (it disables OAuth).
- Model ids: aliases `opus`, `sonnet`, `haiku`, `fable`; explicit ids such as `claude-opus-5-5`
  (target), `claude-haiku-5-5` (verified working). Efforts: `low, medium, high, xhigh, max`.
- Structured output: `--json-schema`. Resume: `--resume <session_id>`.

## Google

- Gemini CLI stopped serving Google AI Pro/Ultra on 2026-06-18; consumer subscribers moved to the
  Antigravity CLI `agy` (docs/third-party reporting).
- Google's Antigravity FAQ (mid-Oct 2026 update, as reported on the Google AI Developers Forum):
  headless `agy -p` is for *your own scripts and CI*; wrapping `agy` inside third-party agents or
  applications is **not supported on consumer plans**, and using non-Google tools with that sign-in
  can lead to account suspension. MathLab is an application that orchestrates agents, so driving
  `agy` with the student subscription falls on the unsupported side. Technically callable ≠ allowed.
- Therefore, defaults:
  1. **Gemini API mode** (official, pay-as-you-go or free-tier key from AI Studio) — needs the user's
     key, stored in Keychain; never enabled automatically.
  2. **Manual Handoff** — MathLab writes the exact, isolated prompt + JSON schema to
     `handoff/<task>.request.json`, the user runs it in the Gemini app/Antigravity themselves, and
     imports the answer. The record is labelled `provenance: manual-handoff` with the model name the
     user reports.
  3. `agy` runner exists (Cezar's `AntigravityRunner`) but is disabled; enabling it requires an
     explicit acknowledgement in Settings that records the policy text above. Not installed today.
- Student vs regular AI Pro differences and Deep Think availability: not verifiable without the
  user's account pages; listed as OPEN in IMPLEMENTATION_STATUS.

## Muse

- "Muse" = Meta's Muse Spark family. The consumer Muse app/agent has no developer API (docs).
  The Meta Model API (`https://api.meta.ai/v1`, OpenAI-compatible, keys at dev.meta.ai) lists
  `muse-spark-1.1` in official examples; newer ids (1.2/1.3) must be confirmed with `GET /v1/models`.
- MathLab: Manual Handoff by default (`research_request.json` + copyable prompt; import
  `literature_report.json`, Markdown, PDF or BibTeX), optional Meta Model API mode with a key.
  Literature research never depends on Muse alone — the scholarly-database tool layer runs first.

## Sources

- Anthropic: https://support.claude.com/en/articles/15036540 , https://code.claude.com/docs/en/legal-and-compliance , https://code.claude.com/docs/en/headless
- Google: https://discuss.ai.google.dev/t/clarifying-headless-agy-cli-usage-with-gemini-subs-not-api/203835 , https://discuss.ai.google.dev/t/paying-google-ai-pro-subscriber-allow-subscription-use-with-third-party-agents-like-openclaw/191689
- OpenAI: https://learn.chatgpt.com/docs/models
- Meta: https://ai.developer.meta.com/docs/models/ , https://developer.meta.com/ai/models/muse-spark/

## Update 2026-12-01 — Antigravity CLI and Muse email

**agy** (installed with Google's official script, checksum-verified, `~/.local/bin/agy`, v1.5.20) shares
the Antigravity app's login. Real model ids from `agy models`: `gemini-4-neon-{low,medium,high,xhigh}`,
`gemini-4-carbon-{low,medium,high}`, `gemini-4-hydrogen-{low,medium,high,xhigh}`, orchestrator variants,
`claude-opus-5-5-*`, `claude-sonnet-5-5-*`. Effort is encoded in the id. Verified: stream-json via stdin,
`--settings` permission deny rules (agy rejects unknown keys), `--sandbox`, conversation ids for resume.
Policy: Google's FAQ says wrapping `agy` in third-party applications is not supported on consumer plans;
the user accepted the account risk in chat on 2026-12-01 (recorded in `~/.mathlab/settings.json`,
revocable in Settings). Known limitation: agy always injects `~/.gemini/AGENTS.md` (the user's ctxport
profile, ~20k tokens); verified by a probe; no documented switch exists, so the role rules tell the model to
ignore it. agy's login could not be isolated (credentials are not file-based); MathLab does not inspect them.

**Muse Mail**: each Muse can have its own `@muse.ai` address; mail from the user's verified address is
treated as instructions; replies come by email (reported rollout: paid Muse subscribers, US/Canada).
MathLab sends from the user's address, subject `[MathLab <handoff-id>] research request`, polls the inbox
every 2 minutes, accepts replies only from the configured Muse address with the token (Gmail: DKIM/SPF
pass required), strips quoted text, prefers a `.json` attachment, imports and resumes. Source:
https://www.meta.com/help/superintelligence/1149305437517250/
