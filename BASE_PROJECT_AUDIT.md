# Base Project Audit (Phase 0)

Audit date: 2026-11-30. Machine: MacBook Pro M1 Pro, 16 GB, macOS 26.3.1 (arm64), Node 22.22.3.

Method: GitHub API metadata (`gh api repos/...`), shallow clones of the two desktop candidates
(Cezar, AionUi) and reading their source, plus live calls through Cezar's runner layer against
the user's real, logged-in CLIs. Nothing below is copied from a project's marketing copy without
being checked against code or a real run, except where marked "(docs only)".

## Candidates — facts

| Project | License | Stars | Lang | Last push | Latest release | Desktop client |
|---|---|---|---|---|---|---|
| open-mercato/cezar | MIT | 1,186 | TypeScript | 2026-11-30 | v0.20.0 (2026-11-15), pkg 0.21.0 on main | Yes — Tauri 2 shell (`packages/desktop`), macOS arm64/x64 .dmg, Windows x64 .exe, Linux AppImage |
| iOfficeAI/AionUi | Apache-2.0 | 34,589 | TypeScript | 2026-11-05 | v2.2.2 (2026-09-09) | Yes — Electron (electron-vite, electron-builder) |
| anomalyco/opencode | MIT | 230,244 | TypeScript | 2026-11-30 | v1.19.6 (2026-11-17) | It is a coding agent (TUI + server); not an orchestrator of other vendors' CLIs |
| langchain-ai/langgraph | MIT | 45,625 | Python | 2026-11-30 | cli 0.4.44 | No — library only |
| openai/codex | Apache-2.0 | 136,897 | Rust | 2026-11-30 | rust-v0.172.0 | No — it is one agent (CLI + `app-server` JSON-RPC) |
| anthropics/claude-agent-sdk-python | MIT | 8,677 | Python | 2026-11-30 | v0.2.189 | No — SDK |
| anthropics/claude-agent-sdk-typescript | (no SPDX in GitHub metadata) | 1,916 | — | 2026-11-30 | v0.3.333 | No — SDK |
| agentclientprotocol/agent-client-protocol | Apache-2.0 | 4,784 | Rust | 2026-11-30 | schema-v1.35.0 | No — protocol |

## The 12 evaluation questions

| # | Question | Cezar | AionUi | LangGraph | OpenCode |
|---|---|---|---|---|---|
| 1 | Desktop client | Tauri 2 (light, system WebView) | Electron (Chromium per app) | none | TUI/server |
| 2 | macOS arm64 + Windows | yes (release matrix in README, `src-tauri`) | yes | n/a | yes |
| 3 | Official CLI agent integration | **yes, verified**: `claude` (stream-json), `codex app-server` (JSON-RPC), `agy`, `gemini --acp`, opencode, copilot, cursor, junie, kimi, pi | yes via ACP for many CLIs (docs only, not run) | no | is itself the agent |
| 4 | Persistent sessions | yes — `sessionId`/`resume` in `AgentRunSpec`, run records on disk | yes (better-sqlite3) | checkpointers | yes |
| 5 | Multi-agent parallel | yes — queue, `maxParallel`, variants ×2/×3, child tasks | yes | yes (graph) | sub-agents |
| 6 | Workflows / branches / loops | YAML workflows, bounded `onFail` retry loops, `loop` nodes, gates | assistant "teams" (chat-style) | best-in-class | no |
| 7 | MCP / Skills / Tools | MCP (`private-mcp.ts`), Markdown skills, tool allowlists | MCP, assistants | tools | MCP |
| 8 | Structured output | `parseStructured` + zod at every boundary | partial | yes | partial |
| 9 | Reusable front-end | React 19 + Vite + Tailwind v4 + shadcn/radix, **@xyflow/react + dagre already in deps** (graph views), streamdown | React + Arco Design | none | Solid TUI |
| 10 | License for derivative work | MIT | Apache-2.0 | MIT | MIT |
| 11 | Process management / recovery | strong — SIGTERM→SIGKILL watchdogs (`trackChildExit`), inactivity deadlines, usage-limit parking + auto-resume, failure classification (`agent-failure-class.ts`), 132k lines of TS with tests | good | durable execution | good |
| 12 | Local-first | yes — "no database, plain files under `.ai/cezar/`", loopback server, telemetry opt-in | yes | n/a | yes |

### Live verification of Cezar's runner seam (2026-11-30)

`packages/mathlab/scripts/smoke-cezar-runners.ts` calls `createRunner(backend).run(...)` directly:

- `discoverCodexModels` returned the account's real catalogue: `gpt-6.2-sol`, `gpt-6.2-astra`,
  `gpt-6.1-terra`, `gpt-6.1-sol`, `gpt-6-astra`, `gpt-6-sol`, … each with efforts
  `low | medium | high | xhigh | max | ultra`.
- `discoverClaudeModels` returned aliases `opus`, `sonnet`, `haiku`, `fable` and ids incl.
  `claude-opus-5`, `claude-sonnet-5`, `claude-fable-5-2`, with efforts `low…max`.
- Real call, Codex `gpt-6.2-sol` effort `low`: answered `101 OK` in 3.4 s.
- Real call, Claude `claude-haiku-5-5`: answered `101 OK` in 4.4 s.

## Decision: fork Cezar

Cezar meets every requirement that is expensive to build and risky to get wrong:
the subscription-safe CLI runners for exactly the vendors we need (OpenAI via the official
`codex app-server`, Anthropic via the unmodified `claude` CLI, Google via `agy`/`gemini`),
usage-window detection, process supervision, model discovery, a Tauri desktop shell that is far
lighter than Electron on a 16 GB machine, and a React UI kit that already includes a node-graph
library. It is MIT-licensed and actively maintained (pushed today).

AionUi is the stronger *chat* desktop app, but its value is conversational assistants; we would
have to rip out the chat-centric UX, it is Electron (heavier), and its runner layer is not better
than Cezar's for our three vendors. LangGraph is an excellent workflow library but has no desktop,
no subscription CLI integration and is Python while every desktop candidate is TypeScript; its
ideas (typed state, checkpoints, durable nodes) are reproduced in the MathLab engine instead of
adding a second runtime. OpenCode and Codex are single agents, not orchestrators.

### Reuse / modify / add

| Area | Decision |
|---|---|
| Runner layer (`packages/cezar/src/core/*-runner.ts`, `runner-factory.ts`) | **Reuse** as-is for Codex app-server runs and model discovery |
| Model catalogues (`codex-model-catalog.ts`, `claude-model-catalog.ts`) | **Reuse** for `discover_models()` |
| Codex isolated-home pattern (`codex-restricted-home.ts`) | **Reuse the pattern**: separate `CODEX_HOME` with a symlink to the official `auth.json` so the user's global AGENTS.md/skills never enter research context |
| Claude runner | **Add** a thin isolated adapter (`--setting-sources project --strict-mcp-config --system-prompt … --tools "" --json-schema`) because Cezar's runner always appends to the default system prompt, which pulls the user's personal CLAUDE.md (measured 56k vs 0.9k input tokens) |
| Hono server (`server.ts`) | **Modify** minimally: mount `/api/mathlab` |
| Web cockpit (React) | **Add** a Research area (workspace, agents, workflow graph, proof explorer, memory, literature, verification, reviews, paper) using its shadcn components and @xyflow/react |
| Tauri desktop shell | **Reuse**; packaging change tracked in IMPLEMENTATION_STATUS (needs Rust toolchain) |
| Research engine (state machine, memory, proof graph, context manager, Lean/SymPy tools, literature, export) | **Add** as `packages/mathlab` — Cezar has no equivalent (its workflows are git-diff-centric) |
