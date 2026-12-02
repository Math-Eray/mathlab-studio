/** Phase 2a — semantics of the Mathematical Research Hypergraph (ARCHITECTURE_V2 §4). */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { MemoryStore } from '../src/memory/db.ts';
import { ResearchHypergraph, HypergraphError, EVIDENCE_LEVELS, rank } from '../src/memory/hypergraph.ts';
import { tempHome } from './testkit.ts';

const fresh = (rid = 'res_a') => { const store = new MemoryStore(join(tempHome(), 'hg.db')); return { store, g: new ResearchHypergraph(store, rid) }; };
const S = (g: ResearchHypergraph, statement: string, kind: 'Theorem' | 'Lemma' | 'Assumption' = 'Lemma', extra: Partial<Parameters<ResearchHypergraph['addNode']>[0]> = {}) => g.addNode({ kind, label: statement.slice(0, 20), statement, ...extra }).id;

describe('AND/OR establishment', () => {
  it('AND: the target is established only when every premise and the step are established', () => {
    const { g } = fresh();
    const T = S(g, 'T', 'Theorem'), A = S(g, 'A'), B = S(g, 'B');
    const r = g.addRoute({ target: T, premises: [A, B], label: 'A ∧ B ⇒ T', step: { level: 'REVIEWED' } });
    g.setDirectEvidence(A, 'FORMAL');
    expect(g.isEstablished(T)).toBe(false);
    g.setDirectEvidence(B, 'REVIEWED');
    expect(g.isEstablished(T)).toBe(true);
    expect(g.node(T)!.level).toBe('REVIEWED'); // min over premises and step
    expect(g.route(r)!.status).toBe('ESTABLISHED');
  });
  it('the inference step needs its own evidence: established premises alone do not establish the target', () => {
    const { g } = fresh();
    const T = S(g, 'T', 'Theorem'), A = S(g, 'A', 'Lemma', { direct: { level: 'FORMAL' } });
    const r = g.addRoute({ target: T, premises: [A], label: 'model says A ⇒ T', step: { level: 'MODEL_CLAIM' } });
    expect(g.isEstablished(T)).toBe(false);
    expect(g.node(T)!.level).toBe('MODEL_CLAIM');
    g.setStepEvidence(r, 'FORMAL');
    expect(g.node(T)!.level).toBe('FORMAL');
  });
  it('OR: any one route suffices; the strongest route sets the level', () => {
    const { g } = fresh();
    const T = S(g, 'T', 'Theorem'), A = S(g, 'A'), B = S(g, 'B');
    g.addRoute({ target: T, premises: [A], label: 'via A', step: { level: 'FORMAL' } });
    g.addRoute({ target: T, premises: [B], label: 'via B', step: { level: 'REVIEWED' } });
    g.setDirectEvidence(B, 'REVIEWED');
    expect(g.node(T)!.level).toBe('REVIEWED');
    g.setDirectEvidence(A, 'FORMAL');
    expect(g.node(T)!.level).toBe('FORMAL');
  });
  it('establishment propagates through several levels incrementally', () => {
    const { g } = fresh();
    const T = S(g, 'T', 'Theorem'), L1 = S(g, 'L1'), L2 = S(g, 'L2');
    g.addRoute({ target: T, premises: [L1], label: 'T⇐L1', step: { level: 'REVIEWED' } });
    g.addRoute({ target: L1, premises: [L2], label: 'L1⇐L2', step: { level: 'REVIEWED' } });
    const changed = g.setDirectEvidence(L2, 'COMPUTATIONAL');
    expect(new Set(changed)).toEqual(new Set([L2, L1, T]));
    expect(g.isEstablished(T)).toBe(true);
  });
});

describe('failure is local', () => {
  it('a failed route never refutes the target; another route can still establish it', () => {
    const { g } = fresh();
    const T = S(g, 'T', 'Theorem'), A = S(g, 'A'), B = S(g, 'B');
    const r1 = g.addRoute({ target: T, premises: [A], label: 'route 1', step: { level: 'REVIEWED' } });
    const r2 = g.addRoute({ target: T, premises: [B], label: 'route 2', step: { level: 'REVIEWED' } });
    const { failedAttempt } = g.failRoute(r1, 'gap in step 3');
    expect(g.node(T)!.status).toBe('OPEN');
    expect(g.node(failedAttempt)!.kind).toBe('FailedAttempt');
    expect(g.edges().some((e) => e.src === failedAttempt && e.dst === T && e.type === 'attempted')).toBe(true);
    g.setDirectEvidence(A, 'FORMAL'); // a failed route stays failed even if its premise becomes true
    expect(g.isEstablished(T)).toBe(false);
    g.setDirectEvidence(B, 'REVIEWED');
    expect(g.isEstablished(T)).toBe(true);
    expect(g.route(r2)!.status).toBe('ESTABLISHED');
  });
  it('failing every route leaves the target OPEN, not refuted', () => {
    const { g } = fresh();
    const T = S(g, 'T', 'Theorem');
    for (const p of ['A', 'B', 'C']) g.failRoute(g.addRoute({ target: T, premises: [S(g, p)], label: p }), 'failed');
    expect(g.node(T)!.status).toBe('OPEN');
  });
  it('refutation needs confirmed evidence; a refuted premise fails the routes using it but not their targets', () => {
    const { g } = fresh();
    const T = S(g, 'T', 'Theorem'), A = S(g, 'A');
    const r = g.addRoute({ target: T, premises: [A], label: 'via A', step: { level: 'REVIEWED' } });
    expect(() => g.refute(A, { statement: 'n = 7', level: 'MODEL_CLAIM' })).toThrow(HypergraphError);
    g.refute(A, { statement: 'n = 7', level: 'COMPUTATIONAL', ref: 'sympy:abc' });
    expect(g.node(A)!.status).toBe('REFUTED');
    expect(g.route(r)!.status).toBe('FAILED');
    expect(g.node(T)!.status).toBe('OPEN');
    expect(() => g.refute(S(g, 'n ≥ 1', 'Assumption'), { statement: 'x', level: 'FORMAL' })).toThrow(/stipulated/);
  });
});

describe('versions and invalidation', () => {
  it('revising a premise supersedes it and drops what depended on it to NEEDS_REVERIFICATION', () => {
    const { g } = fresh();
    const T = S(g, 'T', 'Theorem'), L = S(g, 'L', 'Lemma', { direct: { level: 'REVIEWED' } });
    const r = g.addRoute({ target: T, premises: [L], label: 'T⇐L', step: { level: 'REVIEWED' } });
    expect(g.isEstablished(T)).toBe(true);
    const { id: L2, changed } = g.revise(L, 'L (corrected: needs n ≥ 2)', { reason: 'review issue' });
    expect(changed).toContain(T);
    expect(g.node(L)!.status).toBe('SUPERSEDED');
    expect(g.node(L2)!.version).toBe(2);
    expect(g.node(L2)!.lineage).toBe(L);
    expect(g.route(r)!.status).toBe('STALE');
    expect(g.node(T)!.status).toBe('NEEDS_REVERIFICATION');
    expect(() => g.setDirectEvidence(L, 'FORMAL')).toThrow(/superseded/);
    // re-establish through a new route on the new version
    g.setDirectEvidence(L2, 'REVIEWED');
    g.addRoute({ target: T, premises: [L2], label: 'T⇐L v2', step: { level: 'REVIEWED' } });
    expect(g.node(T)!.status).toBe('ESTABLISHED');
  });
});

describe('structure', () => {
  it('rejects circular routes, including indirect ones', () => {
    const { g } = fresh();
    const A = S(g, 'A'), B = S(g, 'B'), C = S(g, 'C');
    expect(() => g.addRoute({ target: A, premises: [A], label: 'self' })).toThrow(/circular/);
    g.addRoute({ target: A, premises: [B], label: 'A⇐B' });
    g.addRoute({ target: B, premises: [C], label: 'B⇐C' });
    expect(() => g.addRoute({ target: C, premises: [A], label: 'C⇐A' })).toThrow(/cycle/);
    expect(g.findCycle()).toBeNull();
  });
  it('shared sub-goals are one node: same statement and signature are de-duplicated (whitespace-insensitive, case-sensitive)', () => {
    const { g } = fresh();
    const sig = { assumptions: ['n ≥ 1'] };
    const a = g.addNode({ kind: 'Lemma', label: 'x', statement: 'S(n+1) = S(n) + 2n + 1', signature: sig });
    const b = g.addNode({ kind: 'Lemma', label: 'y', statement: 'S(n+1)  =  S(n) + 2n + 1 ', signature: sig });
    const c = g.addNode({ kind: 'Lemma', label: 'z', statement: 'S(N+1) = S(N) + 2N + 1', signature: sig });
    const d = g.addNode({ kind: 'Lemma', label: 'w', statement: 'S(n+1) = S(n) + 2n + 1', signature: { assumptions: ['n ≥ 0'] } });
    expect(b).toEqual({ id: a.id, existed: true });
    expect(c.existed).toBe(false);
    expect(d.existed).toBe(false);
    // used by two routes of two different targets, established once
    const T1 = S(g, 'T1', 'Theorem'), T2 = S(g, 'T2', 'Theorem');
    g.addRoute({ target: T1, premises: [a.id], label: '1', step: { level: 'REVIEWED' } });
    g.addRoute({ target: T2, premises: [a.id], label: '2', step: { level: 'REVIEWED' } });
    expect(new Set(g.setDirectEvidence(a.id, 'FORMAL'))).toEqual(new Set([a.id, T1, T2]));
  });
  it('snapshots are content-addressed', () => {
    const { g } = fresh();
    S(g, 'A');
    const s1 = g.snapshot('one'); const s2 = g.snapshot('two');
    expect(s1.hash).toBe(s2.hash);
    S(g, 'B');
    expect(g.snapshot('three').hash).not.toBe(s1.hash);
    expect(g.snapshots().map((s) => s.label)).toEqual(['one', 'two', 'three']);
  });
});

describe('cross-research reuse', () => {
  it('an established lemma is reusable only under the same definitions and assumptions', () => {
    const { store, g } = fresh('res_a');
    const sig = { definitions: ['S(n) = Σ_{k≤n} (2k−1)'], assumptions: ['n ≥ 1'] };
    const L = g.addNode({ kind: 'Lemma', label: 'step', statement: 'S(n+1) = S(n) + 2n + 1', signature: sig, direct: { level: 'FORMAL', ref: 'lean:abc' } }).id;
    const h = new ResearchHypergraph(store, 'res_b');
    expect(h.findReusable('S(n+1) = S(n) + 2n + 1', sig).map((n) => n.id)).toEqual([L]);
    expect(h.findReusable('S(n+1) = S(n) + 2n + 1', { ...sig, assumptions: ['n ≥ 0'] })).toEqual([]);
    expect(() => h.reuse(L, { signature: { assumptions: ['n ≥ 0'] } })).toThrow(/differ/);
    const mine = h.reuse(L, { signature: sig });
    expect(h.node(mine)!.level).toBe('FORMAL');
    expect(JSON.parse(h.node(mine)!.payload_json).reusedFrom.node).toBe(L);
    const open = g.addNode({ kind: 'Lemma', label: 'open', statement: 'unproved', signature: sig }).id;
    expect(() => h.reuse(open, { signature: sig })).toThrow(/only established/);
  });
});

describe('local repair and rollback', () => {
  it('revising one premise re-verifies only its dependents; unrelated established results are untouched', () => {
    const { g } = fresh();
    const T = S(g, 'T', 'Theorem'), U = S(g, 'U', 'Theorem'), L = S(g, 'L', 'Lemma', { direct: { level: 'REVIEWED' } }), M = S(g, 'M', 'Lemma', { direct: { level: 'REVIEWED' } });
    g.addRoute({ target: T, premises: [L], label: 'T⇐L', step: { level: 'REVIEWED' } });
    g.addRoute({ target: U, premises: [M], label: 'U⇐M', step: { level: 'REVIEWED' } });
    expect(g.dependents(L)).toEqual([T]);
    const before = g.node(U)!;
    const { changed } = g.revise(L, 'L′');
    expect(changed).toEqual([T]);
    expect(g.node(U)).toEqual(before);
  });
  it('rollback restores the exact snapshot (content hash) and can itself be undone', () => {
    const { g } = fresh();
    const T = S(g, 'T', 'Theorem'), A = S(g, 'A');
    const r = g.addRoute({ target: T, premises: [A], label: 'T⇐A', step: { level: 'REVIEWED' } });
    const s1 = g.snapshot('before repair');
    g.failRoute(r, 'bad'); g.revise(A, 'A′');
    const s2 = g.snapshot('after repair');
    expect(s2.hash).not.toBe(s1.hash);
    expect(g.rollback(s1.id).restoredHash).toBe(s1.hash);
    expect(g.route(r)!.status).toBe('OPEN');
    expect(g.node(A)!.status).toBe('OPEN');
    g.setDirectEvidence(A, 'REVIEWED');
    expect(g.isEstablished(T)).toBe(true); // the restored graph is live, not a copy
    expect(g.rollback(s2.id).restoredHash).toBe(s2.hash);
    expect(() => new ResearchHypergraph(fresh('res_other').store, 'res_other').rollback(s1.id)).toThrow(/unknown snapshot/);
  });
});

describe('incremental propagation (Phase 7 performance rewrite)', () => {
  // Differential check: after every random operation, each node's stored level equals a from-scratch evaluation of
  // level = max(direct, max over live routes of min(step, premises)) over the whole graph.
  it('matches a from-scratch fixpoint on random DAGs under random evidence, step, failure and refutation events', () => {
    let seed = 7; const rnd = (k: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed % k; };
    for (let trial = 0; trial < 8; trial++) {
      const { g } = fresh(`res_rand${trial}`);
      const ids: string[] = []; const routes: string[] = [];
      for (let i = 0; i < 30; i++) ids.push(S(g, `s${trial}-${i}`));
      for (let i = 0; i < 45; i++) {
        const t = 1 + rnd(29); const prem = [...new Set(Array.from({ length: 1 + rnd(3) }, () => t + 1 + rnd(30 - t - 1 || 1)).filter((p) => p < 30))];
        if (prem.length) routes.push(g.addRoute({ target: ids[t]!, premises: prem.map((p) => ids[p]!), label: `r${i}`, step: { level: EVIDENCE_LEVELS[rnd(7)]! } }));
      }
      const scratch = () => {
        const memo = new Map<string, number>();
        const lv = (id: string): number => {
          if (memo.has(id)) return memo.get(id)!;
          const n = g.node(id)!; if (n.status === 'REFUTED' || n.status === 'SUPERSEDED') { memo.set(id, 0); return 0; }
          let best = rank(n.direct_level);
          for (const r of g.routes(id)) if (r.status !== 'FAILED' && r.status !== 'STALE') best = Math.max(best, Math.min(rank(r.step_level), ...r.premises.map(lv)));
          memo.set(id, best); return best;
        };
        return ids.map((id) => { const n = g.node(id)!; return n.status === 'REFUTED' || n.status === 'SUPERSEDED' ? -1 : lv(id); });
      };
      const stored = () => ids.map((id) => { const n = g.node(id)!; return n.status === 'REFUTED' || n.status === 'SUPERSEDED' ? -1 : rank(n.level); });
      for (let step = 0; step < 40; step++) {
        const op = rnd(10); const id = ids[rnd(30)]!;
        const live = g.node(id)!.status !== 'REFUTED';
        if (op < 6 && live) g.setDirectEvidence(id, EVIDENCE_LEVELS[rnd(7)]!);
        else if (op < 8) { const r = g.route(routes[rnd(routes.length)]!)!; if (r.status !== 'FAILED' && r.status !== 'STALE') g.setStepEvidence(r.id, EVIDENCE_LEVELS[rnd(7)]!); }
        else if (op < 9) { const r = g.route(routes[rnd(routes.length)]!)!; if (r.status !== 'FAILED' && r.status !== 'STALE') g.failRoute(r.id, 'random failure'); }
        else if (live) g.refute(id, { statement: `cx ${trial}-${step}`, level: 'COMPUTATIONAL' });
        expect(stored()).toEqual(scratch());
      }
    }
  });
  it('adding a premise route to a long chain does not walk the whole chain (scales linearly)', () => {
    const { g } = fresh();
    const ids = [S(g, 'root', 'Theorem')]; const t0 = Date.now();
    for (let i = 1; i <= 400; i++) { ids.push(S(g, `c${i}`)); g.addRoute({ target: ids[i - 1]!, premises: [ids[i]!], label: `${i}`, step: { level: 'FORMAL' } }); }
    g.setDirectEvidence(ids[400]!, 'FORMAL');
    expect(g.isEstablished(ids[0]!)).toBe(true);
    expect(Date.now() - t0).toBeLessThan(20_000); // quadratic before the Phase 7 rewrite (13 s for 500 nodes in scripts/perf.ts)
  });
});
