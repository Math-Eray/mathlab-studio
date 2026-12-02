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

## MathLab 2.0 workspace

New pages (all data comes from your own studies and runs; nothing is sample data):

| Where | What you see |
|---|---|
| Study → **Hypergraph** | Statements, lemmas and proof routes (an AND route needs all its premises; several routes to one statement are alternatives). Colours: established, open, needs re-verification, refuted, superseded; dashed red = failed route. Click to highlight what a node depends on and what depends on it; the replay slider rebuilds the graph step by step; snapshots can be rolled back while the study is paused, waiting for you or finished. |
| Study → **Evidence** | The labels of the main result (FORMALLY_VERIFIED, AI_REVIEWED, EMPIRICALLY_SUPPORTED, …) with what each means, the trace problem → statement → routes → candidates → reviews → verification, models, tool versions, budget, and the integrity check of the evidence ledger. |
| Study → **Observatory** | Every model and tool call (who, what, state, tokens, time, input summary, truncated output) and the scheduler / routing / firewall decisions with their score terms. It shows recorded actions and outputs, not a model's hidden reasoning. |
| **Knowledge bank** | Theorems and lemmas across studies (verified = Lean or cited source; reviewed = AI review only), strategy outcomes, failures, open statements; search, export, revoke/restore. |
| **Benchmark arena** | Evaluation runs from `~/.mathlab/eval` with strict solve rates and 95 % intervals, a paired comparison of any two runs, and the verifier trust suite. |
| **Strategy lab** | The production research strategy, candidates with their gate results and reports, approval (with your name) and rollback. |

**Research modes** (New research): Quick Solve, Deep Solve and Formal Proof are presets of the same research kernel; the
form updates when you pick one. Other modes from the 2.0 plan are listed as not implemented yet, with the reason.

**Demo**: `sh packages/mathlab/scripts/demo.sh` serves a separate demo home (`~/.mathlab-demo`, port 4748) with
mock-labelled data, so you can look around without spending model quota. Your real studies are not touched.

**Real benchmark runs** (spend subscription quota, always with a hard limit): `npm run mathlab:eval -- --config T`
(verifier trust suite, no model calls) and `sh packages/mathlab/scripts/arena.sh dev 40 --yes`.

## Experience library

Sidebar → **Experience library** (经验库). Every study's verified lemmas and theorems, counterexamples, working and failed methods, typical review errors and open problems are collected automatically as the study changes state. Entries are searchable and can be filtered by category, domain, status and project.
- **Trusted** entries (Lean-verified, exact computation, source-backed) are shown to the models as trusted background. Everything else is shown as a *lead* to re-check.
- **Revoke** an entry if it turns out to be wrong: the history stays, entries that depend on it are flagged, and the research graph re-evaluates what it derived from it.
- **Write Markdown** refreshes `~/.mathlab/research-memory/`, which is readable in any editor.
- **Export zip / Import zip** moves the library (plus the research state needed to continue) to another computer. Imported results always start unverified, and imported studies arrive paused.

CLI: `mathlab memory distill`, `mathlab memory export [file.zip]` and `mathlab memory import <file.zip>`.

## GitHub research sync

Sidebar → **GitHub sync**.
1. In a terminal, run `gh auth login` once. MathLab never asks for or stores a token.
2. Enter the repository (default `Math-Eray/001`), tick the confirmation and click **Bind**. Binding is refused without write access.
3. Pick a mode. **Review before push** (the default) commits locally to `mathlab/research`; you inspect the diff and click **Approve push**. **Auto milestone** pushes verified milestones automatically. **Auto PR** also keeps a pull request open; it never merges. **Local only** writes nothing.

Milestones are created automatically when Lean passes, a counterexample is confirmed, the paper passes final review or a study completes. You can also queue one manually. A study about an OEIS sequence is filed under the repository's existing `results/oeis-<id>/` folder. The root README changes only inside a marked MathLab block.

A job stops with a reason in these cases: secrets in the files, links that don't resolve, a ✅ without evidence, uncommitted changes in the clone, or a collaborator pushing first (CONFLICT, resolve it in the clone). MathLab never force-pushes and never writes to `main`.

## Three ways to start research

Sidebar → **New research**:
- **Continue existing research.** Pick the repository (default `Math-Eray/001`) and branch, then click **Read repository**.
  - Each project shows its status, results, open problems, Lean files, papers and last update.
  - Click a project to get its recovery report: what is established and on what evidence, what is open, what failed, and what could not be recovered.
  - Choose a direction (an open subproblem, the whole conjecture, a generalisation, Lean completion…) and click **Continue from here**.
  - Results the repository calls proved stay “imported, unverified” until MathLab re-verifies them. **Rebuild in the sandbox** downloads the repository's own Mathlib (several GB).
  - New results go back to the same project through GitHub sync, following your sync policy.
- **Discover with Muse.** Set the domain (or choose automatic), difficulty and preferences, then click **Send to Muse**.
  - With the email bridge on, MathLab waits for the reply; otherwise paste the prompt into Muse and paste its JSON back.
  - **Check literature & prior work** searches the databases, shows how far others have got, and ranks the candidates (scores are heuristics, not probabilities).
  - **Start research** imports that prior work as sourced leads. **Auto select** starts the best eligible candidate only if you turned it on.
- **Custom research.** Write the statement yourself, as before.

## Seed research memory

`npm run mathlab -- memory seed` rebuilds the seed library from the public sources listed in `docs/memory-seed/MEMORY_SOURCE_INDEX.md`. It reads them from `~/.mathlab/seed-sources/`; Mathlib comes from MathLab's own installation. Re-running it is incremental. The zip `~/.mathlab/seed/v1/mathlab-research-memory-seed-v1.zip` can be imported on another computer, where everything starts unverified.

## Choosing models per step, following the run, talking to the research
- **Per step:** on a study's Progress page, each step on the route shows its model. Click a step to choose, on the right, which model and reasoning level each role in that step uses. You can change it while the study runs; the change applies from the next model call.
- **Exactly where it is:** under “Now” you see the internal step, the model working on it, how long it has been running, its output as it streams in, and the latest sub-steps.
- **What the study uses:** the strategy version, prover and final-review policy, skills, recovery report or prior work, your guidance, and which experience entries were put into the context.
- **Talk to the research:** open it from the study header. Pick any automated model; it answers from this study's context and never changes the study by itself. Tick “As guidance” (or click “Use as guidance” under a reply), and every later step sees that direction. Remove guidance at any time.
