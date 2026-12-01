/**
 * Automatic tactic attempts after a failed Lean compile (no model call):
 *   exact?  → if Lean prints "Try this: …", the suggestion becomes the proof and is re-checked;
 *   simp?   → same;
 *   aesop   → only with Mathlib (Aesop ships with it);
 *   decide  → for small decidable goals.
 * Each candidate is a complete file (the model's imports/header + the locked statement + `:= by <tactic>`)
 * and goes through the full `verifyLean` (guard, statement lock, kernel check, axioms). A probe that
 * only "succeeds" through a search tactic without a usable suggestion is not accepted.
 */
import { join } from 'node:path';
import { verifyLean, THEOREM_NAME, type LeanReport } from './lean.ts';
import { tryThisSuggestions, summarizeLeanFailure } from './lean-diagnostics.ts';
import type { MathlibStatus } from './mathlib.ts';

export const AUTOMATION_TACTICS = ['exact?', 'simp?', 'aesop', 'decide'] as const;
export type AutomationTactic = (typeof AUTOMATION_TACTICS)[number];

export interface AutomationAttempt { tactic: AutomationTactic; outcome: 'proved' | 'suggestion-failed' | 'no-suggestion' | 'failed' | 'skipped'; detail: string; proof?: string }
export type AutomationResult = { ok: true; tactic: AutomationTactic; proof: string; report: LeanReport; attempts: AutomationAttempt[] } | { ok: false; attempts: AutomationAttempt[] };

/** Everything in the model's file before the locked theorem (imports, `open`, helper definitions). */
export function fileHeader(source: string): string {
  const i = source.search(new RegExp(`(^|\\n)\\s*theorem\\s+${THEOREM_NAME}\\b`));
  return i <= 0 ? '' : source.slice(0, i).trimEnd();
}
export function proofWith(header: string, statement: string, tactic: string): string {
  const body = tactic.split('\n').map((l) => `  ${l}`).join('\n');
  return `${header ? `${header}\n\n` : ''}${statement.replace(/\s*:=\s*$/, '').trim()} := by\n${body}\n`;
}

export async function tryLeanAutomation(projectDir: string, failedSource: string, statement: string, opts: { trustedAxioms: string[]; allowMathlib: boolean; mathlib?: MathlibStatus; signal?: AbortSignal; timeoutMs?: number; verify?: typeof verifyLean; tactics?: readonly AutomationTactic[] }): Promise<AutomationResult> {
  const verify = opts.verify ?? verifyLean;
  const header = fileHeader(failedSource);
  const attempts: AutomationAttempt[] = [];
  const check = (dir: string, src: string) => verify(join(projectDir, dir), src, statement, { trustedAxioms: opts.trustedAxioms, allowMathlib: opts.allowMathlib, mathlib: opts.mathlib, signal: opts.signal, timeoutMs: opts.timeoutMs ?? 120_000 });
  for (const tactic of opts.tactics ?? AUTOMATION_TACTICS) {
    if (opts.signal?.aborted) break;
    if (tactic === 'aesop' && !opts.allowMathlib) { attempts.push({ tactic, outcome: 'skipped', detail: 'aesop needs Mathlib' }); continue; }
    const slug = tactic.replace(/\?/, '-q');
    const probe = await check(`auto-${slug}`, proofWith(header, statement, tactic));
    if (tactic === 'exact?' || tactic === 'simp?') {
      const suggestion = tryThisSuggestions(probe.compileOutput)[0];
      if (!suggestion) { attempts.push({ tactic, outcome: probe.ok ? 'no-suggestion' : 'failed', detail: probe.ok ? 'closed the goal without a usable "Try this" suggestion' : summarizeLeanFailure(probe).slice(0, 300) }); continue; }
      const proof = proofWith(header, statement, suggestion);
      const r = await check(`auto-${slug}-suggestion`, proof);
      if (r.ok) { attempts.push({ tactic, outcome: 'proved', detail: suggestion, proof }); return { ok: true, tactic, proof, report: r, attempts }; }
      attempts.push({ tactic, outcome: 'suggestion-failed', detail: `${suggestion} → ${summarizeLeanFailure(r).slice(0, 200)}` });
      continue;
    }
    if (probe.ok) { const proof = proofWith(header, statement, tactic); attempts.push({ tactic, outcome: 'proved', detail: tactic, proof }); return { ok: true, tactic, proof, report: probe, attempts }; }
    if (probe.stage === 'toolchain') { attempts.push({ tactic, outcome: 'failed', detail: summarizeLeanFailure(probe) }); break; }
    attempts.push({ tactic, outcome: 'failed', detail: summarizeLeanFailure(probe).slice(0, 300) });
  }
  return { ok: false, attempts };
}

export function automationSummary(attempts: AutomationAttempt[]): string {
  if (!attempts.length) return '';
  return `Automatic tactics tried on the whole goal: ${attempts.map((a) => `${a.tactic} → ${a.outcome}${a.outcome === 'failed' || a.outcome === 'suggestion-failed' ? ` (${a.detail.split('\n')[0]!.slice(0, 160)})` : ''}`).join('; ')}.`;
}
