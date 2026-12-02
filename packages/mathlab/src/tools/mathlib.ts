/**
 * Mathlib for the Lean checker (`mathlab lean setup-mathlib`).
 *
 * A pinned Lake workspace under ~/.mathlab/lean/mathlib-<tag>:
 *   - Mathlib tag v4.36.0, commit fc4f59e5…, whose own lean-toolchain is leanprover/lean4:v4.36.0 (the
 *     toolchain MathLab uses). Setup refuses to continue if the installed Lean reports another version;
 *     it never downgrades or upgrades anything by itself.
 *   - `lake update` fetches Mathlib and its dependencies at the manifest revisions; `lake exe cache get`
 *     downloads the prebuilt .olean cache (several GB) instead of compiling Mathlib.
 *   - `LEAN_PATH` is recorded once. Proofs are then checked with plain `lean` + that `LEAN_PATH`, in the
 *     proof's own directory, so the Mathlib workspace is never the sandbox's working directory and is never
 *     in its writable set; after setup its package files are additionally made read-only on disk.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { mathlabHome, resolveBinary, runProcess, type ProcResult } from '../util/system.ts';

export const MATHLIB = {
  tag: 'v4.36.0',
  rev: 'fc4f59e577feb1a4956671bc04ac18aaaf8cd842',
  git: 'https://github.com/leanprover-community/mathlib4',
  toolchain: 'leanprover/lean4:v4.36.0', // = DEFAULT_TOOLCHAIN in lean.ts (asserted by a test)
  leanVersion: '4.36.0',
} as const;

export const mathlibDir = (): string => join(mathlabHome(), 'lean', `mathlib-${MATHLIB.tag}`);
const statusFile = (dir: string) => join(dir, 'mathlab-mathlib.json');

export interface MathlibStatus {
  ready: boolean;
  dir: string;
  tag: string; rev: string; toolchain: string;
  leanVersion?: string;
  leanPath?: string;
  setupAt?: string;
  problems: string[];
}

export function mathlibProjectFiles(): Record<string, string> {
  return {
    'lean-toolchain': `${MATHLIB.toolchain}\n`,
    'lakefile.toml': [
      'name = "mathlab_mathlib"', 'version = "0.1.0"', 'defaultTargets = []', '',
      '[[require]]', 'name = "mathlib"', `git = "${MATHLIB.git}"`, `rev = "${MATHLIB.rev}" # tag ${MATHLIB.tag}`, '',
    ].join('\n'),
    'MathlabCheck.lean': 'import Mathlib.Data.Nat.Basic\n\ntheorem mathlab_setup_check (n : ℕ) : n + 0 = n := Nat.add_zero n\n',
  };
}

export function mathlibStatus(dir = mathlibDir()): MathlibStatus {
  const base: MathlibStatus = { ready: false, dir, tag: MATHLIB.tag, rev: MATHLIB.rev, toolchain: MATHLIB.toolchain, problems: [] };
  if (!existsSync(statusFile(dir))) return { ...base, problems: ['Mathlib is not set up (run `npm run mathlab -- lean setup-mathlib`)'] };
  try {
    const s = JSON.parse(readFileSync(statusFile(dir), 'utf8')) as Partial<MathlibStatus>;
    const problems: string[] = [];
    if (s.rev !== MATHLIB.rev) problems.push(`the workspace is pinned to ${s.rev ?? '?'}, expected ${MATHLIB.rev}; re-run setup`);
    // Lake also lists build dirs of packages without Lean libraries (e.g. Cli, the empty root project); only the
    // directories Mathlib actually loads from must exist.
    const missing = (s.leanPath ?? '').split(':').filter(Boolean).filter((p) => /\/packages\/(mathlib|batteries|Qq|aesop|proofwidgets|plausible|importGraph|LeanSearchClient)\/|\/toolchains\//.test(p)).filter((p) => !existsSync(p));
    if (!s.leanPath) problems.push('LEAN_PATH was not recorded; re-run setup');
    else if (missing.length) problems.push(`LEAN_PATH entries are missing: ${missing.slice(0, 3).join(', ')}`);
    return { ...base, ...s, dir, problems, ready: problems.length === 0 };
  } catch (e) { return { ...base, problems: [`unreadable status file: ${(e as Error).message}`] }; }
}

export type Runner = (file: string, args: string[], opts: { cwd: string; timeoutMs: number; signal?: AbortSignal }) => Promise<ProcResult>;

export class MathlibSetupError extends Error {}

function setWritable(path: string, writable: boolean): void {
  // Recursively toggle the owner/group/other write bits (directories keep their execute bits).
  const st = statSync(path);
  const mode = writable ? st.mode | 0o200 : st.mode & ~0o222;
  if (st.isDirectory()) {
    if (writable) chmodSync(path, mode & 0o7777);
    for (const e of readdirSync(path)) setWritable(join(path, e), writable);
    if (!writable) chmodSync(path, mode & 0o7777);
  } else if (st.isFile()) chmodSync(path, mode & 0o7777);
}

/**
 * Create / update the pinned workspace. Steps are logged; long downloads are expected
 * (`lake update` clones Mathlib, `lake exe cache get` downloads the prebuilt cache).
 */
export async function setupMathlib(opts: { dir?: string; run?: Runner; log?: (s: string) => void; signal?: AbortSignal; lake?: string; lean?: string } = {}): Promise<MathlibStatus> {
  const dir = opts.dir ?? mathlibDir();
  const log = opts.log ?? (() => {});
  const run: Runner = opts.run ?? ((f, a, o) => runProcess(f, a, { cwd: o.cwd, timeoutMs: o.timeoutMs, signal: o.signal }));
  const elanBin = join(process.env.ELAN_HOME ?? join(homedir(), '.elan'), 'bin');
  const lake = opts.lake ?? await resolveBinary(['lake'], [join(elanBin, 'lake')]);
  const lean = opts.lean ?? await resolveBinary(['lean'], [process.env.MATHLAB_LEAN_BIN ?? '', join(elanBin, 'lean')]);
  if (!lake || !lean) throw new MathlibSetupError('Lean/Lake not found. Install elan (https://lean-lang.org/install/) first.');

  mkdirSync(dir, { recursive: true });
  const packages = join(dir, '.lake', 'packages');
  if (existsSync(packages)) setWritable(packages, true); // a previous setup made them read-only
  for (const [f, c] of Object.entries(mathlibProjectFiles())) writeFileSync(join(dir, f), c);

  const must = async (what: string, file: string, args: string[], timeoutMs: number): Promise<ProcResult> => {
    log(`→ ${what}: ${[file, ...args].join(' ')}`);
    const r = await run(file, args, { cwd: dir, timeoutMs, signal: opts.signal });
    if (r.code !== 0) throw new MathlibSetupError(`${what} failed (exit ${r.code}${r.timedOut ? ', timed out' : ''}):\n${`${r.stdout}\n${r.stderr}`.trim().split('\n').slice(-15).join('\n')}`);
    return r;
  };

  // 1. The toolchain elan selects for the pinned lean-toolchain must be exactly the one Mathlib was built for.
  const ver = await must('check Lean version', lean, ['--version'], 10 * 60_000);
  const reported = /version (\d+\.\d+\.\d+(?:-[\w.]+)?)/.exec(ver.stdout)?.[1];
  if (reported !== MATHLIB.leanVersion) {
    throw new MathlibSetupError(`Lean ${reported ?? '(unknown)'} is installed for this workspace, but Mathlib ${MATHLIB.tag} requires Lean ${MATHLIB.leanVersion}. Nothing was changed: MathLab does not downgrade or upgrade Lean by itself. Install ${MATHLIB.toolchain} with elan, or ask for a Mathlib revision matching your Lean.`);
  }
  // 2. Dependencies at the pinned revisions, then the prebuilt cache.
  await must('fetch Mathlib and dependencies', lake, ['update', 'mathlib'], 60 * 60_000);
  const manifest = JSON.parse(readFileSync(join(dir, 'lake-manifest.json'), 'utf8')) as { packages: Array<{ name: string; rev: string }> };
  const pinned = manifest.packages.find((p) => p.name === 'mathlib')?.rev;
  if (pinned !== MATHLIB.rev) throw new MathlibSetupError(`lake resolved mathlib to ${pinned ?? '(none)'}, expected ${MATHLIB.rev}`);
  await must('download the prebuilt Mathlib cache', lake, ['exe', 'cache', 'get'], 120 * 60_000);
  // 3. Record LEAN_PATH and prove that a Mathlib import elaborates.
  const env = await must('read LEAN_PATH', lake, ['env', 'printenv', 'LEAN_PATH'], 10 * 60_000);
  const leanPath = env.stdout.trim().split('\n').pop()!.trim();
  await must('compile a Mathlib smoke file', lake, ['env', 'lean', 'MathlabCheck.lean'], 20 * 60_000);
  // 4. Read-only on disk from now on.
  if (existsSync(packages)) setWritable(packages, false);
  const status: MathlibStatus = { ready: true, dir, tag: MATHLIB.tag, rev: MATHLIB.rev, toolchain: MATHLIB.toolchain, leanVersion: reported, leanPath, setupAt: new Date().toISOString(), problems: [] };
  writeFileSync(statusFile(dir), JSON.stringify(status, null, 2));
  log(`✓ Mathlib ${MATHLIB.tag} ready at ${dir} (read-only)`);
  return mathlibStatus(dir);
}
