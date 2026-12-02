# MathLab Studio — User Guide

## Install (macOS Apple Silicon)
1. Open `release/MathLab-Studio-<version>-arm64.dmg` and drag **MathLab Studio** to Applications.
   The build is ad-hoc signed (not notarized): the first time, right-click → Open.
2. Sign in to the model providers **in your own terminal** (MathLab never handles these logins):
   - Claude: `claude auth login`
   - Codex (ChatGPT plan): the CLI bundled with the ChatGPT app, or `npm i -g @openai/codex`, then `codex login`
3. Optional tools: Lean 4 (`https://lean-lang.org/install/` — elan), `uv` (SymPy tool), `tectonic` (PDF).
   For Mathlib: `npm run mathlab -- lean setup-mathlib` (pinned Mathlib v4.36.0 for Lean 4.36.0; downloads the prebuilt cache, several GB). Check with `npm run mathlab -- lean mathlib-status`.
4. Launch **MathLab Studio** from Applications/Launchpad. The native app (Dock icon + menu) starts the
   loopback-only engine on `127.0.0.1:4747` and opens the UI as a normal tab in **your Microsoft Edge**
   (default browser if Edge is missing). Click the Dock icon to reopen the tab. ⌘Q (or Dock → Quit)
   pauses running research at the current step and stops the engine; resume it next time.
   Menu: open in Edge, open data folder (`~/.mathlab/`), view engine log (`~/.mathlab/logs/server.log`).

From source, one step: double-click **Start MathLab.command** in the repository folder (Finder), or run `npm run mathlab:start`. It installs dependencies and builds the UI only when needed, starts the loopback server on `127.0.0.1:4747` (`MATHLAB_PORT` to change), and opens the UI (Edge if installed); if MathLab is already running it just opens the UI. Ctrl-C or closing the window pauses running research.
Manual equivalent: `npm ci && npm run build:mathlab-web && npm run mathlab -- serve`.

## Run research
1. **New research** → title + statement (LaTeX preview). The statement is frozen and hashed.
2. Choose **Exploratory** (unformalized drafts allowed, labelled UNFORMALIZED) or
   **Strict formal** (a Lean 4 kernel check of the locked statement is required).
3. Billing mode: **Subscription** (default; paid-API slots are refused), **Hybrid** (API only on
   slots you set to API), **API**. There is never an automatic paid fallback.
4. Start. Watch the **Workflow** graph, **Agents**, **Proof**, **Reviews**, **Verification**.

## Default roster
| Role | Model |
|---|---|
| Solver (primary), repair | Gemini 4 Neon high (`gemini-4-neon-high`, agy) |
| Independent second solver, Lean formalizer, final reviewer | GPT-6.2 Sol, effort high (Codex) |
| Planner, adversarial reviewer, writer, final reviewer | Claude Opus 5.5, effort high |
| Final reviewer | Gemini 4 Neon high |
| Literature, novelty audit | Muse by email (`@muse.ai`) |

Every slot is editable per research (New research → Agent roster) and globally in Settings.

## Gemini through agy and Muse by email
- **Gemini (agy)**: Settings → "Gemini via Antigravity CLI" shows Google's policy; enabling it means you accept the account risk. Default model `gemini-4-neon-xhigh`.
- **Muse by email**: in Muse, create your Muse's `@muse.ai` address and verify your own email address. Then in Settings → "Muse by email" enter both addresses, choose Gmail (create an app password at myaccount.google.com/apppasswords — requires 2-Step Verification — and store it) or Mail.app, tick "Send requests to Muse automatically", Save, Test connection. MathLab emails each literature/novelty request, checks the inbox every 2 minutes and resumes when Muse replies.

## When MathLab waits for you
- **Usage limit / sign-in / policy**: the node pauses with the reason, the reset time when known,
  and a fix. Resume after the limit resets.
- **Manual handoff** (Gemini on your Google AI Pro plan, Muse): click *Show & copy prompt*, paste
  it into a **new** conversation in the official app, paste the JSON answer back, enter the exact
  model name the app shows, *Import*, then *Resume*. You may *Skip slot* — the result then does
  not meet the strict independence / triple-review conditions, and the manifest says so.
- **Formal statement alignment**: confirm or edit the Lean statement, then resume.
- **Approval**: after all gates, approve the export (full package) or reject (partial package).

## Results
`~/.mathlab/research-projects/<id>/exports/<timestamp>-full|partial/` contains `paper.tex/pdf`,
`references.bib`, `proof.lean`, `lean-toolchain`, `lakefile.toml`, `formal-verification.json`,
`gpt-review.json`, `gemini-review.json`, `claude-review.json`, `novelty-report.json`,
`literature-report.json`, `failed-approaches.json`, `research-summary.md`, `limitations.md`,
`ai-usage-disclosure.md`, `experiments/`, `reproduce.sh`, `manifest.json`, `manifest.sha256`.
MathLab never submits anything anywhere.

## How to read the status labels
| Label | Meaning |
|---|---|
| FORMALLY_VERIFIED | Lean kernel accepted a proof of the locked statement (alignment was AI-checked; check it yourself) |
| REVIEWED_UNFORMALIZED | Passed AI review only — not a machine-checked proof |
| REVIEW_INCOMPLETE_OR_FAILED | Final review missing or not all PASS |
| REFUTED | Counterexample confirmed by sandboxed computation and by the referee |
| UNPROVEN | No accepted proof |

## CLI
`npm run mathlab -- providers | list | new "<title>" "<statement>" [--strict] [--slots f.json] [--budget f.json] | run <id> | resume <id> | pause <id> | cancel <id> | status <id> | events <id> | import <id> <provider> <handoffId> <file> [--model "..."] | approve <id> | reject <id> | skip-slot <id> <slot> "<reason>" | export <id> | serve [--port 4747]`
