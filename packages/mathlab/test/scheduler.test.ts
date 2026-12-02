/** Phase 2b — scheduler (scored actions on the hypergraph), branch manager with kernel-enforced budgets, and the engine
 *  under `searchPolicy: best-first` compared with the v1 policy on the same run. */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { MemoryStore } from '../src/memory/db.ts';
import { ResearchHypergraph } from '../src/memory/hypergraph.ts';
import { BestFirstPolicy, LinearV1Policy, decide, enumerate } from '../src/engine/scheduler.ts';
import { BranchManager, BranchBudgetExceeded } from '../src/engine/branches.ts';
import { createApp } from '../src/server/app.ts';
import { setup, defaultRouter, proof, pass, revise, tempHome, type Router } from './testkit.ts';

// An objection outside the lemmas (a proof step): not a local repair, so these tests exercise repair vs alternatives.
const reviseStep = { ...revise, issues: [{ ...revise.issues[0]!, location: 'P2', description: 'P2 does not follow' }] };

const problem = { title: 'Sum of the first n odd numbers', statement: 'Prove that for every integer $n \\ge 1$, $\\sum_{k=1}^{n} (2k-1) = n^2$.' };

function graphWithAlternatives() {
  const store = new MemoryStore(join(tempHome(), 's.db')); const g = new ResearchHypergraph(store, 'res_s');
  const T = g.addNode({ kind: 'Conjecture', label: 'T', statement: 'T' }).id;
  const L = (s: string) => g.addNode({ kind: 'Lemma', label: s, statement: s }).id;
  const r1 = g.addRoute({ target: T, premises: [L('a')], label: 'gpt', strategy: 'solver:gpt', step: { level: 'MODEL_CLAIM' }, payload: { candidate: 'c1' } });
  const r2 = g.addRoute({ target: T, premises: [L('b')], label: 'gemini', strategy: 'solver:gemini', step: { level: 'MODEL_CLAIM' }, payload: { candidate: 'c2' } });
  const r3 = g.addRoute({ target: T, premises: [L('c')], label: 'gpt again', strategy: 'solver:gpt', step: { level: 'MODEL_CLAIM' }, payload: { candidate: 'c3' } });
  g.addRoute({ target: T, premises: [L('d')], label: 'plan', strategy: 'plan' });
  g.failRoute(r1, 'gap');
  return { store, g, T, r1, r2, r3 };
}

describe('scheduler', () => {
  it('offers repair of the failed route and review of unreviewed candidate routes (never the plan route), with all terms logged', () => {
    const { g, r1, r2, r3 } = graphWithAlternatives();
    const acts = enumerate({ g, failedRoute: r1, remainingCalls: 50 });
    expect(acts.map((a) => [a.kind, a.route])).toEqual([['REPAIR_ROUTE', r1], ['REVIEW_ALTERNATIVE', r2], ['REVIEW_ALTERNATIVE', r3]]);
    const d = decide({ g, failedRoute: r1, remainingCalls: 50 }, BestFirstPolicy);
    for (const a of d.considered) expect(Object.keys(a.terms).sort()).toEqual(['C', 'D', 'I', 'K', 'P', 'R', 'V']);
    // a different strategy than the failed one is preferred over the same strategy, and both over repeating the repair
    const by = Object.fromEntries(d.considered.map((a) => [a.route, a]));
    expect(by[r2]!.terms.D).toBe(1); expect(by[r3]!.terms.D).toBe(0);
    expect(by[r3]!.terms.K).toBeGreaterThan(0); expect(by[r1]!.terms.K).toBeGreaterThan(0);
    expect(d.chosen!.route).toBe(r2);
    expect(decide({ g, failedRoute: r1, remainingCalls: 50 }, LinearV1Policy).chosen!.kind).toBe('REPAIR_ROUTE');
  });
  it('actions of exhausted branches are not offered', () => {
    const { store, g, r1 } = graphWithAlternatives();
    store.run("UPDATE hg_routes SET branch_id = 'br_x' WHERE id <> ?", r1);
    expect(enumerate({ g, failedRoute: r1, remainingCalls: 50, exhaustedBranches: new Set(['br_x']) }).map((a) => a.kind)).toEqual(['REPAIR_ROUTE']);
  });
});

describe('branch manager', () => {
  it('bounds the number of open branches and enforces each branch budget', () => {
    const { store } = setup(defaultRouter);
    const bm = new BranchManager(store, 'res_b');
    store.insert('branches', { id: 'br_main', research_id: 'res_b', parent_id: null, kind: 'main', statement: 's', statement_hash: 'h', status: 'ACTIVE', note: null, created_at: new Date().toISOString() });
    bm.adopt('br_main', 2);
    const o = { parent: 'br_main', kind: 'alternative', note: 'n', statement: 's', statementHash: 'h', maxActions: 1, maxBranches: 2 };
    const b1 = bm.open(o)!;
    expect(bm.open(o)).toBeNull(); // main + b1 = 2 open
    expect(bm.charge(b1)).toBe(1);
    expect(() => bm.charge(b1)).toThrow(BranchBudgetExceeded);
    expect(bm.info(b1)!.status).toBe('EXHAUSTED');
    expect(bm.exhausted().has(b1)).toBe(true);
    bm.charge('br_main'); bm.charge('br_main');
    expect(() => bm.charge('br_main')).toThrow(BranchBudgetExceeded);
  });
});

describe('engine: best-first vs v1 on the same run', () => {
  // Two solvers; the first candidate reviewed fails, any other candidate (or a repair) passes.
  const router = (): Router => {
    let firstReviewed: string | null = null;
    return (node, slot, call, prompt) => {
      if (node === 'PARALLEL_PROVING') return proof({ proofLatex: `Induction. MARK-${slot}` });
      if (node === 'ADVERSARIAL_REVIEW') {
        const mark = /MARK-solver:\w+|REPAIRED/.exec(prompt)?.[0] ?? '?';
        firstReviewed ??= mark;
        return mark === firstReviewed ? reviseStep : pass;
      }
      if (node === 'PROOF_REPAIR') return proof({ proofLatex: 'REPAIRED proof.' });
      return defaultRouter(node, slot, call, prompt);
    };
  };
  const run = async (searchPolicy: 'v1-linear' | 'best-first') => {
    const { engine, slots, mocks, store } = setup(router());
    const id = engine.create(problem, { slots, solverStrategy: 'parallel', searchPolicy });
    const state = await engine.run(id);
    const calls = Object.values(mocks).flatMap((m) => m.calls.map((c) => (c as { tag?: string }).tag ?? ''));
    return { engine, store, id, state, calls };
  };

  it('v1-linear repairs the failed candidate; best-first reviews the other solver\'s candidate on a new branch instead', async () => {
    const v1 = await run('v1-linear');
    const bf = await run('best-first');
    expect(v1.state).toBe('WAITING_FOR_HUMAN'); expect(bf.state).toBe('WAITING_FOR_HUMAN');
    expect(v1.calls.filter((t) => t.startsWith('PROOF_REPAIR'))).toHaveLength(1);
    expect(bf.calls.filter((t) => t.startsWith('PROOF_REPAIR'))).toHaveLength(0);
    expect(bf.calls.length).toBe(v1.calls.length - 1); // one repair call saved on this run
    const decision = bf.store.all<{ payload_json: string }>("SELECT payload_json FROM events WHERE research_id = ? AND type = 'scheduler.decision'", bf.id).map((e) => JSON.parse(e.payload_json));
    expect(decision).toHaveLength(1);
    expect(decision[0].chosen.kind).toBe('REVIEW_ALTERNATIVE');
    expect(decision[0].considered.every((a: { terms: object }) => Object.keys(a.terms).length === 7)).toBe(true);
    const branches = new BranchManager(bf.store, bf.id).list();
    expect(branches.map((b) => b.kind)).toEqual(['main', 'alternative']);
    expect(branches[1]!.used_actions).toBe(1);
    // both runs end with the main statement established in the hypergraph, through different routes
    for (const r of [v1, bf]) { const rec = r.engine.graph(r.id); expect(rec.g.node(rec.refs()!.main)!.status).toBe('ESTABLISHED'); }
    expect(bf.engine.actions.verify(bf.id)).toEqual([]);
    // the decision's snapshot can be restored through the API (research is waiting for a person) and is ledgered
    const g = bf.engine.graph(bf.id).g;
    const res = await createApp(bf.engine).request(`/api/v1/research/${bf.id}/hypergraph/rollback`, { method: 'POST', headers: { host: '127.0.0.1:4317', 'content-type': 'application/json' }, body: JSON.stringify({ snapshotId: decision[0].snapshot }) });
    expect(res.status).toBe(200);
    expect(g.snapshots().find((s) => s.id === decision[0].snapshot)!.hash).toBe(((await res.json()) as { restoredHash: string }).restoredHash);
    expect(g.node(bf.engine.graph(bf.id).refs()!.main)!.status).toBe('OPEN'); // back to before the alternative was reviewed
    expect(bf.engine.actions.list(bf.id).some((a) => a.name === 'GRAPH_ROLLBACK' && a.state === 'SUCCEEDED')).toBe(true);
    expect(bf.engine.actions.verify(bf.id)).toEqual([]);
  });

  it('best-first with no alternative behaves like v1 (repairs)', async () => {
    let reviews = 0;
    const r: Router = (node, slot, call, prompt) => {
      if (node === 'ADVERSARIAL_REVIEW') return ++reviews === 1 ? reviseStep : pass;
      if (node === 'PROOF_REPAIR') return proof({ proofLatex: 'Repaired.' });
      return defaultRouter(node, slot, call, prompt);
    };
    const { engine, slots, mocks } = setup(r);
    const id = engine.create(problem, { slots, solverStrategy: 'escalate', searchPolicy: 'best-first' });
    expect(await engine.run(id)).toBe('WAITING_FOR_HUMAN');
    expect(Object.values(mocks).flatMap((m) => m.calls.map((c) => (c as { tag?: string }).tag ?? '')).filter((t) => t.startsWith('PROOF_REPAIR'))).toHaveLength(1);
  });

  it('the kernel enforces the branch budget: with 1 action per branch the second repair stops the research', async () => {
    const r: Router = (node, slot, call, prompt) => (node === 'ADVERSARIAL_REVIEW' ? reviseStep : node === 'PROOF_REPAIR' ? proof({ proofLatex: `Repair ${call}.` }) : defaultRouter(node, slot, call, prompt));
    const { engine, slots, mocks, store } = setup(r);
    const id = engine.create(problem, { slots, solverStrategy: 'escalate', searchPolicy: 'best-first', budget: { maxActionsPerBranch: 1 } } as never);
    expect(await engine.run(id)).toBe('PARTIAL_RESULT');
    expect(Object.values(mocks).flatMap((m) => m.calls.map((c) => (c as { tag?: string }).tag ?? '')).filter((t) => t.startsWith('PROOF_REPAIR'))).toHaveLength(1);
    expect(store.all("SELECT 1 FROM events WHERE research_id = ? AND type = 'scheduler.exhausted'", id)).toHaveLength(1);
  });

  it('rollback is refused while a research is running', () => {
    const { engine, slots } = setup(defaultRouter);
    const id = engine.create(problem, { slots });
    engine.store.run("UPDATE research SET state = 'ADVERSARIAL_REVIEW' WHERE id = ?", id);
    expect(() => engine.rollbackGraph(id, 'hs_x')).toThrow(/paused, waiting or finished/);
  });
});
