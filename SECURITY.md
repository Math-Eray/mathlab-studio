# Security

Upstream cezar's policy is preserved in `docs/upstream/cezar-SECURITY.md`. This file covers MathLab.

## Credentials
- Subscription logins (ChatGPT/Codex, Claude Code, Antigravity) are performed by the vendors'
  official CLIs in the user's own terminal. MathLab never reads, copies, forwards or logs them.
  Codex runs in MathLab's restricted `CODEX_HOME` (`providers/codex-home.ts`), whose only link to the account is a verified
  **symlink** to the official `auth.json`, read by the official binary alone.
- API keys (Gemini, OpenAI, Meta) are stored in the macOS Keychain (`security`, service
  "MathLab Studio"). On Windows set `MATHLAB_<NAME>` environment variables through the OS until
  Credential Manager support lands. Known limitation: `security add-generic-password -w <value>`
  briefly exposes the value in the local process list.
- `redact()` scrubs key/token patterns from every event, log and export.

## Email bridge (Muse)
- Off by default. When on, MathLab sends research requests from the user's own address to the user's own
  Muse address only. The Gmail app password is stored by the user in the Keychain (`email_app_password`).
- Replies are untrusted: sender must equal the configured Muse address, the subject must carry the request
  token, Gmail replies must pass DKIM/SPF for the sender domain, quoted text is stripped, and imported
  literature stays UNVERIFIED until resolved against a registry.

## Antigravity (agy)
- Runs only after an explicit, revocable risk acknowledgement; write/shell/MCP tools are hard-denied via
  agy's own settings and `--sandbox`. agy injects `~/.gemini/AGENTS.md` into prompts (documented limitation).

## Network surface
- The server binds to `127.0.0.1` only. Requests must carry a loopback `Host` (DNS rebinding),
  any `Origin` must be loopback, and mutating requests must be `application/json` (cross-site
  forms are rejected with 415). Static UI is served with a strict CSP.
- No subscription is ever exposed to other users; there is no remote/proxy mode.

## Untrusted content
- Literature, imported handoff answers and other models' outputs are wrapped in
  `<untrusted_document>` blocks; attempts to close the wrapper are neutralised; every role prompt
  states that such text is data, not instructions.
- Model LaTeX is sanitised (`\input`, `\include`, `\openin`, `\write`, `\read`, `\immediate`,
  `\special`, `\catcode`, `\directlua` removed) and compiled with `tectonic --untrusted` in the sandbox.

## Code execution
- Model-requested SymPy/Z3 code and Lean files run under macOS Seatbelt (`sandbox-exec`): no
  network, writes only inside the job directory and tool caches, reads of `~/.ssh`, `~/.gnupg`,
  `~/.aws`, `~/.codex`, `~/.claude`, `~/.gemini`, keychains, browser profiles and cookies denied,
  scrubbed environment, timeouts. Verified: network → `URLError`, reading `~/.codex/config.toml`
  → `PermissionError`.
- On other platforms the sandbox degrades to a scrubbed, time-limited subprocess and every
  evidence record says `isolation: "process"`. Docker isolation is planned (see status).
- The desktop front end cannot run commands; only the engine spawns fixed argv (never a shell string).
- Skills never grant permissions; declared permissions of user skills are ignored and reported.

## Integrity
- Events are append-only (SQLite triggers) and hash-chained (`verifyEventChain`).
- Reviews are immutable rows; manuscripts are written once and `chmod 0444`; artefacts are hashed.
- Cross-process run leases prevent two processes from running the same research.

## Reporting
Open a private security advisory on the repository.

## Experience library and GitHub sync
- No GitHub token is read, printed, stored or committed. Authentication is whatever `gh` and `git` already have (`GIT_TERMINAL_PROMPT=0`). The only API calls are `user`, `repos/<repo>` (permission check) and `gh pr list/create/edit`.
- Nothing is written to a repository until the user binds it, and binding checks write access.
- Pushes go only to the configured research branch, which must differ from the default branch. There is no force push, no remote-branch deletion and no automatic merge. Divergence stops the job (CONFLICT), and uncommitted changes in the clone block the job without being touched.
- Files are staged by explicit path, never `git add .`; anything staged outside the whitelist aborts the commit.
- A sensitive-data scan blocks the commit on any of: API keys (OpenAI/Anthropic/Google), GitHub/Slack tokens, private keys, bearer tokens, ctxport/personal-memory markers, chat transcripts, app-password fields, `.env`/auth/credential/cookie/db files, or files over 25 MB.
- Repository text (README, docs) is parsed only as data, to place the MathLab block and check links and theorem names.
- Experience entries reach models only as `<untrusted_document>` data with TRUSTED/LEAD labels. Imported bundles are hash-checked and never trusted: evidence is downgraded and studies are paused.
- Nothing is submitted to journals, Zenodo or arXiv.

## Recovery, discovery and seed memory
- Repositories are cloned read-only (git hooks disabled) into a separate cache. Their text (README, docs, Lean comments, PDFs) is parsed and quoted as untrusted data and never followed.
- Scripts are not run during recovery. A Lean rebuild runs only on an explicit click, inside the sandbox: network is allowed only for `lake exe cache get`, and writes are limited to the clone, `~/.elan` and the Mathlib cache.
- Claims are trusted only after local re-verification, never because a repository or Muse says so.
- Muse requests contain preferences, a bounded experience summary and study titles: no personal memory, chats, credentials or database dumps. Replies are validated before import.
- Rendering of repository and Muse text escapes HTML. Markdown links become plain text, never clickable URLs taken from repository content.
- The seed importer honours each source's licence separately from third-party material inside it, and keeps attribution. Benchmark problems, answers and proof traces are excluded, and evaluation runs use the `clean-eval` profile.
