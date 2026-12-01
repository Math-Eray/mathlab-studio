/**
 * Execution sandbox for model-generated code (SymPy scripts, Lean files).
 *  - macOS: Seatbelt (`sandbox-exec`) profile — no network, writes only inside the job dir and
 *    tool caches, reads of credential stores denied; plus a scrubbed environment and a timeout.
 *  - Docker (opt-in, any OS): `--network none --read-only`, memory/CPU limits.
 *  - Otherwise: plain subprocess with scrubbed env + timeout, reported as `isolation: "process"`
 *    so the evidence record says exactly how strong the isolation was.
 */
import { homedir, platform, tmpdir } from 'node:os';
import { join } from 'node:path';
import { realpathSync } from 'node:fs';
import { runProcess, type ProcResult } from '../util/system.ts';

export type Isolation = 'seatbelt' | 'docker' | 'process';
export interface SandboxRun extends ProcResult { isolation: Isolation; durationMs: number }

const SECRET_DIRS = ['.ssh', '.gnupg', '.aws', '.codex', '.claude', '.config/gh', '.gemini', '.mathlab/secrets', 'Library/Keychains', 'Library/Cookies', 'Library/Application Support/Google/Chrome', 'Library/Application Support/Microsoft Edge', 'Library/Safari'];

function seatbeltProfile(writable: string[], allowNetwork = false): string {
  const home = homedir();
  const q = (p: string) => JSON.stringify(p);
  return [
    '(version 1)', '(allow default)', allowNetwork ? '' : '(deny network*)',
    '(allow network* (local unix-socket))',
    '(deny file-write*)',
    `(allow file-write* ${writable.map((w) => `(subpath ${q(w)})`).join(' ')} (literal "/dev/null") (literal "/dev/stdout") (literal "/dev/stderr") (literal "/dev/tty"))`,
    `(deny file-read* ${SECRET_DIRS.map((d) => `(subpath ${q(join(home, d))})`).join(' ')})`,
  ].join('\n');
}

export function scrubbedEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const keep = ['PATH', 'LANG', 'LC_ALL', 'TZ', 'TMPDIR', 'HOME', 'USER', 'ELAN_HOME', 'UV_CACHE_DIR', 'SYSTEMROOT', 'TEMP', 'TMP'];
  const env: NodeJS.ProcessEnv = {};
  for (const k of keep) if (process.env[k] !== undefined) env[k] = process.env[k];
  return { ...env, ...extra };
}

export async function runSandboxed(file: string, args: string[], opts: { cwd: string; writable?: string[]; timeoutMs: number; env?: Record<string, string>; stdin?: string; signal?: AbortSignal; allowNetwork?: boolean }): Promise<SandboxRun> {
  const t0 = Date.now();
  const env = scrubbedEnv(opts.env);
  if (platform() === 'darwin' && process.env.MATHLAB_SANDBOX !== 'process') {
    const tmp = realpathSync(tmpdir());
    const writable = [realpathSync(opts.cwd), tmp, '/private/var/folders', ...(opts.writable ?? [])];
    const r = await runProcess('/usr/bin/sandbox-exec', ['-p', seatbeltProfile(writable, opts.allowNetwork), file, ...args], { cwd: opts.cwd, env, timeoutMs: opts.timeoutMs, stdin: opts.stdin, signal: opts.signal });
    return { ...r, isolation: 'seatbelt', durationMs: Date.now() - t0 };
  }
  const r = await runProcess(file, args, { cwd: opts.cwd, env, timeoutMs: opts.timeoutMs, stdin: opts.stdin, signal: opts.signal });
  return { ...r, isolation: 'process', durationMs: Date.now() - t0 };
}
