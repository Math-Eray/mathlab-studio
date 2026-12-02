/**
 * Read-only views of benchmark results for the UI (Phase 6): runs are found under ~/.mathlab/eval and addressed by
 * their run id only — the client never passes a file path.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { mathlabHome } from '../util/system.ts';
import { comparePaired, pairedMarkdown, type RunResult } from '../../eval/lib.ts';
import type { TrustResult } from '../../eval/trust.ts';

export interface RunSummary { id: string; kind: 'eval' | 'trust'; createdAt: string; config: string; suite: string; mock: boolean; heldOut: boolean; searchPolicy: string | null; totals?: RunResult['totals']; metrics?: RunResult['metrics']; trust?: Pick<TrustResult, 'falseAcceptance' | 'falseRejection' | 'undecided' | 'leanAvailable'> }

function scan(root = join(mathlabHome(), 'eval'), depth = 0, out = new Map<string, string>()): Map<string, string> {
  if (!existsSync(root) || depth > 3) return out;
  for (const e of readdirSync(root)) {
    const p = join(root, e);
    let st; try { st = statSync(p); } catch { continue; }
    if (!st.isDirectory()) continue;
    if (existsSync(join(p, 'results.json'))) out.set(e, join(p, 'results.json')); else scan(p, depth + 1, out);
  }
  return out;
}
function read(path: string): RunResult | TrustResult | null { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; } }

export function listRuns(): RunSummary[] {
  const out: RunSummary[] = [];
  for (const [id, path] of scan()) {
    const r = read(path); if (!r) continue;
    if (r.format === 'mathlab-trust-results/v1') out.push({ id, kind: 'trust', createdAt: r.createdAt, config: 'T', suite: 'trust', mock: false, heldOut: false, searchPolicy: null, trust: { falseAcceptance: r.falseAcceptance, falseRejection: r.falseRejection, undecided: r.undecided, leanAvailable: r.leanAvailable } });
    else if (r.format === 'mathlab-eval-results/v1') out.push({ id, kind: 'eval', createdAt: r.createdAt, config: r.config, suite: r.suite, mock: r.mock, heldOut: !!r.heldOut, searchPolicy: r.options?.searchPolicy ?? null, totals: r.totals, metrics: r.metrics });
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
export function getRun(id: string): RunResult | TrustResult | null { const p = scan().get(id); return p ? read(p) : null; }
export function pairedRuns(a: string, b: string): { markdown: string; comparison: ReturnType<typeof comparePaired> } | null {
  const ra = getRun(a), rb = getRun(b);
  if (!ra || !rb || ra.format !== 'mathlab-eval-results/v1' || rb.format !== 'mathlab-eval-results/v1') return null;
  return { markdown: pairedMarkdown(ra, rb), comparison: comparePaired(ra, rb) };
}
