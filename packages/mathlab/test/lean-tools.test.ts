/** Task C — Mathlib setup, structured Lean feedback, automatic tactics, read-only Mathlib in the sandbox. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseLeanDiagnostics, summarizeLeanFailure, tryThisSuggestions } from '../src/tools/lean-diagnostics.ts';
import { tryLeanAutomation, automationSummary, fileHeader } from '../src/tools/lean-automation.ts';
import { MATHLIB, MathlibSetupError, mathlibDir, mathlibProjectFiles, mathlibStatus, setupMathlib, type MathlibStatus } from '../src/tools/mathlib.ts';
import { DEFAULT_TOOLCHAIN, guardLeanSource, leanBinary, leanSandboxWritable, verifyLean } from '../src/tools/lean.ts';
import { setup, defaultRouter, plan, manuscript, type Router } from './testkit.ts';

const LEAN_OUTPUT = [
  '/tmp/p/Proof.lean:3:2: error: unsolved goals',
  'case succ',
  'n : Nat',
  'ih : 2 * n = n + n',
  '⊢ 2 * (n + 1) = n + 1 + (n + 1)',
  '',
  'case zero',
  '⊢ 2 * 0 = 0 + 0',
  "/tmp/p/Proof.lean:5:10: error: unknown identifier 'foo'",
  "/tmp/p/Proof.lean:6:0: warning: declaration uses 'sorry'",
  ...Array.from({ length: 2000 }, (_, i) => `noise line ${i} RAWLOG`),
].join('\n');
const SRC = 'theorem mathlab_main (n : Nat) : 2 * n = n + n := by\n  induction n with\n  | zero => simp\n  | succ n ih => omega\n  exact foo\n';

describe('structured Lean feedback', () => {
  it('parses line, column, message, goals and the source line', () => {
    const d = parseLeanDiagnostics(LEAN_OUTPUT, SRC);
    expect(d.map((x) => [x.line, x.column, x.severity])).toEqual([[3, 2, 'error'], [5, 10, 'error'], [6, 0, 'warning']]);
    expect(d[0]!.goals).toEqual(['case succ n : Nat ih : 2 * n = n + n ⊢ 2 * (n + 1) = n + 1 + (n + 1)', 'case zero ⊢ 2 * 0 = 0 + 0']);
    expect(d[0]!.sourceLine).toBe('| zero => simp');
  });
  it('summarises without copying the raw log', () => {
    const s = summarizeLeanFailure({ stage: 'compile', guardIssues: [], compileOutput: LEAN_OUTPUT }, SRC);
    expect(s).toMatch(/^Lean errors \(2\):/);
    expect(s).toMatch(/1\. line 3, column 2: unsolved goals/);
    expect(s).toMatch(/unsolved goal 2: case zero ⊢ 2 \* 0 = 0 \+ 0/);
    expect(s).toMatch(/2\. line 5, column 10: unknown identifier 'foo'/);
    expect(s).not.toMatch(/RAWLOG/);
    expect(s.length).toBeLessThan(1500);
    expect(summarizeLeanFailure({ stage: 'guard', guardIssues: [{ rule: 'sorry', detail: 'found "sorry"' }], compileOutput: '' })).toMatch(/guard.*sorry/);
  });
  it('reads "Try this" suggestions in both output styles', () => {
    expect(tryThisSuggestions('P.lean:2:2: info: Try this: exact Nat.two_mul n')).toEqual(['exact Nat.two_mul n']);
    expect(tryThisSuggestions('P.lean:2:2: info: Try this:\n  [apply] simp only [Nat.two_mul]')).toEqual(['simp only [Nat.two_mul]']);
  });
});

// A fake `lean` that behaves according to the file it is given (records LEAN_PATH for the read-only check).
let fakeDir = ''; let prevLean: string | undefined;
beforeAll(() => {
  fakeDir = mkdtempSync(join(tmpdir(), 'fake-lean-'));
  const bin = join(fakeDir, 'lean');
  writeFileSync(bin, [
    '#!/bin/sh',
    'if [ "$1" = "--version" ]; then echo "Lean (version 4.36.0, fake, Release)"; exit 0; fi',
    'for f; do :; done',
    'G=/usr/bin/grep',
    '[ -n "$LEAN_PATH" ] && echo "LEAN_PATH_SEEN=$LEAN_PATH"',
    'if $G -q "exact?" "$f"; then echo "$f:2:2: info: Try this: exact Nat.two_mul n"; echo "\'mathlab_main\' depends on axioms: [propext]"; exit 0; fi',
    'if $G -q -e "BAD" -e "simp?" -e "decide" "$f"; then printf "%s\\n" "$f:2:2: error: unsolved goals" "n : Nat" "⊢ 2 * n = n + n"; exit 1; fi',
    'echo "\'mathlab_main\' depends on axioms: [propext]"',
  ].join('\n') + '\n');
  chmodSync(bin, 0o755);
  prevLean = process.env.MATHLAB_LEAN_BIN; process.env.MATHLAB_LEAN_BIN = bin;
});
afterAll(() => { if (prevLean === undefined) delete process.env.MATHLAB_LEAN_BIN; else process.env.MATHLAB_LEAN_BIN = prevLean; });

const STMT = 'theorem mathlab_main (n : Nat) : 2 * n = n + n';
const opts = { trustedAxioms: ['propext', 'Classical.choice', 'Quot.sound'], allowMathlib: false };

describe('automatic tactics after a failed compile', () => {
  it('exact? suggestion becomes the proof and is re-checked; aesop is skipped without Mathlib', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'auto-'));
    const r = await tryLeanAutomation(dir, `-- header\n${STMT} := by\n  BAD\n`, STMT, opts);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tactic).toBe('exact?');
    expect(r.proof).toBe(`-- header\n\n${STMT} := by\n  exact Nat.two_mul n\n`);
    expect(r.report.ok).toBe(true);
    expect(fileHeader(`import Std\nopen Nat\n${STMT} := by simp`)).toBe('import Std\nopen Nat');
  });

  it('reports every attempt when nothing works (in the order exact?, simp?, aesop, decide)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'auto-'));
    const r = await tryLeanAutomation(dir, `${STMT} := by\n  BAD\n`, STMT, { ...opts, tactics: ['simp?', 'aesop', 'decide'] });
    expect(r.ok).toBe(false);
    expect(r.attempts.map((a) => [a.tactic, a.outcome])).toEqual([['simp?', 'failed'], ['aesop', 'skipped'], ['decide', 'failed']]);
    expect(automationSummary(r.attempts)).toMatch(/simp\? → failed .*aesop → skipped; decide → failed/);
  });
});

describe('Mathlib workspace', () => {
  it('is pinned to the Mathlib tag built for Lean 4.36.0, the toolchain MathLab uses', () => {
    expect(MATHLIB.toolchain).toBe(DEFAULT_TOOLCHAIN);
    expect(MATHLIB.tag).toBe('v4.36.0');
    const f = mathlibProjectFiles();
    expect(f['lean-toolchain']).toBe('leanprover/lean4:v4.36.0\n');
    expect(f['lakefile.toml']).toContain(`rev = "${MATHLIB.rev}"`);
    expect(mathlibDir()).toMatch(/\.mathlab|mathlab-test-|lean[\\/]mathlib-v4\.36\.0$/);
  });

  it('refuses to continue when the installed Lean is a different version (no downgrade, nothing fetched)', async () => {
    const calls: string[][] = [];
    const run = async (f: string, a: string[]) => { calls.push([f, ...a]); return { code: 0, stdout: 'Lean (version 4.35.0, x86_64)', stderr: '', timedOut: false, aborted: false }; };
    await expect(setupMathlib({ dir: mkdtempSync(join(tmpdir(), 'ml-')), run, lake: '/x/lake', lean: '/x/lean' })).rejects.toThrow(MathlibSetupError);
    await expect(setupMathlib({ dir: mkdtempSync(join(tmpdir(), 'ml-')), run, lake: '/x/lake', lean: '/x/lean' })).rejects.toThrow(/does not downgrade/);
    expect(calls.every((c) => c[1] === '--version')).toBe(true);
  });

  it('setup: pinned update, cache, LEAN_PATH recorded, smoke compile, package files read-only', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ml-'));
    const lib = join(dir, '.lake', 'packages', 'mathlib', '.lake', 'build', 'lib', 'lean');
    const steps: string[] = [];
    const run = async (_f: string, a: string[]) => {
      steps.push(a.join(' '));
      const ok = (stdout = '') => ({ code: 0, stdout, stderr: '', timedOut: false, aborted: false });
      if (a[0] === '--version') return ok('Lean (version 4.36.0, arm64-apple-darwin, Release)');
      if (a[0] === 'update') { mkdirSync(lib, { recursive: true }); writeFileSync(join(lib, 'Mathlib.olean'), 'x'); writeFileSync(join(dir, 'lake-manifest.json'), JSON.stringify({ packages: [{ name: 'mathlib', rev: MATHLIB.rev }] })); return ok(); }
      if (a.join(' ') === 'env printenv LEAN_PATH') return ok(`${lib}\n`);
      return ok();
    };
    const st = await setupMathlib({ dir, run, lake: '/x/lake', lean: '/x/lean' });
    expect(steps).toEqual(['--version', 'update mathlib', 'exe cache get', 'env printenv LEAN_PATH', 'env lean MathlabCheck.lean']);
    expect(st.ready).toBe(true);
    expect(st.leanPath).toBe(lib);
    expect(statSync(join(lib, 'Mathlib.olean')).mode & 0o222).toBe(0); // read-only on disk
    expect(mathlibStatus(dir).ready).toBe(true);
    expect(mathlibStatus(mkdtempSync(join(tmpdir(), 'ml-'))).ready).toBe(false);
  });

  it('a wrong pin from lake is refused', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ml-'));
    const run = async (_f: string, a: string[]) => {
      if (a[0] === 'update') writeFileSync(join(dir, 'lake-manifest.json'), JSON.stringify({ packages: [{ name: 'mathlib', rev: 'deadbeef' }] }));
      return { code: 0, stdout: a[0] === '--version' ? 'Lean (version 4.36.0)' : '', stderr: '', timedOut: false, aborted: false };
    };
    await expect(setupMathlib({ dir, run, lake: '/x/lake', lean: '/x/lean' })).rejects.toThrow(/expected fc4f59e5/);
  });
});

describe('Mathlib in the Lean checker', () => {
  const ready = (leanPath: string): MathlibStatus => ({ ready: true, dir: '/ml', tag: MATHLIB.tag, rev: MATHLIB.rev, toolchain: MATHLIB.toolchain, leanPath, problems: [] });

  it('imports are allowed only when Mathlib is requested; the Mathlib workspace is never writable in the sandbox', () => {
    expect(guardLeanSource('import Mathlib\n', { allowMathlib: false })[0]!.rule).toBe('import');
    expect(guardLeanSource('import Mathlib\n', { allowMathlib: true })).toEqual([]);
    const w = leanSandboxWritable(join(homedir(), '.elan'));
    expect(w.some((p) => p.includes('mathlib') || p.includes('.mathlab'))).toBe(false);
  });

  it('a Mathlib proof is checked with the recorded LEAN_PATH and the report records the pinned revision', async () => {
    const r = await verifyLean(mkdtempSync(join(tmpdir(), 'v-')), `import Mathlib\n\n${STMT} := by\n  omega\n`, STMT, { ...opts, allowMathlib: true, mathlib: ready('/ml/lib/lean') });
    expect(r.ok).toBe(true);
    expect(r.compileOutput).toContain('LEAN_PATH_SEEN=/ml/lib/lean');
    expect(r.mathlib).toEqual({ tag: MATHLIB.tag, rev: MATHLIB.rev });
  });

  it('Mathlib requested but not set up → toolchain stage with the setup command', async () => {
    const r = await verifyLean(mkdtempSync(join(tmpdir(), 'v-')), `import Mathlib\n\n${STMT} := by\n  omega\n`, STMT, { ...opts, allowMathlib: true, mathlib: { ...ready(''), ready: false, problems: ['Mathlib is not set up'] } });
    expect(r.stage).toBe('toolchain');
    expect(r.compileOutput).toMatch(/setup-mathlib/);
  });
});

describe('engine integration', () => {
  const problem = { title: 'Doubling', statement: 'Prove that for every natural number $n$, $2n = n + n$.' };
  const router = (formal: (call: number, prompt: string) => unknown): Router => {
    let n = 0;
    return (node, slot, call, prompt) => {
      switch (node) {
        case 'PLANNING': return { ...plan, needsLean: true };
        case 'FORMALIZE_STATEMENT': return { leanStatement: STMT, usesMathlib: false, notes: '' };
        case 'STATEMENT_ALIGNMENT': return { aligned: true, differences: [], strengthRelation: 'EQUIVALENT' };
        case 'REVERSE_TRANSLATION': return { translation: 'the same statement', quantifiers: [], hypotheses: [], conclusion: 'same' };
        case 'REVERSE_ALIGNMENT': return { aligned: true, differences: [], strengthRelation: 'EQUIVALENT' };
        case 'FORMAL_VERIFICATION': return formal(++n, prompt);
        case 'MANUSCRIPT_GENERATION': return manuscript;
        default: return defaultRouter(node, slot, call, prompt);
      }
    };
  };

  it('a failed compile is rescued by automatic tactics without another model call', async () => {
    const { engine, slots, store } = setup(router(() => ({ leanStatement: STMT, leanProof: `${STMT} := by\n  BAD\n`, alignmentNotes: '', usesMathlib: false })));
    const id = engine.create(problem, { slots, mode: 'strict-formal' });
    expect(await engine.run(id)).toBe('WAITING_FOR_HUMAN');
    const w = engine.working(id);
    expect(w.formal?.verified).toBe(true);
    expect((w.formal!.report as any).source).toContain('exact Nat.two_mul n');
    expect(store.all<any>("SELECT count(*) AS n FROM node_runs WHERE research_id = ? AND node = 'FORMAL_VERIFICATION' AND status = 'SUCCEEDED'", id)[0].n).toBe(1);
    expect(store.all("SELECT * FROM events WHERE research_id = ? AND type = 'lean.automation'", id)).toHaveLength(1);
  });

  it('when automation fails, the next attempt gets the structured summary (not the raw log)', async () => {
    const prompts: string[] = [];
    const { engine, slots } = setup(router((n, prompt) => {
      prompts.push(prompt);
      return { leanStatement: STMT, leanProof: n === 1 ? `${STMT} := by\n  BAD\n  simp?\n` : `${STMT} := by\n  omega\n`, alignmentNotes: '', usesMathlib: false };
    }));
    // Restrict automation so that it cannot rescue attempt 1 (exact? would): make the file unrescuable by the fake.
    const prevBin = process.env.MATHLAB_LEAN_BIN!;
    const bin = join(fakeDir, 'lean-noexact');
    writeFileSync(bin, '#!/bin/sh\nif [ "$1" = "--version" ]; then echo "Lean (version 4.36.0, fake)"; exit 0; fi\nfor f; do :; done\nif /usr/bin/grep -q -e BAD -e "?" -e decide "$f"; then printf "%s\\n" "RAWLOG-TAIL build noise" "$f:2:2: error: unsolved goals" "n : Nat" "⊢ 2 * n = n + n"; exit 1; fi\necho "\'mathlab_main\' depends on axioms: [propext]"\n');
    chmodSync(bin, 0o755);
    process.env.MATHLAB_LEAN_BIN = bin;
    try {
      const id = engine.create(problem, { slots, mode: 'strict-formal' });
      expect(await engine.run(id)).toBe('WAITING_FOR_HUMAN');
      expect(prompts).toHaveLength(2);
      expect(prompts[1]).toMatch(/structured summary/);
      expect(prompts[1]).toMatch(/line 2, column 2: unsolved goals/);
      expect(prompts[1]).toMatch(/unsolved goal 1: n : Nat ⊢ 2 \* n = n \+ n/);
      expect(prompts[1]).toMatch(/Automatic tactics tried on the whole goal: exact\? → failed/);
      expect(prompts[1]).not.toMatch(/RAWLOG-TAIL/);
    } finally { process.env.MATHLAB_LEAN_BIN = prevBin; }
  });

  it('strict mode without Mathlib set up stops for the user instead of retrying (one model call)', async () => {
    const { engine, slots, store } = setup(router(() => ({ leanStatement: STMT, leanProof: `import Mathlib\n\n${STMT} := by\n  omega\n`, alignmentNotes: '', usesMathlib: true })));
    const id = engine.create(problem, { slots, mode: 'strict-formal' });
    expect(await engine.run(id)).toBe('PAUSED');
    expect(engine.working(id).waiting?.remedy).toMatch(/setup-mathlib/);
    expect(store.all<any>("SELECT count(*) AS n FROM node_runs WHERE research_id = ? AND node = 'FORMAL_VERIFICATION'", id)[0].n).toBe(1);
  });
});

// Real Lean + real Mathlib (runs only where `mathlab lean setup-mathlib` has been done; skipped otherwise).
const realStatus = mathlibStatus(join(homedir(), '.mathlab', 'lean', `mathlib-${MATHLIB.tag}`));
describe.skipIf(!realStatus.ready || !existsSync(join(homedir(), '.elan', 'bin', 'lean')))('real Mathlib (requires setup-mathlib)', () => {
  const STMT2 = 'theorem mathlab_main (a b : ℕ) : (a + b) ^ 2 = a ^ 2 + 2 * a * b + b ^ 2';
  const BAD2 = 'theorem mathlab_main (a b : ℕ) : (a + b) ^ 2 = a ^ 2 + b ^ 2';
  it('a simple Mathlib lemma passes and a wrong proof is rejected', async () => {
    const prev = process.env.MATHLAB_LEAN_BIN; delete process.env.MATHLAB_LEAN_BIN;
    try {
      expect(await leanBinary()).toBeTruthy();
      const ok = await verifyLean(mkdtempSync(join(tmpdir(), 'ml-real-')), `import Mathlib.Tactic\n\n${STMT2} := by\n  ring\n`, STMT2, { ...opts, allowMathlib: true, mathlib: realStatus });
      expect(ok.ok, ok.compileOutput.slice(-500)).toBe(true);
      expect(ok.mathlib?.rev).toBe(MATHLIB.rev);
      const bad = await verifyLean(mkdtempSync(join(tmpdir(), 'ml-real-')), `import Mathlib.Tactic\n\n${BAD2} := by\n  ring\n`, BAD2, { ...opts, allowMathlib: true, mathlib: realStatus });
      expect(bad.ok).toBe(false);
      expect(bad.stage).toBe('compile');
    } finally { if (prev !== undefined) process.env.MATHLAB_LEAN_BIN = prev; }
  }, 600_000);
});
