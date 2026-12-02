/**
 * Formal equivalence of two Lean statements (Directive §12 "Formal Equivalence Checking", Phase 4b).
 *
 * Two independently written formalizations `theorem mathlab_main <binders> : <concl>` are turned into closed
 * propositions `∀ <binders>, <concl>`, and Lean is asked to prove `P₁ ↔ P₂` with a short list of standard tactics. The
 * check reuses `verifyLean`, so every guard (no sorry, no axioms beyond the trusted set, no unsafe code, no statement
 * substitution) applies to the equivalence proof too. Success is a kernel-checked equivalence of the two FORMAL
 * statements — it says nothing about whether either matches the natural-language statement.
 */
import { join } from 'node:path';
import { verifyLean, THEOREM_NAME, type LeanReport } from './lean.ts';
import type { MathlibStatus } from './mathlib.ts';

/** `theorem mathlab_main (n : ℕ) (h : 1 ≤ n) : P n` → `∀ (n : ℕ) (h : 1 ≤ n), P n` (null if it cannot be parsed). */
export function theoremToProp(statement: string): string | null {
  const s = statement.replace(/\s*:=[\s\S]*$/, '').replace(/\s+/g, ' ').trim();
  const head = new RegExp(`^theorem\\s+${THEOREM_NAME}\\b`).exec(s);
  if (!head) return null;
  const rest = s.slice(head[0].length).trim();
  // The conclusion starts after the first ':' at bracket depth 0 (binders are all bracketed in a theorem header).
  let depth = 0; let cut = -1;
  for (let i = 0; i < rest.length; i++) {
    const ch = rest[i]!;
    if ('([{⦃'.includes(ch)) depth++;
    else if (')]}⦄'.includes(ch)) depth--;
    else if (ch === ':' && depth === 0 && rest[i + 1] !== '=') { cut = i; break; }
  }
  if (cut < 0) return null;
  const binders = rest.slice(0, cut).trim(); const concl = rest.slice(cut + 1).trim();
  if (!concl) return null;
  return binders ? `∀ ${binders}, ${concl}` : concl;
}

/** Normalised text for a cheap "identical" test (whitespace only; names and order matter). */
export const normalizeStatement = (s: string) => s.replace(/\s*:=[\s\S]*$/, '').replace(/\s+/g, ' ').trim();

export const EQUIVALENCE_TACTICS = [
  'Iff.rfl',
  'by constructor <;> intro h <;> intros <;> simp_all',
  'by constructor <;> intro h <;> intros <;> omega',
  'by simp',
];

export interface EquivalenceResult { status: 'IDENTICAL' | 'PROVED_EQUIVALENT' | 'NOT_PROVED' | 'UNPARSEABLE' | 'NO_LEAN'; tactic?: string; attempts: Array<{ tactic: string; stage: LeanReport['stage']; ok: boolean }>; source?: string }

export async function checkEquivalence(a: string, b: string, opts: { workDir: string; trustedAxioms: string[]; allowMathlib?: boolean; mathlib?: MathlibStatus; signal?: AbortSignal; imports?: string }): Promise<EquivalenceResult> {
  if (normalizeStatement(a) === normalizeStatement(b)) return { status: 'IDENTICAL', attempts: [] };
  const pa = theoremToProp(a), pb = theoremToProp(b);
  if (!pa || !pb) return { status: 'UNPARSEABLE', attempts: [] };
  const locked = `theorem ${THEOREM_NAME} : (${pa}) ↔ (${pb})`;
  const attempts: EquivalenceResult['attempts'] = [];
  for (const [i, tactic] of EQUIVALENCE_TACTICS.entries()) {
    const source = `${opts.imports ? `${opts.imports}\n\n` : ''}${locked} := ${tactic}\n`;
    const rep = await verifyLean(join(opts.workDir, `equiv-${i}`), source, locked, { trustedAxioms: opts.trustedAxioms, allowMathlib: opts.allowMathlib, mathlib: opts.mathlib, signal: opts.signal, timeoutMs: 120_000 });
    attempts.push({ tactic, stage: rep.stage, ok: rep.ok });
    if (rep.stage === 'toolchain') return { status: 'NO_LEAN', attempts };
    if (rep.ok) return { status: 'PROVED_EQUIVALENT', tactic, attempts, source };
  }
  return { status: 'NOT_PROVED', attempts };
}
