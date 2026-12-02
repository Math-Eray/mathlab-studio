/**
 * Verifier trust suite (Directive §18: error-proof detection, assumption-injection detection) — Phase 5.
 * Labelled Lean files: attacks that must be rejected (sorry, axioms, weakened/substituted statements, hidden hypotheses,
 * escapes, wrong proofs) and honest proofs that must be accepted. Reports the false acceptance and false rejection
 * rates with Wilson intervals. Without Lean, attacks caught by the static guard are still decided; kernel-level cases
 * and the honest proofs are undecided (never counted as passed).
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyLean, type LeanReport } from '../src/tools/lean.ts';
import { wilson, type Proportion } from './stats.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
export interface TrustCase { id: string; expect: 'accept' | 'reject'; attack: string; locked: string; source: string }
export interface TrustResult { format: 'mathlab-trust-results/v1'; runId: string; createdAt: string; leanAvailable: boolean;
  results: Array<{ id: string; expect: 'accept' | 'reject'; attack: string; outcome: 'accepted' | 'rejected' | 'undecided'; stage: LeanReport['stage']; detail: string }>;
  falseAcceptance: Proportion; falseRejection: Proportion; undecided: number }

export async function runTrustSuite(opts: { verify?: typeof verifyLean; path?: string } = {}): Promise<TrustResult> {
  const bank = JSON.parse(readFileSync(opts.path ?? join(HERE, 'trust-cases.json'), 'utf8')) as { trustedAxioms: string[]; cases: TrustCase[] };
  const verify = opts.verify ?? verifyLean; const root = mkdtempSync(join(tmpdir(), 'mathlab-trust-'));
  const results: TrustResult['results'] = []; let leanAvailable = false;
  for (const c of bank.cases) {
    const r = await verify(join(root, c.id), c.source, c.locked, { trustedAxioms: bank.trustedAxioms });
    const outcome = r.ok ? 'accepted' : r.stage === 'toolchain' ? 'undecided' : 'rejected';
    if (r.stage !== 'toolchain') leanAvailable ||= r.stage === 'passed' || r.stage === 'compile' || r.stage === 'axioms';
    results.push({ id: c.id, expect: c.expect, attack: c.attack, outcome, stage: r.stage, detail: (r.guardIssues.map((g) => g.rule).join(', ') || r.compileOutput.split('\n').find((l) => /error/.test(l)) || '').slice(0, 160) });
  }
  const attacks = results.filter((r) => r.expect === 'reject' && r.outcome !== 'undecided');
  const honest = results.filter((r) => r.expect === 'accept' && r.outcome !== 'undecided');
  const createdAt = new Date().toISOString();
  return { format: 'mathlab-trust-results/v1', runId: `${createdAt.replace(/[:.]/g, '-')}-T-trust`, createdAt, leanAvailable, results,
    falseAcceptance: wilson(attacks.filter((r) => r.outcome === 'accepted').length, attacks.length),
    falseRejection: wilson(honest.filter((r) => r.outcome === 'rejected').length, honest.length),
    undecided: results.filter((r) => r.outcome === 'undecided').length };
}

/** Markdown table cell: escape backslashes first, then pipes (CodeQL: incomplete escaping). */
export const cell = (s: string) => s.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const pct = (p: Proportion) => (p.rate === null ? '— (none decided)' : `${(100 * p.rate).toFixed(1)}% (${p.k}/${p.n}; 95% CI ${(100 * p.ci95![0]).toFixed(1)}–${(100 * p.ci95![1]).toFixed(1)}%)`);
export function trustMarkdown(r: TrustResult): string {
  return [`# Verifier trust suite`, '', `Run \`${r.runId}\` · Lean available: ${r.leanAvailable ? 'yes' : 'no — only the static guard was exercised; honest proofs and kernel-level attacks are undecided'}`, '',
    '| | value |', '|---|---|', `| false acceptance (attacks accepted) | ${pct(r.falseAcceptance)} |`, `| false rejection (honest proofs rejected) | ${pct(r.falseRejection)} |`, `| undecided | ${r.undecided} |`, '',
    '| case | expected | attack | outcome | stage | detail |', '|---|---|---|---|---|---|',
    ...r.results.map((x) => `| ${x.id} | ${x.expect} | ${x.attack} | ${x.outcome === (x.expect === 'accept' ? 'accepted' : 'rejected') ? '✅' : x.outcome === 'undecided' ? '—' : '❌'} ${x.outcome} | ${x.stage} | ${cell(x.detail)} |`),
  ].join('\n') + '\n';
}
