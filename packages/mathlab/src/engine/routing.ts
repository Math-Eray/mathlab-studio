/**
 * Model routing (Directive §6, §24 C "Evidence-Calibrated Model Routing") — MathLab 2.0 Phase 3b.
 *
 * Routing chooses WHICH of the user's configured slots for a role does a task, before the call. It is not a fallback:
 * a usage limit, sign-in or policy error on the chosen slot still blocks the research (AGENTS.md invariant), and a slot
 * whose billing the research's run mode forbids is never a candidate (no switch from subscription to paid API).
 *
 * Outcomes come from verification, never from a model's own confidence: a candidate/lemma accepted or rejected by the
 * referee, a Lean result, a schema-invalid answer. They are kept per (slot, provider, model, task, domain).
 *
 * Policies
 *  - static:      roster order (v1 behaviour, the baseline)
 *  - rule-based:  user rules "domain → preferred slots", then roster order
 *  - calibrated:  highest posterior mean success Beta(1+s, 1+f) for (task, domain), falling back to (task) when the
 *                 domain has fewer than `minSamples` outcomes; ties keep roster order
 *  - thompson:    contextual Thompson sampling on the same posteriors (exploration), seeded for reproducibility
 * Every decision is returned with the statistics it used, for the event log.
 */
import type { MemoryStore } from '../memory/db.ts';
import type { AgentSlot } from '../types.ts';
import { newId, nowIso, sha256 } from '../util/core.ts';

export const ROUTING_POLICIES = ['static', 'rule-based', 'calibrated', 'thompson'] as const;
export type RoutingPolicy = (typeof ROUTING_POLICIES)[number];
export type RoutingTask = 'PARALLEL_PROVING' | 'PROOF_REPAIR' | 'LEMMA_PROVING' | 'FORMAL_VERIFICATION';
export type ModelOutcome = 'verified' | 'rejected' | 'invalid';

export interface SlotStats { slot: string; provider: string; s: number; f: number; n: number; mean: number; scope: 'domain' | 'task' | 'prior'; sample?: number }
export interface RoutingDecision { policy: RoutingPolicy; task: RoutingTask; domain: string; chosen: string; candidates: SlotStats[]; excluded: Array<{ slot: string; reason: string }> }

export class ModelOutcomes {
  constructor(private readonly store: MemoryStore) {
    store.db.exec(`CREATE TABLE IF NOT EXISTS model_outcomes (
      id TEXT PRIMARY KEY, research_id TEXT NOT NULL, slot TEXT NOT NULL, provider TEXT NOT NULL, model TEXT, task TEXT NOT NULL,
      domain TEXT NOT NULL, outcome TEXT NOT NULL, evidence_ref TEXT, created_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS model_outcomes_ctx ON model_outcomes(task, domain, provider);`);
  }
  record(o: { researchId: string; slot: string; provider: string; model?: string | null; task: RoutingTask; domain: string; outcome: ModelOutcome; evidenceRef?: string }): void {
    this.store.insert('model_outcomes', { id: newId('mo'), research_id: o.researchId, slot: o.slot, provider: o.provider, model: o.model ?? null, task: o.task, domain: o.domain, outcome: o.outcome, evidence_ref: o.evidenceRef ?? null, created_at: nowIso() });
  }
  /** Counts keyed by provider+model (the slot name is a user label; the identity of a model is provider + model id). */
  counts(task: RoutingTask, domain: string | null, provider: string, model: string | null): { s: number; f: number } {
    const r = this.store.get<{ s: number | null; f: number | null }>(`SELECT SUM(outcome = 'verified') AS s, SUM(outcome <> 'verified') AS f FROM model_outcomes WHERE task = ? AND provider = ? AND COALESCE(model, '') = ?${domain === null ? '' : ' AND domain = ?'}`, ...[task, provider, model ?? '', ...(domain === null ? [] : [domain])]);
    return { s: r?.s ?? 0, f: r?.f ?? 0 };
  }
}

/** Deterministic PRNG (mulberry32) so a Thompson decision can be replayed from its seed. */
function rng(seed: string): () => number {
  let a = parseInt(sha256(seed).slice(0, 8), 16) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** Beta(a, b) sample via two Gamma draws (Marsaglia–Tsang; a, b ≥ 1 here). */
function betaSample(a: number, b: number, u: () => number): number {
  const gamma = (k: number): number => {
    const d = k - 1 / 3; const c = 1 / Math.sqrt(9 * d);
    for (;;) {
      let x: number, v: number;
      do { const u1 = u() || 1e-12, u2 = u(); x = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2); v = 1 + c * x; } while (v <= 0);
      v = v * v * v; const uu = u();
      if (uu < 1 - 0.0331 * x ** 4 || Math.log(uu) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
    }
  };
  const x = gamma(a), y = gamma(b); return x / (x + y);
}

export function route(o: {
  outcomes: ModelOutcomes; policy: RoutingPolicy; task: RoutingTask; domain: string; slots: AgentSlot[]; runMode: 'subscription' | 'hybrid' | 'api';
  rules?: Record<string, string[]>; exclude?: string[]; seed?: string; minSamples?: number;
}): RoutingDecision | null {
  const excluded: RoutingDecision['excluded'] = [];
  const allowed = o.slots.filter((s) => {
    if (o.exclude?.includes(s.slot)) { excluded.push({ slot: s.slot, reason: 'excluded by caller' }); return false; }
    if (o.runMode === 'subscription' && s.billing === 'api') { excluded.push({ slot: s.slot, reason: 'paid API not allowed in Subscription Mode' }); return false; }
    if (o.runMode === 'hybrid' && s.billing === 'api') { excluded.push({ slot: s.slot, reason: 'routing never moves work onto a paid API slot' }); return false; }
    return true;
  });
  if (!allowed.length) return null;
  const min = o.minSamples ?? 3;
  const stats: SlotStats[] = allowed.map((s) => {
    const d = o.outcomes.counts(o.task, o.domain, s.provider, s.model ?? null);
    const scoped = d.s + d.f >= min ? { ...d, scope: 'domain' as const } : (() => { const t = o.outcomes.counts(o.task, null, s.provider, s.model ?? null); return t.s + t.f > 0 ? { ...t, scope: 'task' as const } : { s: 0, f: 0, scope: 'prior' as const }; })();
    return { slot: s.slot, provider: s.provider, s: scoped.s, f: scoped.f, n: scoped.s + scoped.f, mean: (1 + scoped.s) / (2 + scoped.s + scoped.f), scope: scoped.scope };
  });
  let chosen: SlotStats;
  switch (o.policy) {
    case 'static': chosen = stats[0]!; break;
    case 'rule-based': { const pref = o.rules?.[o.domain] ?? []; chosen = pref.map((p) => stats.find((x) => x.slot === p)).find((x): x is SlotStats => !!x) ?? stats[0]!; break; }
    case 'calibrated': chosen = stats.reduce((b, x) => (x.mean > b.mean + 1e-12 ? x : b)); break;
    case 'thompson': {
      const u = rng(o.seed ?? `${o.task}|${o.domain}`);
      for (const x of stats) x.sample = Math.round(betaSample(1 + x.s, 1 + x.f, u) * 1e6) / 1e6;
      chosen = stats.reduce((b, x) => (x.sample! > b.sample! ? x : b)); break;
    }
  }
  return { policy: o.policy, task: o.task, domain: o.domain, chosen: chosen.slot, candidates: stats, excluded };
}
