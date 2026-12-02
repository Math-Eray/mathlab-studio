/**
 * Strategy memory and strategy choice for lemma-level proof search (Directive §9 "Strategy Memory", §10 Proof/Disproof
 * Engine, §24 B "negative mathematical knowledge") — Phase 3a.
 *
 * Outcomes are recorded per attempt (statement identity, domain, strategy, model slot) from *verification* results —
 * a review verdict or a confirmed computation — never from a model's own confidence.
 * Choice for one statement:
 *  1. strategies that already failed on this statement in this research are excluded (no repeated failure);
 *  2. strategies that failed on the same statement (same canonical text and signature) in another research are only
 *     deprioritised, not excluded (negative knowledge must not prune wrongly: definitions may hide differences);
 *  3. remaining strategies are ranked by the posterior mean of their success rate in the domain, Beta(1+s, 1+f);
 *  4. when the referee's objection suggests the statement may be false, counterexample search goes first.
 */
import type { MemoryStore } from '../memory/db.ts';
import { newId, nowIso } from '../util/core.ts';

export const PROOF_STRATEGIES = ['direct', 'induction', 'strong-induction', 'contradiction', 'contrapositive', 'construction', 'extremal', 'invariant', 'combinatorial', 'algebraic', 'analytic'] as const;
export const COUNTEREXAMPLE_STRATEGY = 'counterexample-search';
export type Strategy = (typeof PROOF_STRATEGIES)[number] | typeof COUNTEREXAMPLE_STRATEGY;
export type StrategyOutcome = 'success' | 'fail' | 'refuted' | 'no-counterexample';

export class StrategyMemory {
  constructor(private readonly store: MemoryStore) {
    store.db.exec(`CREATE TABLE IF NOT EXISTS strategy_outcomes (
      id TEXT PRIMARY KEY, research_id TEXT NOT NULL, node_id TEXT NOT NULL, canon_hash TEXT NOT NULL, signature_hash TEXT NOT NULL,
      domain TEXT NOT NULL, strategy TEXT NOT NULL, slot TEXT, outcome TEXT NOT NULL, evidence_ref TEXT, created_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS strategy_by_statement ON strategy_outcomes(canon_hash, signature_hash);
      CREATE INDEX IF NOT EXISTS strategy_by_domain ON strategy_outcomes(domain, strategy);`);
  }
  record(o: { researchId: string; nodeId: string; canonHash: string; signatureHash: string; domain: string; strategy: string; slot?: string; outcome: StrategyOutcome; evidenceRef?: string }): void {
    this.store.insert('strategy_outcomes', { id: newId('so'), research_id: o.researchId, node_id: o.nodeId, canon_hash: o.canonHash, signature_hash: o.signatureHash, domain: o.domain, strategy: o.strategy, slot: o.slot ?? null, outcome: o.outcome, evidence_ref: o.evidenceRef ?? null, created_at: nowIso() });
  }
  attempts(researchId: string, nodeId: string): Array<{ strategy: string; outcome: StrategyOutcome }> {
    return this.store.all('SELECT strategy, outcome FROM strategy_outcomes WHERE research_id = ? AND node_id = ? ORDER BY created_at, rowid', researchId, nodeId);
  }
  /** Posterior mean success rate of a proof strategy in a domain (counterexample searches are not counted). */
  successRate(domain: string, strategy: string): { mean: number; n: number } {
    const r = this.store.get<{ s: number; f: number }>("SELECT SUM(outcome = 'success') AS s, SUM(outcome = 'fail') AS f FROM strategy_outcomes WHERE domain = ? AND strategy = ?", domain, strategy) ?? { s: 0, f: 0 };
    const s = r.s ?? 0, f = r.f ?? 0;
    return { mean: (1 + s) / (2 + s + f), n: s + f };
  }

  /** Ranked strategies to try next for one statement; empty when every strategy failed here. */
  rank(o: { researchId: string; nodeId: string; canonHash: string; signatureHash: string; domain: string; suspectFalse: boolean }): Array<{ strategy: Strategy; mean: number; n: number; failedElsewhere: number }> {
    const here = new Set(this.attempts(o.researchId, o.nodeId).filter((a) => a.outcome !== 'success').map((a) => a.strategy));
    const elsewhere = new Map<string, number>();
    for (const r of this.store.all<{ strategy: string; n: number }>("SELECT strategy, COUNT(*) AS n FROM strategy_outcomes WHERE canon_hash = ? AND signature_hash = ? AND research_id <> ? AND outcome = 'fail' GROUP BY strategy", o.canonHash, o.signatureHash, o.researchId)) elsewhere.set(r.strategy, r.n);
    const proof = PROOF_STRATEGIES.filter((s) => !here.has(s)).map((s, i) => ({ strategy: s as Strategy, ...this.successRate(o.domain, s), failedElsewhere: elsewhere.get(s) ?? 0, i }))
      .sort((a, b) => (a.failedElsewhere > 0 ? 1 : 0) - (b.failedElsewhere > 0 ? 1 : 0) || b.mean - a.mean || a.i - b.i)
      .map(({ i: _i, ...x }) => x);
    const cx = here.has(COUNTEREXAMPLE_STRATEGY) ? [] : [{ strategy: COUNTEREXAMPLE_STRATEGY as Strategy, mean: 0, n: 0, failedElsewhere: 0 }];
    return o.suspectFalse ? [...cx, ...proof] : proof;
  }
}

/** Referee language that suggests the statement itself may be false (then disproof is tried first). */
export function suspectsFalse(issues: Array<{ category?: string; description: string }>): boolean {
  return issues.some((i) => /counterexample|false|fails for|does not hold|edge-case|boundary/i.test(`${i.category ?? ''} ${i.description}`));
}
