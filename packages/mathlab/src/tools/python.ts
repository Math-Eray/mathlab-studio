/**
 * SymPy / mpmath / Z3 execution through `uv` (pinned versions, offline after first provision),
 * inside the sandbox. Used for exact arithmetic, identity checks and bounded counterexample search.
 * A numeric search result is evidence about the searched range only — never a proof.
 */
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { runSandboxed, type Isolation } from './sandbox.ts';
import { ensureDir, mathlabHome, resolveBinary } from '../util/system.ts';
import { sha256 } from '../util/core.ts';

export const PY_DEPS = ['sympy==1.14.0', 'mpmath==1.3.0', 'z3-solver==5.4.1.0'];

export interface PythonRun { ok: boolean; stdout: string; stderr: string; code: number | null; timedOut: boolean; isolation: Isolation; durationMs: number; codeHash: string; deps: string[] }

export async function uvBinary(): Promise<string> {
  const b = await resolveBinary(['uv'], [process.env.MATHLAB_UV_BIN ?? '', join(homedir(), '.local/bin/uv'), join(homedir(), '.cargo/bin/uv'), '/opt/homebrew/bin/uv', '/usr/local/bin/uv']);
  if (!b) throw new Error('uv not found — install from https://docs.astral.sh/uv/ to enable the SymPy tool');
  return b;
}

export async function pythonBinary(): Promise<string | null> {
  if (process.env.MATHLAB_PYTHON_BIN !== undefined) {
    const explicit = process.env.MATHLAB_PYTHON_BIN.trim();
    return explicit ? resolveBinary([], [explicit]) : null;
  }
  return resolveBinary(['python3', 'python'], ['/opt/homebrew/bin/python3', '/usr/local/bin/python3', '/usr/bin/python3']);
}

// Cache whether `uv run --offline` has the pinned SymPy environment cached, keyed by (uv, cacheDir).
const uvOfflineReady = new Map<string, boolean>();

async function isUvOfflineReady(uv: string, cache: string): Promise<boolean> {
  const key = `${uv}\0${cache}`;
  const cached = uvOfflineReady.get(key);
  if (cached !== undefined) return cached;
  const { runProcess } = await import('../util/system.ts');
  const r = await runProcess(uv, ['run', '--offline', '--no-project', '--python', '3.12', ...PY_DEPS.flatMap((d) => ['--with', d]), 'python', '-I', '-c', 'pass'], {
    timeoutMs: 15_000,
    env: { ...process.env, UV_CACHE_DIR: cache, PYTHONDONTWRITEBYTECODE: '1' },
  }).catch(() => null);
  const ready = !!r && r.code === 0 && !r.timedOut;
  uvOfflineReady.set(key, ready);
  return ready;
}

/** Ensure the pinned environment is cached (needs network once; runs outside the sandbox). */
export async function provisionPython(): Promise<string> {
  const { runProcess } = await import('../util/system.ts');
  const uv = await uvBinary();
  const r = await runProcess(uv, ['run', '--no-project', '--python', '3.12', ...PY_DEPS.flatMap((d) => ['--with', d]), 'python', '-I', '-c', 'import sympy,mpmath,z3;print(sympy.__version__)'], { timeoutMs: 600_000 });
  if (r.code !== 0) throw new Error(`python provisioning failed: ${r.stderr.slice(-500)}`);
  uvOfflineReady.clear();
  return r.stdout.trim();
}

export async function runPython(code: string, opts: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<PythonRun> {
  const codeHash = sha256(code);
  const cache = process.env.UV_CACHE_DIR ?? join(homedir(), '.cache', 'uv');
  const uv = process.env.MATHLAB_UV_BIN === ''
    ? null
    : await uvBinary().catch(() => null);
  const useUv = uv !== null && await isUvOfflineReady(uv, cache);
  const py = useUv ? null : await pythonBinary();
  if (!useUv && !py) {
    return {
      ok: false,
      stdout: '',
      stderr: 'neither uv (with provisioned SymPy cache) nor python3 found — install uv (https://docs.astral.sh/uv/) or python3 to enable the Python/SymPy tool',
      code: null,
      timedOut: false,
      isolation: 'process',
      durationMs: 0,
      codeHash,
      deps: [],
    };
  }
  const dir = mkdtempSync(join(ensureDir(join(mathlabHome(), 'sandbox', 'py')), 'job-'));
  try {
    writeFileSync(join(dir, 'job.py'), code);
    const r = useUv
      ? await runSandboxed(uv!, ['run', '--offline', '--no-project', '--python', '3.12', ...PY_DEPS.flatMap((d) => ['--with', d]), 'python', '-I', 'job.py'], {
        cwd: dir, timeoutMs: opts.timeoutMs ?? 60_000, signal: opts.signal, writable: [cache, join(homedir(), '.local/share/uv')], env: { UV_CACHE_DIR: cache, PYTHONDONTWRITEBYTECODE: '1' },
      })
      : await runSandboxed(py!, ['-I', 'job.py'], {
        cwd: dir, timeoutMs: opts.timeoutMs ?? 60_000, signal: opts.signal, env: { PYTHONDONTWRITEBYTECODE: '1' },
      });
    const ok = r.code === 0 && !r.timedOut;
    let stderr = r.stderr.slice(-20_000);
    if (!useUv && !ok && /ModuleNotFoundError/.test(stderr)) {
      stderr = `${stderr}\n(uv/SymPy offline cache is not provisioned; run provisionPython() to enable pinned sympy/mpmath/z3)`;
    }
    return { ok, stdout: r.stdout.slice(0, 200_000), stderr, code: r.code, timedOut: r.timedOut, isolation: r.isolation, durationMs: r.durationMs, codeHash, deps: useUv ? PY_DEPS : [] };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
