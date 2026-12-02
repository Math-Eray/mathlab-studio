/** Phase 3b — model routing (static / rule-based / calibrated / Thompson) and knowledge banks. */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { MemoryStore } from '../src/memory/db.ts';
import { ModelOutcomes, route, type RoutingPolicy } from '../src/engine/routing.ts';
import { KnowledgeBanks } from '../src/memory/knowledge-banks.ts';
import { ResearchHypergraph } from '../src/memory/hypergraph.ts';
import { StrategyMemory } from '../src/engine/strategies.ts';
import { createApp } from '../src/server/app.ts';
import { setup, defaultRouter, plan, tempHome, type Router } from './testkit.ts';
import type { AgentSlot } from '../src/types.ts';

const problem = { title: 'Sum of the first n odd numbers', statement: 'Prove that for every integer $n \\ge 1$, $\\sum_{k=1}^{n} (2k-1) = n^2$.' };
const S = (slot: string, provider: string, billing: AgentSlot['billing'] = 'subscription'): AgentSlot => ({ slot, role: 'solver', provider, billing });
const solvers = [S('solver:gpt', 'p-gpt'), S('solver:gemini', 'p-gemini'), S('solver:api', 'p-api', 'api')];
const fresh = () => new ModelOutcomes(new MemoryStore(join(tempHome(), 'r.db')));
const feed = (o: ModelOutcomes, provider: string, s: number, f: number, domain = 'number theory') => {
  for (let i = 0; i < s; i++) o.record({ researchId: 'r', slot: 'x', provider, task: 'PARALLEL_PROVING', domain, outcome: 'verified' });
  for (let i = 0; i < f; i++) o.record({ researchId: 'r', slot: 'x', provider, task: 'PARALLEL_PROVING', domain, outcome: 'rejected' });
};
const base = (o: ModelOutcomes, policy: RoutingPolicy, extra: object = {}) => route({ outcomes: o, policy, task: 'PARALLEL_PROVING', domain: 'number theory', slots: solvers, runMode: 'subscription', ...extra });

describe('routing policies', () => {
  it('static keeps roster order; paid API slots are never candidates in subscription or hybrid mode', () => {
    const o = fresh(); feed(o, 'p-api', 50, 0);
    const d = base(o, 'calibrated')!;
    expect(d.candidates.map((c) => c.slot)).toEqual(['solver:gpt', 'solver:gemini']);
    expect(d.excluded).toEqual([{ slot: 'solver:api', reason: 'paid API not allowed in Subscription Mode' }]);
    expect(base(o, 'calibrated', { runMode: 'hybrid' })!.chosen).not.toBe('solver:api');
    expect(base(o, 'static')!.chosen).toBe('solver:gpt');
    expect(base(o, 'static', { exclude: ['solver:gpt'] })!.chosen).toBe('solver:gemini');
  });
  it('calibrated follows verified outcomes (posterior mean), scoped to the domain once it has enough samples', () => {
    const o = fresh();
    feed(o, 'p-gpt', 1, 4); feed(o, 'p-gemini', 4, 1);
    const d = base(o, 'calibrated')!;
    expect(d.chosen).toBe('solver:gemini');
    expect(d.candidates.find((c) => c.slot === 'solver:gemini')).toMatchObject({ s: 4, f: 1, scope: 'domain', mean: 5 / 7 });
    // another domain with too few samples falls back to the task-wide record
    expect(route({ outcomes: o, policy: 'calibrated', task: 'PARALLEL_PROVING', domain: 'analysis', slots: solvers, runMode: 'subscription' })!.candidates[0]!.scope).toBe('task');
  });
  it('rule-based uses the user rule for the domain, otherwise roster order', () => {
    const o = fresh();
    expect(base(o, 'rule-based', { rules: { 'number theory': ['solver:gemini'] } })!.chosen).toBe('solver:gemini');
    expect(base(o, 'rule-based', { rules: { analysis: ['solver:gemini'] } })!.chosen).toBe('solver:gpt');
  });
  it('thompson is reproducible from its seed and explores less as evidence accumulates', () => {
    const o = fresh(); feed(o, 'p-gpt', 1, 1); feed(o, 'p-gemini', 2, 1);
    expect(base(o, 'thompson', { seed: 'a' })!.chosen).toBe(base(o, 'thompson', { seed: 'a' })!.chosen);
    const share = (oo: ModelOutcomes) => Array.from({ length: 200 }, (_, i) => base(oo, 'thompson', { seed: `s${i}` })!.chosen).filter((c) => c === 'solver:gpt').length / 200;
    const few = share(o);
    const many = fresh(); feed(many, 'p-gpt', 30, 70); feed(many, 'p-gemini', 70, 30);
    expect(few).toBeGreaterThan(0.1); // still exploring the weaker arm
    expect(share(many)).toBeLessThan(0.02);
  });
});

describe('measured: routing on a SYNTHETIC two-arm problem (algorithm mechanics only, not model ability)', () => {
  it('calibrated and Thompson collect more verified outcomes than static when the first slot is the weaker one', () => {
    const p: Record<string, number> = { 'p-gpt': 0.3, 'p-gemini': 0.6 };
    const simulate = (policy: RoutingPolicy) => {
      const o = fresh(); let wins = 0; let seed = 1;
      const coin = () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31; }; // same coin sequence for every policy
      for (let t = 0; t < 200; t++) {
        const slot = base(o, policy, { seed: `t${t}` })!.chosen; const prov = solvers.find((s) => s.slot === slot)!.provider;
        const ok = coin() < p[prov]!; wins += ok ? 1 : 0;
        o.record({ researchId: 'sim', slot, provider: prov, task: 'PARALLEL_PROVING', domain: 'number theory', outcome: ok ? 'verified' : 'rejected' });
      }
      return wins;
    };
    const r = { static: simulate('static'), calibrated: simulate('calibrated'), thompson: simulate('thompson') };
    expect(r.calibrated).toBeGreaterThan(r.static);
    expect(r.thompson).toBeGreaterThan(r.static);
    if (process.env.MATHLAB_MEASURE_OUT) writeFileSync(process.env.MATHLAB_MEASURE_OUT, JSON.stringify(r));
  });
});

describe('engine routing', () => {
  it('escalate + calibrated starts with the solver that has the better verified record; outcomes are recorded from the review', async () => {
    const { engine, slots, store } = setup(defaultRouter);
    const o = new ModelOutcomes(store);
    for (let i = 0; i < 4; i++) o.record({ researchId: 'old', slot: 'solver:gemini', provider: 'mock-gemini', task: 'PARALLEL_PROVING', domain: 'number theory', outcome: 'verified' });
    for (let i = 0; i < 4; i++) o.record({ researchId: 'old', slot: 'solver:gpt', provider: 'mock-gpt', task: 'PARALLEL_PROVING', domain: 'number theory', outcome: 'rejected' });
    const id = engine.create(problem, { slots, solverStrategy: 'escalate', routingPolicy: 'calibrated' });
    expect(await engine.run(id)).toBe('WAITING_FOR_HUMAN');
    const cand = store.get<{ slot: string }>('SELECT slot FROM candidates WHERE research_id = ? ORDER BY created_at LIMIT 1', id)!;
    expect(cand.slot).toBe('solver:gemini');
    const ev = store.all<{ payload_json: string }>("SELECT payload_json FROM events WHERE research_id = ? AND type = 'routing.decision'", id).map((e) => JSON.parse(e.payload_json));
    expect(ev[0].chosen).toBe('solver:gemini');
    expect(store.all("SELECT 1 FROM model_outcomes WHERE research_id = ? AND slot = 'solver:gemini' AND outcome = 'verified'", id)).toHaveLength(1);
  });
  it('static routing keeps v1 behaviour (first solver) and logs no routing decisions', async () => {
    const { engine, slots, store } = setup(defaultRouter);
    const id = engine.create(problem, { slots, solverStrategy: 'escalate' });
    await engine.run(id);
    expect(store.get<{ slot: string }>('SELECT slot FROM candidates WHERE research_id = ? ORDER BY created_at LIMIT 1', id)!.slot).toBe('solver:gpt');
    expect(store.all("SELECT 1 FROM events WHERE research_id = ? AND type = 'routing.decision'", id)).toHaveLength(0);
  });
});

describe('knowledge banks', () => {
  it('only FORMAL/SOURCE evidence is in the verified tier; AI-reviewed results are labelled reviewed', async () => {
    const { engine, slots, store } = setup(defaultRouter);
    const id = engine.create(problem, { slots });
    await engine.run(id);
    const kb = new KnowledgeBanks(store);
    const main = kb.theorems().find((t) => t.research_id === id)!;
    expect(main.tier).toBe('reviewed');
    expect(main.level).toBe('REVIEWED');
    const g = new ResearchHypergraph(store, 'res_formal');
    const T = g.addNode({ kind: 'Theorem', label: 'T', statement: 'formal one', direct: { level: 'FORMAL', ref: 'lean:x' } }).id;
    expect(kb.theorems().find((t) => t.id === T)!.tier).toBe('verified');
    expect(kb.lemmas().every((l) => l.level !== 'GIVEN')).toBe(true);
    expect(kb.frontier().some((f) => f.kind === 'Lemma' && f.research_id === id)).toBe(true); // planned sub-problems stay open
  });
  it('search ranks exact statements first; revocation hides a statement from search and from reuse', () => {
    const store = new MemoryStore(join(tempHome(), 'kb.db'));
    const g = new ResearchHypergraph(store, 'res_a');
    const L = g.addNode({ kind: 'Lemma', label: 'L', statement: 'S(n+1) = S(n) + 2n + 1', direct: { level: 'FORMAL' } }).id;
    g.addNode({ kind: 'Lemma', label: 'M', statement: 'S(n) = n^2 for every n', direct: { level: 'REVIEWED' } });
    const kb = new KnowledgeBanks(store);
    const hits = kb.search('S(n+1) = S(n) + 2n + 1');
    expect(hits[0]).toMatchObject({ id: L, exact: true });
    expect(() => kb.revoke(L, '')).toThrow(/reason/);
    kb.revoke(L, 'definition of S was different');
    expect(kb.search('S(n+1) = S(n) + 2n + 1').some((h) => h.id === L)).toBe(false);
    const h = new ResearchHypergraph(store, 'res_b');
    expect(h.findReusable('S(n+1) = S(n) + 2n + 1')).toEqual([]);
    expect(() => h.reuse(L, { signature: {} })).toThrow(/revoked/);
    kb.unrevoke(L);
    expect(h.findReusable('S(n+1) = S(n) + 2n + 1').map((n) => n.id)).toEqual([L]);
  });
  it('strategy outcomes can be listed and deleted; everything is exportable and served by the API', async () => {
    const { engine, store } = setup(defaultRouter);
    new StrategyMemory(store).record({ researchId: 'r', nodeId: 'n', canonHash: 'c', signatureHash: 's', domain: 'number theory', strategy: 'induction', outcome: 'success' });
    const kb = new KnowledgeBanks(store);
    expect(kb.strategies()).toEqual([{ domain: 'number theory', strategy: 'induction', successes: 1, failures: 0, refuted: 0, noCounterexample: 0, mean: 2 / 3 }]);
    const app = createApp(engine); const h = { host: '127.0.0.1:4317' };
    expect((await (await app.request('/api/v1/knowledge/banks/strategy', { headers: h })).json() as unknown[]).length).toBe(1);
    expect((await app.request('/api/v1/knowledge/banks/nope', { headers: h })).status).toBe(400);
    const exp = await (await app.request('/api/v1/knowledge/export', { headers: h })).json() as { strategies: unknown[] };
    expect(exp.strategies).toHaveLength(1);
    const id = store.get<{ id: string }>('SELECT id FROM strategy_outcomes')!.id;
    const del = await app.request(`/api/v1/knowledge/strategy/${id}`, { method: 'DELETE', headers: { ...h, 'content-type': 'application/json' } });
    expect(await del.json()).toEqual({ deleted: true });
    expect(kb.strategies()).toEqual([]);
  });
});
