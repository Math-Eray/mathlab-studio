/**
 * Phase 2a — the research run is recorded into the hypergraph, consistent with the v1 decisions; v1 proof graphs migrate
 * losslessly.
 */
import { describe, expect, it } from 'vitest';
import { ResearchHypergraph } from '../src/memory/hypergraph.ts';
import { migrateProofGraph } from '../src/memory/hypergraph-migrate.ts';
import { ProofGraph } from '../src/memory/proof-graph.ts';
import { createApp } from '../src/server/app.ts';
import { setup, defaultRouter, revise, pass, proof, type Router } from './testkit.ts';

const problem = { title: 'Sum of the first n odd numbers', statement: 'Prove that for every integer $n \\ge 1$, $\\sum_{k=1}^{n} (2k-1) = n^2$.' };

describe('run → hypergraph', () => {
  it('happy path: the reviewed candidate establishes the main statement through its route; hypotheses are GIVEN', async () => {
    const { engine, slots } = setup(defaultRouter);
    const id = engine.create(problem, { slots });
    expect(await engine.run(id)).toBe('WAITING_FOR_HUMAN');
    const rec = engine.graph(id); const g = rec.g; const refs = rec.refs()!;
    expect(g.node(refs.main)!.status).toBe('ESTABLISHED');
    expect(g.node(refs.main)!.level).toBe('REVIEWED');
    const routes = g.routes(refs.main);
    expect(routes.find((r) => r.strategy === 'plan')!.status).toBe('OPEN'); // decomposition proposed, not proved
    const est = routes.filter((r) => r.status === 'ESTABLISHED');
    expect(est.length).toBe(1);
    expect(est[0]!.step_level).toBe('REVIEWED');
    expect(g.nodes().filter((n) => n.kind === 'Assumption').every((n) => n.level === 'GIVEN')).toBe(true);
    expect(g.findCycle()).toBeNull();
    expect(engine.actions.verify(id)).toEqual([]);
    // served read-only to the UI
    const res = await createApp(engine).request(`/api/v1/research/${id}/hypergraph`, { headers: { host: '127.0.0.1:4317' } });
    expect(res.status).toBe(200);
    const body = await res.json() as { refs: { main: string }; nodes: Array<{ id: string; status: string }>; routes: unknown[]; cycle: unknown };
    expect(body.nodes.find((n) => n.id === refs.main)!.status).toBe('ESTABLISHED');
    expect(body.routes.length).toBe(g.routes().length);
    expect(body.cycle).toBeNull();
  });

  it('repair: the rejected candidate route fails, the statement stays open, the repaired candidate establishes it', async () => {
    let reviews = 0;
    const router: Router = (node, slot, call, prompt) => {
      if (node === 'ADVERSARIAL_REVIEW') return ++reviews === 1 ? revise : pass;
      if (node === 'PROOF_REPAIR') return proof({ proofLatex: 'Repaired.', lemmas: [{ id: 'L1', statement: 'S(n+1) = S(n) + 2n + 1 since (n+1)^2 - n^2 = 2n + 1', proof: 'algebra', status: 'proved' }] });
      return defaultRouter(node, slot, call, prompt);
    };
    const { engine, slots } = setup(router);
    const id = engine.create(problem, { slots });
    await engine.run(id);
    const rec = engine.graph(id); const g = rec.g; const refs = rec.refs()!;
    const cand = g.routes(refs.main).filter((r) => r.strategy !== 'plan');
    const failed = cand.filter((r) => r.status === 'FAILED'); const est = cand.filter((r) => r.status === 'ESTABLISHED');
    expect(failed).toHaveLength(1); expect(est).toHaveLength(1);
    expect(JSON.parse(failed[0]!.failure_json!).reason).toMatch(/L1 not justified/);
    expect(JSON.parse(est[0]!.payload_json).parent).toBe(JSON.parse(failed[0]!.payload_json).candidate); // the repair of the failed one
    expect(cand.filter((r) => r.status === 'OPEN').every((r) => r.step_level === 'MODEL_CLAIM')).toBe(true); // unreviewed candidates stay open
    expect(g.nodes().some((n) => n.kind === 'FailedAttempt')).toBe(true);
    expect(g.edges().some((e) => e.type === 'repairs')).toBe(true);
    expect(g.node(refs.main)!.status).toBe('ESTABLISHED');
  });

  it('a candidate rejected with no repair left leaves the main statement OPEN (never refuted by failed proofs)', async () => {
    const router: Router = (node, slot, call, prompt) => (node === 'ADVERSARIAL_REVIEW' ? revise : defaultRouter(node, slot, call, prompt));
    const { engine, slots } = setup(router);
    const id = engine.create(problem, { slots, budget: { maxRepairAttempts: 1 } } as never);
    await engine.run(id);
    const rec = engine.graph(id); const refs = rec.refs()!;
    expect(rec.g.node(refs.main)!.status).toBe('OPEN');
    expect(rec.g.routes(refs.main).filter((r) => r.status === 'FAILED').length).toBeGreaterThan(0);
  });

  it('a confirmed counterexample refutes the main statement in the hypergraph too', async () => {
    const router: Router = (node, slot, call, prompt) => {
      if (node === 'PARALLEL_PROVING') return proof({ verdictOnStatement: 'DISPROVED', counterexample: 'n = 4: 2^4 = 16 is not > 4^2 = 16', computationsRequested: [{ purpose: 'check', sympy: 'print("COUNTEREXAMPLE_CONFIRMED" if not (2**4 > 4**2) else "no")' }] });
      return defaultRouter(node, slot, call, prompt);
    };
    const { engine, slots } = setup(router);
    const id = engine.create({ title: 'false claim', statement: 'For all integers n ≥ 1, 2^n > n^2.' }, { slots });
    expect(await engine.run(id)).toBe('REFUTED');
    const rec = engine.graph(id); const refs = rec.refs()!;
    expect(rec.g.node(refs.main)!.status).toBe('REFUTED');
    const ce = rec.g.nodes().find((n) => n.kind === 'Counterexample')!;
    expect(ce.level).toBe('COMPUTATIONAL');
    expect(rec.g.edges().some((e) => e.src === ce.id && e.dst === refs.main && e.type === 'disproves')).toBe(true);
  }, 120_000);
});

describe('v1 proof graph migration', () => {
  it('is lossless: every v1 node and edge maps to one hypergraph element, statuses carry over as evidence', async () => {
    const { engine, slots, store } = setup(defaultRouter);
    const id = engine.create(problem, { slots });
    await engine.run(id);
    // migrate the v1 graph into a separate research id so the run's own 2a graph does not interfere
    store.run("INSERT INTO proof_nodes SELECT REPLACE(id, 'pn_', 'mv_'), 'res_v1copy', branch_id, kind, label, statement, status, version, payload_json, created_at, updated_at FROM proof_nodes WHERE research_id = ?", id);
    store.run("INSERT INTO proof_edges SELECT REPLACE(id, 'pe_', 'me_'), 'res_v1copy', REPLACE(src, 'pn_', 'mv_'), REPLACE(dst, 'pn_', 'mv_'), type FROM proof_edges WHERE research_id = ?", id);
    const v1 = new ProofGraph(store, 'res_v1copy');
    const rep = migrateProofGraph(store, 'res_v1copy');
    expect(rep.nodes).toBe(v1.nodes().length);
    expect(rep.edges).toBe(v1.edges().length);
    expect(rep.premises + rep.binary).toBe(rep.edges);
    const g = new ResearchHypergraph(store, 'res_v1copy');
    const v1ids = new Set(g.nodes().map((n) => JSON.parse(n.payload_json).v1?.id));
    for (const n of v1.nodes()) expect(v1ids.has(n.id)).toBe(true);
    for (const n of v1.nodes().filter((x) => x.kind === 'ASSUMPTION')) expect(g.node(rep.map[n.id]!)!.level).toBe('GIVEN');
    expect(() => migrateProofGraph(store, 'res_v1copy')).toThrow(/already migrated/);
  });
});
