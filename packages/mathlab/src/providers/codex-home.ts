/**
 * Restricted Codex home — MathLab's own implementation (Phase 1a), replacing cezar's `prepareRestrictedCodexHome`.
 *
 * Why: plain `codex exec` loads the user's global ~/.codex/AGENTS.md, skills, plugins and MCP servers (verified
 * 2026-11-30). Every MathLab call therefore runs with:
 *  - its own CODEX_HOME (`~/.mathlab/codex/home`) holding a config that disables tools, plugins, memories, web search,
 *    project docs and multi-agent features (validated with `codex features list` on codex-cli 0.172.0;
 *    `unified_exec` still reports true there — see SECURITY_AUDIT S-6);
 *  - a sealed HOME (`~/.mathlab/codex/sealed-home`) so nothing else under the user's home is picked up;
 *  - a scrubbed environment (PATH, HOME, CODEX_HOME, LANG, TMPDIR only) — no API keys, so the subscription login is
 *    used and nothing is billed to an API account;
 *  - the only link to the account: a symlink to the user's official `auth.json`, accepted only if that is a regular
 *    file. MathLab never reads or copies its contents; only the official binary does.
 */
import { existsSync, lstatSync, mkdirSync, readlinkSync, symlinkSync, unlinkSync, writeFileSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { mathlabHome } from '../util/system.ts';

export const RESTRICTED_CODEX_CONFIG = `# Written by MathLab Studio. Regenerated on every call; edits are overwritten.
sandbox_mode = "read-only"
approval_policy = "never"
project_doc_max_bytes = 0
web_search = "disabled"
check_for_update_on_startup = false
include_apps_instructions = false

[features]
apps = false
browser_use = false
computer_use = false
goals = false
hooks = false
image_generation = false
memories = false
multi_agent = false
multi_agent_v2 = false
plugins = false
plugin_sharing = false
remote_plugin = false
shell_tool = false
shell_snapshot = false
unified_exec = false
skill_search = false
skill_mcp_dependency_install = false
`;

/** Features that must report `false` in `codex features list` under the restricted home (checked by tests). */
export const MUST_BE_DISABLED = ['apps', 'browser_use', 'computer_use', 'hooks', 'memories', 'multi_agent', 'plugins', 'shell_tool', 'skill_search'];

export interface RestrictedCodexHome { codexHome: string; sealedHome: string; env: NodeJS.ProcessEnv; authLinked: boolean }

const ENV_KEEP = ['PATH', 'LANG', 'LC_ALL', 'TMPDIR'];

export function userCodexAuthPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(env.CODEX_HOME || join(env.HOME || homedir(), '.codex'), 'auth.json');
}

export function prepareRestrictedCodexHome(opts: { root?: string; authSource?: string; env?: NodeJS.ProcessEnv } = {}): RestrictedCodexHome {
  const root = opts.root ?? join(mathlabHome(), 'codex');
  const codexHome = join(root, 'home'); const sealedHome = join(root, 'sealed-home');
  mkdirSync(codexHome, { recursive: true, mode: 0o700 }); mkdirSync(sealedHome, { recursive: true, mode: 0o700 });
  const cfg = join(codexHome, 'config.toml');
  if (!existsSync(cfg) || readFileSync(cfg, 'utf8') !== RESTRICTED_CODEX_CONFIG) writeFileSync(cfg, RESTRICTED_CODEX_CONFIG, { mode: 0o600 });
  // Never let a user-level AGENTS.md or skills directory live in the restricted home.
  for (const stray of ['AGENTS.md', 'AGENTS.override.md']) { const p = join(codexHome, stray); if (existsSync(p)) unlinkSync(p); }

  const src = opts.authSource ?? userCodexAuthPath(opts.env);
  const link = join(codexHome, 'auth.json');
  let authLinked = false;
  let srcOk = false; try { srcOk = lstatSync(src).isFile(); } catch { srcOk = false; }
  let current: string | null = null; try { current = lstatSync(link).isSymbolicLink() ? readlinkSync(link) : '<not-a-link>'; } catch { current = null; }
  if (srcOk) {
    if (current !== src) { if (current !== null) unlinkSync(link); symlinkSync(src, link); }
    authLinked = true;
  } else if (current !== null) unlinkSync(link);

  const base = opts.env ?? process.env;
  const env: NodeJS.ProcessEnv = {};
  for (const k of ENV_KEEP) if (base[k]) env[k] = base[k];
  env.HOME = sealedHome; env.CODEX_HOME = codexHome;
  return { codexHome, sealedHome, env, authLinked };
}
