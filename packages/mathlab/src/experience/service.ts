/**
 * Glue between the engine and the experience library:
 *  - distillation is batched: research events schedule one deterministic distill + Markdown refresh per research;
 *  - retrieval for model context is bounded (token budget, entry cap), carries sources, labels TRUSTED vs LEAD and
 *    is passed as untrusted research data, never as instructions. Entries from the current research are excluded
 *    (the hypergraph already provides them). No personal memory or ctxport data is involved.
 */
import type { EventEmitter } from 'node:events';
import type { MemoryStore } from '../memory/db.ts';
import { ExperienceLibrary, TRUSTED, detectDomain } from './library.ts';
import { distillResearch, type DistillReport } from './distill.ts';
import { writeMemoryMarkdown } from './markdown.ts';
import { estimateTokens, sha256 } from '../util/core.ts';
import { canonicalStatement } from '../memory/hypergraph.ts';

export const EXPERIENCE_TOKEN_CAP = 1500;
export const EXPERIENCE_ENTRY_CAP = 6;
const TRIGGERS = new Set(['state.transition', 'lean.result', 'review.saved', 'final.decision', 'run.stopped', 'selection.picked']);

export function experienceContextItems(lib: ExperienceLibrary, q: { researchId: string; statement: string; domains?: string[]; tags?: string[]; budgetTokens?: number; purpose?: string; profile?: 'default' | 'clean-eval' }): Array<{ text: string; source: string; id: string }> {
  const budget = Math.min(q.budgetTokens ?? EXPERIENCE_TOKEN_CAP, EXPERIENCE_TOKEN_CAP);
  const domain = detectDomain(`${(q.domains ?? []).join(' ')} ${q.statement}`);
  const hits = lib.retrieve({ text: q.statement, domain, tags: [...(q.tags ?? []), ...(q.domains ?? []).map((d) => d.toLowerCase())], canonHashes: [sha256(canonicalStatement(q.statement))], limit: 20, profile: q.profile })
    .filter((e) => e.sourceResearch !== q.researchId);
  const out: Array<{ text: string; source: string; id: string }> = []; let used = 0;
  for (const e of hits) {
    if (out.length >= EXPERIENCE_ENTRY_CAP) break;
    const tag = TRUSTED.has(e.verification) ? `TRUSTED ${e.verification}` : `LEAD ${e.verification}${e.needsReview ? ', needs review' : ''}`;
    const text = [`[${tag}] ${e.id} — ${e.title} (${e.category}, from "${e.sourceTitle ?? e.sourceResearch ?? 'unknown'}")`, `Statement: ${e.statement}`.slice(0, 700), e.conditions ? `Conditions: ${e.conditions}`.slice(0, 300) : '', e.limitations ? `Limitations: ${e.limitations}`.slice(0, 300) : ''].filter(Boolean).join('\n');
    const t = estimateTokens(text) + 12;
    if (used + t > budget) continue;
    used += t; out.push({ text, source: `experience:${e.id}@v${e.version}`, id: e.id });
    lib.recordUse(e.id, q.researchId, q.purpose ?? 'context');
  }
  return out;
}

export class ExperienceService {
  readonly lib: ExperienceLibrary;
  private timers = new Map<string, NodeJS.Timeout>();
  readonly reports: DistillReport[] = [];
  constructor(private readonly store: MemoryStore, private readonly opts: { memoryDir?: string; delayMs?: number; onDistilled?: (r: DistillReport) => void } = {}) { this.lib = new ExperienceLibrary(store); }

  attach(engine: EventEmitter): this {
    engine.on('event', (e: { researchId: string; type: string }) => { if (TRIGGERS.has(e.type)) this.schedule(e.researchId); });
    return this;
  }
  schedule(researchId: string): void {
    clearTimeout(this.timers.get(researchId));
    const t = setTimeout(() => { this.timers.delete(researchId); try { this.distillNow(researchId); } catch { /* never break research on memory upkeep */ } }, this.opts.delayMs ?? 1500);
    t.unref(); this.timers.set(researchId, t);
  }
  distillNow(researchId: string): DistillReport {
    const r = distillResearch(this.store, researchId, this.lib);
    this.reports.push(r); if (this.reports.length > 50) this.reports.shift();
    if (this.opts.memoryDir) writeMemoryMarkdown(this.store, this.opts.memoryDir, this.lib);
    this.opts.onDistilled?.(r);
    return r;
  }
  flush(): void { for (const [id, t] of this.timers) { clearTimeout(t); this.timers.delete(id); this.distillNow(id); } }
}
