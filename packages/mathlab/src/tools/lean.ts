/**
 * Lean 4 formal verification (spec §14).
 *
 * A proof is accepted only if ALL of these hold:
 *  1. Static guard: no `sorry`/`admit`, no `axiom`/`constant` declarations, no `unsafe`,
 *     `implemented_by`/`extern`, no `#exit`, no kernel-skipping options, no user `macro`/`elab`/
 *     `syntax`/`notation` (which could redefine what the statement means), imports restricted.
 *  2. Statement lock: the frozen formal statement (fixed before proving and checked for alignment
 *     with the natural-language problem by an independent reviewer) appears verbatim, under the
 *     fixed name, so the prover cannot weaken or swap the goal.
 *  3. Lean elaborates and kernel-checks the file with exit 0 and no `error:` lines.
 *  4. `#print axioms <name>` lists only trusted axioms (default: propext, Classical.choice,
 *     Quot.sound); `sorryAx` or anything else fails.
 * The toolchain version is pinned per project (`lean-toolchain`) and recorded in the report.
 */
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { runSandboxed, type Isolation } from './sandbox.ts';
import { resolveBinary, runProcess } from '../util/system.ts';
import { sha256 } from '../util/core.ts';
import { mathlibStatus, type MathlibStatus } from './mathlib.ts';

export const DEFAULT_TOOLCHAIN = 'leanprover/lean4:v4.36.0';
export const THEOREM_NAME = 'mathlab_main';

export interface LeanGuardIssue { rule: string; detail: string }
export interface LeanReport {
  ok: boolean;
  stage: 'guard' | 'statement-lock' | 'compile' | 'axioms' | 'passed' | 'toolchain';
  guardIssues: LeanGuardIssue[];
  statementLocked: boolean;
  compileOutput: string;
  axioms: string[];
  untrustedAxioms: string[];
  toolchain: string;
  leanVersion: string;
  isolation: Isolation | 'none';
  fileHash: string;
  statementHash: string;
  /** Name of the checked theorem (the `#print axioms` target). */
  theoremName: string;
  /** ISO time at which the kernel check finished; set only for a passing run. */
  verifiedAt?: string;
  /** Pinned Mathlib used for this check (absent for core-only checks). */
  mathlib?: { tag: string; rev: string };
  durationMs: number;
}

const stripComments = (src: string): string => src.replace(/\/-[\s\S]*?-\//g, ' ').replace(/--[^\n]*/g, ' ');
const norm = (s: string): string => s.replace(/\s+/g, ' ').trim();

export function guardLeanSource(src: string, opts: { allowMathlib: boolean }): LeanGuardIssue[] {
  const code = stripComments(src);
  const issues: LeanGuardIssue[] = [];
  const rules: Array<[string, RegExp]> = [
    ['sorry', /\bsorry\b/], ['admit', /\badmit\b/], ['sorryAx', /\bsorryAx\b/],
    ['axiom-declaration', /(?:^|[\s\]])(?:axiom|constant|opaque)\s+[^\s:]/m],
    ['unsafe', /\bunsafe\b/], ['implemented_by', /implemented_by/], ['extern', /@\[\s*extern/],
    ['exit', /#exit/], ['kernel-skip', /debug\.skipKernelTC|maxRecDepth\s+0/],
    ['custom-syntax', /(?:^|[\s\]])(?:macro|macro_rules|elab|elab_rules|syntax|notation|infix|infixl|infixr|prefix|postfix)\s/m],
    ['native-decide', /\bnative_decide\b|Lean\.ofReduceBool/],
    ['run-cmd', /#eval|run_cmd|run_tac/],
  ];
  for (const [rule, re] of rules) { const m = re.exec(code); if (m) issues.push({ rule, detail: `found "${m[0].trim()}"` }); }
  for (const m of code.matchAll(/^\s*import\s+([^\n]+)/gm)) {
    for (const mod of m[1]!.trim().split(/\s+/)) {
      const ok = opts.allowMathlib ? /^(Mathlib|Batteries|Aesop|Qq|Std|Init|Lean)(\.|$)/.test(mod) : /^(Init|Std)(\.|$)/.test(mod);
      if (!ok) issues.push({ rule: 'import', detail: `import ${mod} is not allowed` });
    }
  }
  return issues;
}

/**
 * Statement-context check (Directive §11/§12, Phase 4b): the locked statement can be made to mean something else by what
 * comes before it in the same file. Rejected before the theorem: `variable` (becomes a hidden hypothesis),
 * `set_option autoImplicit`/`relaxedAutoImplicit` (unbound names silently become variables), `instance` / `attribute`
 * (changes how the statement elaborates), and any definition of a name the statement uses (definition substitution).
 * After the theorem, redefining a name the statement uses is also rejected (it cannot change the checked statement, but
 * it makes the file misleading to read).
 */
export function statementContextIssues(src: string, lockedStatement: string): LeanGuardIssue[] {
  const code = stripComments(src);
  const header = new RegExp(`theorem\\s+${THEOREM_NAME}\\b`).exec(code);
  const before = header ? code.slice(0, header.index) : code;
  const issues: LeanGuardIssue[] = [];
  const pre: Array<[string, RegExp, string]> = [
    ['hidden-variable', /(?:^|\n)\s*variable\b/, '`variable` before the theorem can add hypotheses to the statement'],
    ['auto-implicit', /set_option\s+(?:relaxedAutoImplicit|autoImplicit)\s+true/, 'autoImplicit lets unbound names become variables of the statement'],
    ['pre-statement-instance', /(?:^|\n)\s*(?:@\[[^\]]*\]\s*)?(?:(?:private|protected|noncomputable|local|scoped)\s+)*instance\b/, 'an instance before the theorem changes how the statement elaborates'],
    ['pre-statement-attribute', /(?:^|\n)\s*attribute\s*\[/, 'an attribute change before the theorem can change how the statement elaborates'],
  ];
  for (const [rule, re, detail] of pre) if (re.test(before)) issues.push({ rule, detail });
  const lockedCode = stripComments(lockedStatement);
  const lockedDefs = new Set<string>();
  const defRe = /(?:^|\n)\s*(?:@\[[^\]]*\]\s*)?(?:(?:private|protected|noncomputable|partial|local|scoped)\s+)*(?:def|abbrev|structure|inductive|class|theorem|lemma)\s+([A-Za-z_][A-Za-z0-9_'.]*)/g;
  for (const m of lockedCode.matchAll(defRe)) lockedDefs.add(m[1]!);
  const used = new Set((norm(lockedStatement).replace(new RegExp(`\\btheorem\\s+${THEOREM_NAME}\\b`), '').match(/[A-Za-z_][A-Za-z0-9_'.]*/g) ?? []).flatMap((n) => [n, n.split('.').at(-1)!]));
  for (const m of code.matchAll(defRe)) {
    const name = m[1]!; if (name === THEOREM_NAME) continue;
    // Helper definitions that are part of the locked statement itself are verified verbatim by statementLocked().
    if (lockedDefs.has(name)) continue;
    if (used.has(name) || used.has(name.split('.').at(-1)!)) issues.push({ rule: 'definition-substitution', detail: `the file defines \`${name}\`, which the locked statement uses` });
  }
  return issues;
}

/** The locked statement (including any helper defs it declares before `theorem mathlab_main`) must appear verbatim (modulo whitespace). */
export function statementLocked(src: string, lockedStatement: string): boolean {
  const s = norm(stripComments(src));
  const l = norm(lockedStatement).replace(/\s*:=\s*$/, '');
  if (!new RegExp(`\\btheorem\\s+${THEOREM_NAME}\\b`).test(l)) return false;
  const idx = s.indexOf(l);
  if (idx < 0) return false;
  const after = s.slice(idx + l.length).trimStart();
  return after.startsWith(':=') || after.startsWith('by') || after.startsWith('where');
}

export function parseAxioms(output: string): string[] | null {
  const m = /'mathlab_main' (?:depends on axioms: \[([^\]]*)\]|does not depend on any axioms)/.exec(output.replace(/\n\s+/g, ' '));
  if (!m) return null;
  return m[1] ? m[1].split(',').map((a) => a.trim()).filter(Boolean) : [];
}

export async function leanBinary(): Promise<string | null> {
  return resolveBinary(['lean'], [process.env.MATHLAB_LEAN_BIN ?? '', join(homedir(), '.elan/bin/lean')]);
}

/** Directories (besides the proof's own working directory) the Lean sandbox may write: never Mathlib. */
export function leanSandboxWritable(elanHome: string): string[] { return [elanHome]; }

export async function verifyLean(projectDir: string, source: string, lockedStatement: string, opts: { trustedAxioms: string[]; allowMathlib?: boolean; toolchain?: string; timeoutMs?: number; signal?: AbortSignal; mathlib?: MathlibStatus }): Promise<LeanReport> {
  const t0 = Date.now();
  const toolchain = opts.toolchain ?? DEFAULT_TOOLCHAIN;
  const base: LeanReport = { ok: false, stage: 'guard', guardIssues: [], statementLocked: false, compileOutput: '', axioms: [], untrustedAxioms: [], toolchain, leanVersion: '', isolation: 'none', fileHash: sha256(source), statementHash: sha256(norm(lockedStatement)), theoremName: THEOREM_NAME, durationMs: 0 };
  const done = (r: Partial<LeanReport>): LeanReport => ({ ...base, ...r, durationMs: Date.now() - t0 });

  const guardIssues = guardLeanSource(source, { allowMathlib: !!opts.allowMathlib });
  if (guardIssues.length) return done({ stage: 'guard', guardIssues });
  const ctxIssues = statementContextIssues(source, lockedStatement);
  if (ctxIssues.length) return done({ stage: 'guard', guardIssues: ctxIssues, statementLocked: statementLocked(source, lockedStatement) });
  if (!statementLocked(source, lockedStatement)) return done({ stage: 'statement-lock', guardIssues, statementLocked: false, compileOutput: 'the locked formal statement was not found verbatim — the goal may have been changed or weakened' });

  const lean = await leanBinary();
  if (!lean) return done({ stage: 'toolchain', statementLocked: true, compileOutput: 'Lean is not installed (install elan: https://lean-lang.org/install/)' });
  mkdirSync(projectDir, { recursive: true });
  writeFileSync(join(projectDir, 'lean-toolchain'), `${toolchain}\n`);
  const file = join(projectDir, 'Proof.lean');
  writeFileSync(file, `${source.trimEnd()}\n\n#print axioms ${THEOREM_NAME}\n`);
  const ver = await runProcess(lean, ['--version'], { cwd: projectDir, timeoutMs: 60_000 });
  const elanHome = process.env.ELAN_HOME ?? join(homedir(), '.elan');
  // Mathlib: plain `lean` with the LEAN_PATH recorded at setup. The proof's own directory is the only
  // writable project directory; the Mathlib workspace is read-only (not in the sandbox's writable set).
  const env: Record<string, string> = { ELAN_HOME: elanHome };
  let mathlib: MathlibStatus | undefined;
  if (opts.allowMathlib) {
    mathlib = opts.mathlib ?? mathlibStatus();
    if (!mathlib.ready || !mathlib.leanPath) return done({ stage: 'toolchain', statementLocked: true, compileOutput: `Mathlib requested but not available: ${mathlib.problems.join('; ') || 'not set up'} (run \`npm run mathlab -- lean setup-mathlib\`)` });
    if (mathlib.toolchain !== toolchain) return done({ stage: 'toolchain', statementLocked: true, compileOutput: `Mathlib ${mathlib.tag} is built for ${mathlib.toolchain}, the proof is pinned to ${toolchain}` });
    env.LEAN_PATH = mathlib.leanPath;
  }
  const r = await runSandboxed(lean, [file], { cwd: projectDir, timeoutMs: opts.timeoutMs ?? 10 * 60_000, signal: opts.signal, writable: leanSandboxWritable(elanHome), env });
  const out = `${r.stdout}\n${r.stderr}`;
  const leanVersion = ver.stdout.trim();
  const ml = mathlib ? { mathlib: { tag: mathlib.tag, rev: mathlib.rev } } : {};
  if (r.timedOut || r.code !== 0 || /(^|\n)[^\n]*error:/.test(out)) return done({ stage: 'compile', statementLocked: true, compileOutput: out.slice(-20_000), leanVersion, isolation: r.isolation });
  if (/declaration uses 'sorry'/.test(out)) return done({ stage: 'compile', statementLocked: true, compileOutput: out.slice(-20_000), leanVersion, isolation: r.isolation, guardIssues: [{ rule: 'sorry', detail: 'Lean reported sorry' }] });
  const axioms = parseAxioms(out);
  if (axioms === null) return done({ stage: 'axioms', statementLocked: true, compileOutput: `could not read #print axioms output\n${out.slice(-5000)}`, leanVersion, isolation: r.isolation });
  const untrusted = axioms.filter((a) => !opts.trustedAxioms.includes(a));
  if (untrusted.length) return done({ stage: 'axioms', statementLocked: true, compileOutput: out.slice(-20_000), axioms, untrustedAxioms: untrusted, leanVersion, isolation: r.isolation });
  return done({ ok: true, stage: 'passed', statementLocked: true, compileOutput: out.slice(-20_000), axioms, leanVersion, isolation: r.isolation, verifiedAt: new Date().toISOString(), ...ml });
}

export function readLeanFile(p: string): string { return readFileSync(p, 'utf8'); }
