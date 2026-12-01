/** Process, path and secure-credential helpers. The desktop front end never gets a shell: only the engine spawns fixed argv. */
import { spawn, execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { join } from 'node:path';

export const mathlabHome = (): string => process.env.MATHLAB_HOME ?? join(homedir(), '.mathlab');
export const ensureDir = (p: string): string => { mkdirSync(p, { recursive: true }); return p; };

export interface ProcResult { code: number | null; stdout: string; stderr: string; timedOut: boolean; aborted: boolean }

/** Spawn fixed argv (never a shell string), feed stdin, collect output, honour timeout + abort. */
export function runProcess(file: string, args: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv; stdin?: string; timeoutMs?: number; signal?: AbortSignal; onStdoutLine?: (l: string) => void; maxBuffer?: number } = {}): Promise<ProcResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { cwd: opts.cwd, env: opts.env ?? process.env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', buf = '', timedOut = false, aborted = false;
    const max = opts.maxBuffer ?? 64 * 1024 * 1024;
    const kill = () => { child.kill('SIGTERM'); setTimeout(() => { if (child.exitCode == null && child.signalCode == null) child.kill('SIGKILL'); }, 3000).unref(); };
    const timer = opts.timeoutMs ? setTimeout(() => { timedOut = true; kill(); }, opts.timeoutMs) : undefined;
    const onAbort = () => { aborted = true; kill(); };
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', (d: Buffer) => {
      const s = d.toString('utf8');
      if (stdout.length < max) stdout += s;
      if (opts.onStdoutLine) { buf += s; let i; while ((i = buf.indexOf('\n')) >= 0) { opts.onStdoutLine(buf.slice(0, i)); buf = buf.slice(i + 1); } }
    });
    child.stderr.on('data', (d: Buffer) => { if (stderr.length < max) stderr += d.toString('utf8'); });
    child.on('error', (e) => { if (timer) clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
      if (buf && opts.onStdoutLine) opts.onStdoutLine(buf);
      resolve({ code, stdout, stderr, timedOut, aborted });
    });
    child.stdin.on('error', () => { /* child may exit before reading */ });
    if (opts.stdin !== undefined) child.stdin.end(opts.stdin); else child.stdin.end();
  });
}

export function which(cmd: string): Promise<string | null> {
  return new Promise((res) => execFile(platform() === 'win32' ? 'where' : 'which', [cmd], (err, out) => res(err ? null : out.toString().split(/\r?\n/)[0]!.trim() || null)));
}

/** Where CLIs usually live when a GUI-launched process has a minimal PATH. */
export function commonBinDirs(): string[] {
  const h = homedir(); const dirs = [join(h, '.local/bin'), join(h, '.claude/local'), '/opt/homebrew/bin', '/usr/local/bin'];
  try { for (const v of readdirSync(join(h, '.nvm/versions/node')).sort().reverse()) dirs.push(join(h, '.nvm/versions/node', v, 'bin')); } catch { /* no nvm */ }
  return dirs;
}

/** First existing candidate path or PATH lookup. */
export async function resolveBinary(names: string[], candidates: string[]): Promise<string | null> {
  for (const c of candidates) if (c && existsSync(c)) return c;
  for (const n of names) { const w = await which(n); if (w) return w; }
  return null;
}

/**
 * Secure credential storage: macOS Keychain (`security`), Windows Credential Manager via
 * PowerShell's PasswordVault is not universally available, so on Windows we read an env var the
 * user sets through the OS (documented in SECURITY.md). Values are never logged or put in prompts.
 */
export async function readSecret(name: string): Promise<string | null> {
  const env = process.env[`MATHLAB_${name.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`];
  if (env) return env;
  if (platform() === 'darwin') {
    const r = await runProcess('/usr/bin/security', ['find-generic-password', '-s', 'MathLab Studio', '-a', name, '-w'], { timeoutMs: 5000 }).catch(() => null);
    if (r && r.code === 0) return r.stdout.trim() || null;
  }
  return null;
}
export async function writeSecret(name: string, value: string): Promise<void> {
  if (platform() !== 'darwin') throw new Error('Keychain storage is only implemented on macOS; on Windows set the MATHLAB_* environment variable via System Properties');
  const r = await runProcess('/usr/bin/security', ['add-generic-password', '-U', '-s', 'MathLab Studio', '-a', name, '-w', value], { timeoutMs: 5000 });
  if (r.code !== 0) throw new Error('Keychain write failed');
}
export async function hasSecret(name: string): Promise<boolean> { return (await readSecret(name)) !== null; }
