/**
 * Phase 1 — ActionRecord ledger: every model call attempt and every tool call is recorded, closed actions are
 * immutable, the ledger audits clean, and a recorded run can be replayed to the same state without new model calls.
 */
import { describe, expect, it } from 'vitest';
import { ProviderError } from '../src/providers/types.ts';
import { setup, defaultRouter, revise, pass, proof, type Router } from './testkit.ts';

const problem = { title: 'Sum of the first n odd numbers', statement: 'Prove that for every integer $n \\ge 1$, $\\sum_{k=1}^{n} (2k-1) = n^2$.' };
const totalCalls = (mocks: Record<string, { calls: unknown[] }>) => Object.values(mocks).reduce((n, m) => n + m.calls.length, 0);

/** A run with one rejected-format answer and one repair round, so the ledger holds failures as well as successes. */
function scenario(): Router {
  let reviews = 0; let plans = 0;
  return (node, slot, call, prompt) => {
    if (node === 'PLANNING' && ++plans === 1) return 'not json at all';
    if (node === 'ADVERSARIAL_REVIEW') return ++reviews === 1 ? revise : pass;
    if (node === 'PROOF_REPAIR') return proof({ proofLatex: 'Repaired.' });
    return defaultRouter(node, slot, call, prompt);
  };
}

describe('ActionRecord ledger', () => {
  it('records every model call attempt and every tool call, all closed, with an intact ledger', async () => {
    const { engine, mocks, slots } = setup(scenario());
    const id = engine.create(problem, { slots });
    expect(await engine.run(id)).toBe('WAITING_FOR_HUMAN');
    const acts = engine.actions.list(id);
    const model = acts.filter((a) => a.kind === 'model');
    expect(model.length).toBe(totalCalls(mocks));
    expect(acts.every((a) => a.state !== 'RUNNING')).toBe(true);
    expect(model.some((a) => a.state === 'FAILED' && a.failure_kind === 'SCHEMA')).toBe(true);
    const tools = new Set(acts.filter((a) => a.kind === 'tool').map((a) => String(a.name)));
    for (const t of ['LITERATURE_DB', 'SYMPY', 'CITATION_CHECK', 'MANUSCRIPT_BUILD', 'NOVELTY_DB']) expect(tools, t).toContain(t);
    const sympy = acts.find((a) => a.name === 'SYMPY')!;
    expect(JSON.parse(String(sympy.tool_versions_json)).runner).toMatch(/uv|python3|none/);
    const m0 = model.find((a) => a.state === 'SUCCEEDED')!;
    expect(m0.context_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(String(m0.policy_version)).toMatch(/^mathlab-2\.0-phase1\+system:/);
    expect(JSON.parse(String(m0.executor_json)).provider).toMatch(/^mock-/);
    expect(engine.actions.verify(id)).toEqual([]);
  });

  it('closed actions cannot be changed or deleted, and a row without a ledger entry is detected', async () => {
    const { engine, slots, store } = setup(defaultRouter);
    const id = engine.create(problem, { slots });
    await engine.run(id);
    const a = engine.actions.list(id)[0]!;
    expect(() => store.run("UPDATE actions SET output_json = '{}' WHERE id = ?", a.id)).toThrow(/immutable/);
    expect(() => store.run('DELETE FROM actions WHERE id = ?', a.id)).toThrow(/append-only/);
    store.insert('actions', { id: 'act_forged', research_id: id, kind: 'model', name: 'PLANNING', state: 'SUCCEEDED', output_json: '{}', output_hash: 'x', started_at: new Date().toISOString(), start_seq: 1, end_seq: 2 });
    expect(engine.actions.verify(id).join('\n')).toMatch(/act_forged/);
  });

  it('records a usage-limit block as a BLOCKED action', async () => {
    const router: Router = (node, slot, call, prompt) => { if (node === 'PARALLEL_PROVING') throw new ProviderError('USAGE_LIMIT', 'limit reached'); return defaultRouter(node, slot, call, prompt); };
    const { engine, slots } = setup(router);
    const id = engine.create(problem, { slots });
    await engine.run(id);
    const blocked = engine.actions.list(id).filter((a) => a.state === 'BLOCKED');
    expect(blocked.length).toBeGreaterThan(0);
    expect(blocked[0]!.failure_kind).toBe('USAGE_LIMIT');
    expect(engine.actions.verify(id)).toEqual([]);
  });

  it('replay: a fresh engine fed only the recorded model outputs reaches the same state with the same action sequence', async () => {
    const a = setup(scenario());
    const idA = a.engine.create(problem, { slots: a.slots });
    const stateA = await a.engine.run(idA);
    const recorded = a.engine.actions.list(idA);
    // Recorded outputs per call tag, in order: a schema failure replays its raw text, a success its validated value.
    const queues = new Map<string, unknown[]>();
    for (const r of recorded.filter((x) => x.kind === 'model')) {
      const tag = String(JSON.parse(String(r.input_json)).tag);
      const out = JSON.parse(String(r.output_json));
      queues.set(tag, [...(queues.get(tag) ?? []), r.state === 'FAILED' ? out.rawText : out]);
    }
    const replay: Router = (node, slot) => {
      const q = queues.get(`${node}-${slot}`);
      if (!q?.length) throw new Error(`replay has no recorded output for ${node}-${slot}`);
      return q.shift();
    };
    const b = setup(replay);
    const idB = b.engine.create(problem, { slots: b.slots });
    const stateB = await b.engine.run(idB);
    expect(stateB).toBe(stateA);
    for (const q of queues.values()) expect(q).toHaveLength(0);
    const sig = (rows: typeof recorded) => rows.map((r) => `${r.kind}:${r.name}:${r.state}:${r.kind === 'model' ? r.output_hash : ''}`);
    expect(sig(b.engine.actions.list(idB))).toEqual(sig(recorded));
    expect(b.engine.actions.verify(idB)).toEqual([]);
  });
});
