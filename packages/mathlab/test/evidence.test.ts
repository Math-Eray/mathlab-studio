/** Phase 4a — evidence labels, evidence ledger (trace + hashes), package verification, label invalidation. */
import { describe, expect, it } from 'vitest';
import { appendFileSync, chmodSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildLedger, evidenceLabels, verifyLedger, type EvidenceLedger } from '../src/export/evidence.ts';
import { verifyPackage } from '../src/export/verify.ts';
import { createApp } from '../src/server/app.ts';
import { setup, defaultRouter, proof, type Router } from './testkit.ts';

const problem = { title: 'Sum of the first n odd numbers', statement: 'Prove that for every integer $n \\ge 1$, $\\sum_{k=1}^{n} (2k-1) = n^2$.' };
const names = (l: { labels: Array<{ label: string }> }) => l.labels.map((x) => x.label);
const latestExport = (ws: string) => { const d = join(ws, 'exports'); return join(d, readdirSync(d).sort().at(-1)!); };

describe('evidence labels and ledger', () => {
  it('a reviewed, approved run: labels say exactly what was established; the ledger traces the claim and verifies', async () => {
    const { engine, slots, store } = setup(defaultRouter);
    const id = engine.create(problem, { slots });
    expect(await engine.run(id)).toBe('WAITING_FOR_HUMAN');
    let l = evidenceLabels(engine, id).main;
    expect(names(l)).toEqual(['AI_REVIEWED', 'EMPIRICALLY_SUPPORTED']);
    expect(names(l)).not.toContain('FORMALLY_VERIFIED');
    await engine.humanAction(id, { type: 'approve' });
    expect(await engine.run(id)).toBe('COMPLETED');
    l = evidenceLabels(engine, id).main;
    expect(names(l)).toContain('HUMAN_REVIEWED');

    const ledger = buildLedger(engine, id);
    const main = ledger.claims[0]!;
    expect(main.claimId).toBe('main');
    expect(main.statementVersion).toBe(1);
    const est = (main.chain.routes as Array<{ status: string; candidate: string | null }>).find((r) => r.status === 'ESTABLISHED')!;
    expect(est.candidate).toBeTruthy();
    expect(main.chain.reviews.length).toBeGreaterThan(0);
    expect(ledger.records[`candidate:${est.candidate}`]).toBeTruthy();
    expect(ledger.models.length).toBeGreaterThan(0);
    expect(ledger.toolchain.some((t) => (t as { runner?: string }).runner !== undefined)).toBe(true);
    expect(ledger.strategy).toMatchObject({ searchPolicy: 'v1-linear', routingPolicy: 'static' });
    expect(ledger.budgetUsage.modelCalls).toBeGreaterThan(0);
    expect(verifyLedger(ledger, engine)).toEqual([]);
    // reviews cannot be changed at all; a candidate edited after the fact is detected
    expect(() => store.run("UPDATE reviews SET verdict = 'REVISE' WHERE id = ?", main.chain.reviews[0])).toThrow(/immutable/);
    store.run("UPDATE candidates SET json = REPLACE(json, 'induction', 'magic') WHERE id = ?", est.candidate);
    expect(verifyLedger(ledger, engine).join('\n')).toMatch(/candidate:.* changed since the ledger was written/);
  });

  it('the exported package contains the ledger and passes verify-package; any change is detected', async () => {
    const { engine, slots } = setup(defaultRouter);
    const id = engine.create(problem, { slots });
    await engine.run(id); await engine.humanAction(id, { type: 'approve' }); await engine.run(id);
    const dir = latestExport(engine.research(id).workspace);
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    expect(manifest.evidence.labels).toEqual(expect.arrayContaining(['AI_REVIEWED', 'HUMAN_REVIEWED']));
    expect(readFileSync(join(dir, 'research-summary.md'), 'utf8')).toMatch(/Evidence labels: AI_REVIEWED/);
    expect(verifyPackage(dir)).toMatchObject({ ok: true, problems: [] });
    chmodSync(join(dir, 'paper.tex'), 0o644); // exported files are read-only; a tamperer has to change that first
    appendFileSync(join(dir, 'paper.tex'), '% edited');
    writeFileSync(join(dir, 'extra.txt'), 'x');
    const ledgerPath = join(dir, 'evidence-ledger.json');
    const led = JSON.parse(readFileSync(ledgerPath, 'utf8')) as EvidenceLedger; led.claims[0]!.labels = [{ label: 'FORMALLY_VERIFIED', meaning: 'forged' }];
    chmodSync(ledgerPath, 0o644); writeFileSync(ledgerPath, JSON.stringify(led));
    const v = verifyPackage(dir);
    expect(v.ok).toBe(false);
    expect(v.problems).toEqual(expect.arrayContaining(['changed: paper.tex', 'unlisted: extra.txt', 'changed: evidence-ledger.json', 'evidence ledger: root hash does not match the ledger content']));
  });

  it('labels follow the graph: invalidating a dependency removes AI_REVIEWED from the conclusion automatically', async () => {
    const { engine, slots } = setup(defaultRouter);
    const id = engine.create(problem, { slots });
    await engine.run(id);
    expect(names(evidenceLabels(engine, id).main)).toContain('AI_REVIEWED');
    const rec = engine.graph(id); const refs = rec.refs()!;
    const route = rec.g.routes(refs.main).find((r) => r.status === 'ESTABLISHED')!;
    rec.g.revise(route.premises[0]!, 'a corrected lemma');
    expect(rec.g.node(refs.main)!.status).toBe('NEEDS_REVERIFICATION');
    const l = evidenceLabels(engine, id);
    expect(names(l.main)).not.toContain('AI_REVIEWED');
    expect(names(l.main)[0]).toBe('UNVERIFIED');
  });

  it('refuted and formally verified claims are labelled as such (formal alignment qualified)', async () => {
    const router: Router = (node, slot, call, prompt) => node === 'PARALLEL_PROVING'
      ? proof({ verdictOnStatement: 'DISPROVED', counterexample: 'n = 4', computationsRequested: [{ purpose: 'check', sympy: 'print("COUNTEREXAMPLE_CONFIRMED" if not (2**4 > 4**2) else "no")' }] })
      : defaultRouter(node, slot, call, prompt);
    const a = setup(router);
    const rid = a.engine.create({ title: 'false', statement: 'For all integers n ≥ 1, 2^n > n^2.' }, { slots: a.slots });
    expect(await a.engine.run(rid)).toBe('REFUTED');
    expect(names(evidenceLabels(a.engine, rid).main)).toEqual(['REFUTED']);

    const b = setup(defaultRouter);
    const id = b.engine.create(problem, { slots: b.slots });
    await b.engine.run(id);
    const rec = b.engine.graph(id); rec.g.setDirectEvidence(rec.refs()!.main, 'FORMAL', 'lean:abc');
    const f = evidenceLabels(b.engine, id).main.labels.find((x) => x.label === 'FORMALLY_VERIFIED')!;
    expect(f.qualifier).toMatch(/AI reviewer only/);
    const res = await createApp(b.engine).request(`/api/v1/research/${id}/evidence`, { headers: { host: '127.0.0.1:4317' } });
    const body = await res.json() as { labels: { main: { labels: Array<{ label: string }> } }; problems: string[] };
    expect(body.labels.main.labels.map((x) => x.label)).toContain('FORMALLY_VERIFIED');
    expect(body.problems).toEqual([]);
  }, 120_000);
});
