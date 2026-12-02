/** Phase 6 — backend endpoints behind the new workspace pages (all data comes from real records). */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { createApp } from '../src/server/app.ts';
import { main } from '../eval/run.ts';
import { loadRegistry, recordCandidate, proposeCandidates, saveRegistry } from '../src/evolution/release.ts';
import { setup, defaultRouter, tempHome } from './testkit.ts';

const H = { host: '127.0.0.1:4317' };
const J = { ...H, 'content-type': 'application/json' };
const problem = { title: 'Sum of the first n odd numbers', statement: 'Prove that for every integer $n \\ge 1$, $\\sum_{k=1}^{n} (2k-1) = n^2$.' };

describe('workspace API', () => {
  it('research modes: presets of the same kernel; unavailable modes are refused with their reason', async () => {
    const { engine, slots } = setup(defaultRouter);
    const app = createApp(engine);
    const modes = await (await app.request('/api/v1/modes', { headers: H })).json() as Array<{ id: string; available: boolean; reason?: string }>;
    expect(modes.filter((m) => m.available).map((m) => m.id)).toEqual(['quick-solve', 'deep-solve', 'formal-proof']);
    expect(modes.find((m) => m.id === 'conjecture-discovery')).toMatchObject({ available: false, reason: 'not implemented' });
    const res = await app.request('/api/v1/research', { method: 'POST', headers: J, body: JSON.stringify({ title: 't', statement: problem.statement, slots, researchMode: 'deep-solve' }) });
    expect(res.status).toBe(201);
    const { id } = await res.json() as { id: string };
    expect(engine.config(id)).toMatchObject({ solverStrategy: 'parallel', searchPolicy: 'best-first', routingPolicy: 'calibrated', mode: 'exploratory' });
    const quick = await (await app.request('/api/v1/research', { method: 'POST', headers: J, body: JSON.stringify({ title: 't', statement: problem.statement, slots, researchMode: 'quick-solve', budget: { maxRounds: 2 } }) })).json() as { id: string };
    expect(engine.config(quick.id).budget).toMatchObject({ maxRounds: 2, maxModelCalls: 40 }); // explicit wins, preset fills the rest
    const plain = await (await app.request('/api/v1/research', { method: 'POST', headers: J, body: JSON.stringify({ title: 't', statement: problem.statement, slots }) })).json() as { id: string };
    expect(engine.config(plain.id)).toMatchObject({ solverStrategy: 'escalate', searchPolicy: 'v1-linear' }); // no mode: Settings/strategy defaults
    const bad = await app.request('/api/v1/research', { method: 'POST', headers: J, body: JSON.stringify({ title: 't', statement: problem.statement, slots, researchMode: 'conjecture-discovery' }) });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toMatch(/not available: not implemented/);
  });

  it('observatory: the action ledger and the logged decisions of a study', async () => {
    const { engine, slots } = setup(defaultRouter);
    const id = engine.create(problem, { slots });
    await engine.run(id);
    const app = createApp(engine);
    const acts = await (await app.request(`/api/v1/research/${id}/actions`, { headers: H })).json() as Array<{ kind: string; name: string; state: string; executor: { provider?: string } | null; output_preview: string | null }>;
    expect(acts.length).toBe(engine.actions.list(id).length);
    expect(acts.find((a) => a.kind === 'model')!.executor!.provider).toMatch(/^mock-/);
    expect(acts.every((a) => a.output_preview === null || a.output_preview.length <= 1500)).toBe(true);
    const dec = await (await app.request(`/api/v1/research/${id}/decisions`, { headers: H })).json() as unknown[];
    expect(Array.isArray(dec)).toBe(true);
  });

  it('arena: lists real result files by run id, serves one run and a paired comparison, never a path', async () => {
    tempHome();
    const { engine } = setup(defaultRouter, { home: process.env.MATHLAB_HOME });
    await main(['--config', 'A', '--suite', 'smoke'], () => {});
    await main(['--config', 'B', '--suite', 'smoke'], () => {});
    await main(['--config', 'T'], () => {});
    const app = createApp(engine);
    const runs = await (await app.request('/api/v1/arena/runs', { headers: H })).json() as Array<{ id: string; kind: string; config: string; mock: boolean; metrics?: { strictSolveRate: { n: number } } }>;
    expect(runs.map((r) => r.config).sort()).toEqual(['A', 'B', 'T']);
    const a = runs.find((r) => r.config === 'A')!; const b = runs.find((r) => r.config === 'B')!;
    expect(a.mock).toBe(true); expect(a.metrics!.strictSolveRate.n).toBe(3);
    expect(runs.find((r) => r.kind === 'trust')).toBeTruthy();
    expect((await app.request(`/api/v1/arena/runs/${a.id}`, { headers: H })).status).toBe(200);
    expect((await app.request('/api/v1/arena/runs/..%2F..%2Fsettings.json', { headers: H })).status).toBe(404);
    const p = await (await app.request(`/api/v1/arena/paired?a=${a.id}&b=${b.id}`, { headers: H })).json() as { comparison: { n: number }; markdown: string };
    expect(p.comparison.n).toBe(3); expect(p.markdown).toMatch(/MOCK/);
  }, 120_000);

  it('strategy lab: registry view; approval of a mock-evaluated or unevaluated candidate is refused; rollback with nothing to roll back is refused', async () => {
    tempHome();
    const { engine } = setup(defaultRouter, { home: process.env.MATHLAB_HOME });
    let reg = loadRegistry(); const c = proposeCandidates(reg)[0]!; reg = recordCandidate(reg, c); saveRegistry(reg);
    const app = createApp(engine);
    const r = await (await app.request('/api/v1/strategies', { headers: H })).json() as { production: string; versions: Record<string, unknown> };
    expect(r.production).toBe('v0-defaults'); expect(r.versions[c.id]).toBeTruthy();
    const ap = await app.request('/api/v1/strategies/approve', { method: 'POST', headers: J, body: JSON.stringify({ id: c.id, by: 'Ray Tian' }) });
    expect(ap.status).toBe(409);
    expect(((await ap.json()) as { error: string }).error).toMatch(/only an evaluated candidate/);
    expect((await app.request('/api/v1/strategies/rollback', { method: 'POST', headers: J, body: JSON.stringify({ by: 'x' }) })).status).toBe(409);
    void join;
  });
});
