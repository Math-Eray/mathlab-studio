/**
 * Mathematical knowledge banks (Directive §9) — MathLab 2.0 Phase 3b. Views over the research hypergraph and the
 * outcome tables, across all studies:
 *  - Theorem bank / Lemma bank: established statements with level, signature and provenance. Two tiers: `verified`
 *    (FORMAL or SOURCE evidence) and `reviewed` (AI review or computation only). AI-reviewed output never enters the
 *    verified tier (Directive §9).
 *  - Strategy memory: outcome counts and posterior mean per (domain, strategy).
 *  - Failure memory: failed attempts, refuted statements with their counterexamples, v1 failure records.
 *  - Frontier: open and to-be-reverified statements with their route counts.
 * Every entry can be viewed, searched, exported and revoked (a revoked statement is never offered for reuse);
 * strategy outcomes and v1 knowledge rows can be deleted. Hypergraph nodes themselves are part of a study's record and
 * are revised or revoked, not deleted.
 */
import type { MemoryStore, Row } from './db.ts';
import { HG_SCHEMA, canonicalStatement, rank, type HgNode } from './hypergraph.ts';
import { Retriever } from './retrieval.ts';
import { nowIso, sha256 } from '../util/core.ts';
import { StrategyMemory } from '../engine/strategies.ts';

export const BANK_KINDS = ['theorem', 'lemma', 'strategy', 'failure', 'frontier'] as const;
export type BankKind = (typeof BANK_KINDS)[number];

export interface StatementEntry { id: string; research_id: string; kind: string; label: string; statement: string; signature_hash: string; level: string; tier: 'verified' | 'reviewed'; evidence: string | null; establishedRoutes: number; revoked: { reason: string; at: string } | null }

const THEOREM_KINDS = ['Theorem', 'Conjecture', 'Corollary', 'MathematicalStatement'];

export class KnowledgeBanks {
  constructor(private readonly store: MemoryStore) { store.db.exec(HG_SCHEMA); new StrategyMemory(store); }

  private revocation(id: string): { reason: string; at: string } | null {
    const r = this.store.get<{ reason: string; revoked_at: string }>('SELECT reason, revoked_at FROM kb_revocations WHERE node_id = ?', id);
    return r ? { reason: r.reason, at: r.revoked_at } : null;
  }
  private statements(kinds: string[]): StatementEntry[] {
    const rows = this.store.all<HgNode>(`SELECT * FROM hg_nodes WHERE status = 'ESTABLISHED' AND kind IN (${kinds.map(() => '?').join(',')}) ORDER BY created_at DESC`, ...kinds);
    return rows.filter((n) => n.level !== 'GIVEN').map((n) => ({
      id: n.id, research_id: n.research_id, kind: n.kind, label: n.label, statement: n.statement, signature_hash: n.signature_hash, level: n.level,
      tier: rank(n.level) >= rank('SOURCE') ? 'verified' as const : 'reviewed' as const, evidence: n.direct_ref,
      establishedRoutes: this.store.get<{ c: number }>("SELECT COUNT(*) AS c FROM hg_routes WHERE target = ? AND status = 'ESTABLISHED'", n.id)!.c,
      revoked: this.revocation(n.id),
    }));
  }
  theorems(): StatementEntry[] { return this.statements(THEOREM_KINDS); }
  lemmas(): StatementEntry[] { return this.statements(['Lemma']); }

  strategies(): Array<{ domain: string; strategy: string; successes: number; failures: number; refuted: number; noCounterexample: number; mean: number }> {
    return this.store.all<{ domain: string; strategy: string; s: number; f: number; r: number; x: number }>("SELECT domain, strategy, SUM(outcome = 'success') AS s, SUM(outcome = 'fail') AS f, SUM(outcome = 'refuted') AS r, SUM(outcome = 'no-counterexample') AS x FROM strategy_outcomes GROUP BY domain, strategy ORDER BY domain, strategy")
      .map((r) => ({ domain: r.domain, strategy: r.strategy, successes: r.s, failures: r.f, refuted: r.r, noCounterexample: r.x, mean: (1 + r.s) / (2 + r.s + r.f) }));
  }
  failures(): Array<{ id: string; research_id: string; kind: string; label: string; detail: string; source: 'hypergraph' | 'v1' }> {
    const hg = this.store.all<HgNode>("SELECT * FROM hg_nodes WHERE kind = 'FailedAttempt' OR status = 'REFUTED' ORDER BY created_at DESC")
      .map((n) => ({ id: n.id, research_id: n.research_id, kind: n.status === 'REFUTED' ? 'refuted' : 'failed-attempt', label: n.label, detail: n.statement, source: 'hypergraph' as const }));
    const v1 = this.store.all<Row>('SELECT * FROM failures ORDER BY created_at DESC').map((f) => ({ id: String(f.id), research_id: String(f.research_id), kind: String(f.kind), label: String(f.description).slice(0, 120), detail: String(f.reason), source: 'v1' as const }));
    return [...hg, ...v1];
  }
  frontier(): Array<{ id: string; research_id: string; kind: string; label: string; statement: string; status: string; openRoutes: number; failedRoutes: number }> {
    return this.store.all<HgNode & { o: number; f: number }>("SELECT n.*, (SELECT COUNT(*) FROM hg_routes r WHERE r.target = n.id AND r.status = 'OPEN') AS o, (SELECT COUNT(*) FROM hg_routes r WHERE r.target = n.id AND r.status = 'FAILED') AS f FROM hg_nodes n WHERE n.status IN ('OPEN','NEEDS_REVERIFICATION') AND n.kind IN ('Conjecture','Lemma','Theorem','OpenQuestion','MathematicalStatement') ORDER BY n.created_at DESC")
      .map((n) => ({ id: n.id, research_id: n.research_id, kind: n.kind, label: n.label, statement: n.statement, status: n.status, openRoutes: n.o, failedRoutes: n.f }));
  }

  list(kind: BankKind): unknown[] {
    switch (kind) { case 'theorem': return this.theorems(); case 'lemma': return this.lemmas(); case 'strategy': return this.strategies(); case 'failure': return this.failures(); case 'frontier': return this.frontier(); }
  }

  /** Hybrid search over theorem + lemma banks: exact canonical match first, then lexical similarity; optional signature filter. */
  search(query: string, opts: { signatureHash?: string; includeRevoked?: boolean; limit?: number } = {}): Array<StatementEntry & { score: number; exact: boolean }> {
    const canon = sha256(canonicalStatement(query));
    const exact = new Set(this.store.all<{ id: string }>('SELECT id FROM hg_nodes WHERE canon_hash = ?', canon).map((x) => x.id));
    return [...this.theorems(), ...this.lemmas()]
      .filter((e) => (opts.includeRevoked || !e.revoked) && (!opts.signatureHash || e.signature_hash === opts.signatureHash))
      .map((e) => ({ ...e, exact: exact.has(e.id), score: exact.has(e.id) ? 1 : Retriever.similarity(query, e.statement) }))
      .filter((e) => e.exact || e.score > 0.15)
      .sort((a, b) => Number(b.exact) - Number(a.exact) || b.score - a.score || rank(b.level) - rank(a.level))
      .slice(0, opts.limit ?? 20);
  }

  revoke(nodeId: string, reason: string): void {
    if (!this.store.get('SELECT 1 FROM hg_nodes WHERE id = ?', nodeId)) throw new Error(`unknown statement ${nodeId}`);
    if (!reason.trim()) throw new Error('a revocation needs a reason');
    this.store.run('INSERT INTO kb_revocations (node_id, reason, revoked_at) VALUES (?,?,?) ON CONFLICT(node_id) DO UPDATE SET reason = excluded.reason, revoked_at = excluded.revoked_at', nodeId, reason, nowIso());
  }
  unrevoke(nodeId: string): void { this.store.run('DELETE FROM kb_revocations WHERE node_id = ?', nodeId); }
  deleteStrategyOutcome(id: string): boolean { const had = !!this.store.get('SELECT 1 FROM strategy_outcomes WHERE id = ?', id); this.store.run('DELETE FROM strategy_outcomes WHERE id = ?', id); return had; }
  deleteKnowledge(id: string): boolean { const had = !!this.store.get('SELECT 1 FROM knowledge WHERE id = ?', id); this.store.run('DELETE FROM knowledge WHERE id = ?', id); return had; }

  export(): { exportedAt: string; theorems: StatementEntry[]; lemmas: StatementEntry[]; strategies: unknown[]; failures: unknown[]; frontier: unknown[] } {
    return { exportedAt: nowIso(), theorems: this.theorems(), lemmas: this.lemmas(), strategies: this.strategies(), failures: this.failures(), frontier: this.frontier() };
  }
}
