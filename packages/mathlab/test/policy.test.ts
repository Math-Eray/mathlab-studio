/** Solver strategy (one model at a time, switch only when stuck) and configurable final-review policy. */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { setup, defaultRouter, proof, pass, revise, mockSlots, tempHome, type Router } from './testkit.ts';
import { ProviderError } from '../src/providers/types.ts';
import { defaultSlots, loadSettings, policyFrom } from '../src/providers/registry.ts';
import { ResearchConfig } from '../src/types.ts';

const problem = { title: 'Sum of the first n odd numbers', statement: 'Prove that for every integer $n \\ge 1$, $\\sum_{k=1}^{n} (2k-1) = n^2$.' };
const calls = (mocks: Record<string, { calls: Array<{ tag?: string }> }>, node: string) => Object.entries(mocks).flatMap(([id, m]) => m.calls.filter((c) => c.tag?.startsWith(node)).map((c) => `${id}:${c.tag}`));
const events = (store: any, id: string, type: string) => store.all("SELECT payload_json FROM events WHERE research_id = ? AND type = ? ORDER BY seq", id, type).map((e: any) => JSON.parse(e.payload_json));

describe('solver strategy: escalate', () => {
  it('only the first solver works while it makes progress', async () => {
    const { engine, slots, mocks, store } = setup(defaultRouter);
    const id = engine.create(problem, { slots, solverStrategy: 'escalate' });
    expect(await engine.run(id)).toBe('WAITING_FOR_HUMAN');
    expect(calls(mocks, 'PARALLEL_PROVING')).toEqual(['mock-gpt:PARALLEL_PROVING-solver:gpt']);
    expect(events(store, id, 'solver.escalated')).toHaveLength(0);
  });

  it('switches to the next solver when the round produced no usable candidate', async () => {
    const router: Router = (node, slot, call, prompt) => node === 'PARALLEL_PROVING' && slot === 'solver:gpt' ? proof({ verdictOnStatement: 'NO_PROGRESS' }) : defaultRouter(node, slot, call, prompt);
    const { engine, slots, mocks, store } = setup(router);
    const id = engine.create(problem, { slots, solverStrategy: 'escalate' });
    expect(await engine.run(id)).toBe('WAITING_FOR_HUMAN');
    expect(calls(mocks, 'PARALLEL_PROVING')).toEqual(['mock-gpt:PARALLEL_PROVING-solver:gpt', 'mock-gemini:PARALLEL_PROVING-solver:gemini']);
    expect(events(store, id, 'solver.escalated')[0]).toMatchObject({ from: 'solver:gpt', to: 'solver:gemini', reason: 'no usable candidate this round' });
  });

  it('switches after the candidate still fails review after N repairs; the abandoned candidate is kept on record', async () => {
    const router: Router = (node, slot, call, prompt) => {
      if (node === 'PARALLEL_PROVING') return slot === 'solver:gemini' ? proof({ proofLatex: 'GEMINI-PROOF: by induction on $n$.' }) : proof();
      // A different, genuinely new objection each round (a repeated one would count as a duplicate of a resolved issue).
      const cats = ['unproved-lemma', 'edge-case', 'circular', 'division'];
      if (node === 'ADVERSARIAL_REVIEW') return /GEMINI-PROOF/.test(prompt) ? pass : { ...revise, issues: [{ ...revise.issues[0], id: `I${call}`, category: cats[call % 4], location: `P${call}`, description: `Objection ${call}: ${['the base case is asserted', 'the inductive step divides by n', 'step P2 uses its own conclusion', 'n = 0 slips in'][call % 4]}.`, evidence: `Round ${call} quote ${'xyzw'[call % 4]!.repeat(call + 2)}`, requiredRepair: `repair ${call}` }] };
      if (node === 'PROOF_REPAIR') return proof({ proofLatex: `Repair ${call}: L1 follows from expanding $(n+1)^2$.` });
      return defaultRouter(node, slot, call, prompt);
    };
    const { engine, slots, store } = setup(router);
    const id = engine.create(problem, { slots, solverStrategy: 'escalate', budget: { escalateAfterRepairs: 2, stagnationThreshold: 50 } });
    expect(await engine.run(id)).toBe('WAITING_FOR_HUMAN');
    expect(events(store, id, 'solver.escalated')[0]).toMatchObject({ from: 'solver:gpt', to: 'solver:gemini', reason: 'candidate still failing after 2 repairs' });
    expect(store.all("SELECT * FROM candidates WHERE research_id = ? AND status = 'ABANDONED_ESCALATED'", id)).toHaveLength(1);
    expect(store.all("SELECT * FROM node_runs WHERE research_id = ? AND node = 'PROOF_REPAIR' AND status = 'SUCCEEDED'", id)).toHaveLength(2);
    expect(engine.working(id).escalations).toBe(1);
  });

  it('a usage limit on the active solver blocks the study; it never switches models', async () => {
    const router: Router = (node, slot, call, prompt) => node === 'PARALLEL_PROVING' && slot === 'solver:gpt' ? new ProviderError('USAGE_LIMIT', 'limit reached', { resetsAt: 'tomorrow' }) : defaultRouter(node, slot, call, prompt);
    const { engine, slots, mocks, store } = setup(router);
    const id = engine.create(problem, { slots, solverStrategy: 'escalate' });
    expect(await engine.run(id)).toBe('PAUSED');
    expect(calls(mocks, 'PARALLEL_PROVING').some((c) => c.startsWith('mock-gemini'))).toBe(false);
    expect(events(store, id, 'solver.escalated')).toHaveLength(0);
  });

  it('existing studies keep the original behaviour (parallel solvers, triple final review)', () => {
    const cfg = ResearchConfig.parse({ slots: mockSlots() });
    expect(cfg.solverStrategy).toBe('parallel');
    expect(cfg.finalReviewers).toBeUndefined();
  });
});

describe('final-review policy', () => {
  it('Claude only: one final reviewer, labelled honestly in the package', async () => {
    const { engine, slots, mocks, home } = setup(defaultRouter);
    const id = engine.create(problem, { slots, finalReviewers: ['final:claude'] });
    expect(await engine.run(id)).toBe('WAITING_FOR_HUMAN');
    expect(calls(mocks, 'FINAL_REVIEW')).toEqual(['mock-claude:FINAL_REVIEW-final:claude']);
    await engine.humanAction(id, { type: 'approve' });
    expect(await engine.run(id)).toBe('COMPLETED');
    const exp = join(home, 'research-projects', id, 'exports'); const dir = join(exp, readdirSync(exp).sort().pop()!);
    const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    expect(m.reviewStatus).toMatchObject({ policy: ['final:claude'], policyPass: true, strictTriplePass: false });
    expect(m.mainResultStatus).toBe('REVIEWED_UNFORMALIZED');
    expect(readFileSync(join(dir, 'research-summary.md'), 'utf8')).toMatch(/final:claude must all pass — met; this is not the three-model triple review/);
  });

  it('Claude + Muse: both must pass (no majority vote)', async () => {
    const slots = [...mockSlots(), { slot: 'final:muse', role: 'final-reviewer' as const, provider: 'mock-gemini', billing: 'subscription' as const }];
    let museCalls = 0;
    const router: Router = (node, slot, call, prompt) => node === 'FINAL_REVIEW' && slot === 'final:muse' && ++museCalls === 1 ? { verdict: 'REJECT', issues: [{ id: 'M1', severity: 'CRITICAL', category: 'edge-case', location: 'Theorem 1', description: 'n = 0 case', evidence: 'proof uses n = 0', requiredRepair: 'fix' }], coverage: 'all', summary: 'no' } : defaultRouter(node, slot, call, prompt);
    const { engine, store } = setup(router, { slots });
    const id = engine.create(problem, { slots, finalReviewers: ['final:claude', 'final:muse'] });
    expect(await engine.run(id)).toBe('WAITING_FOR_HUMAN');
    const d = events(store, id, 'final.decision');
    expect(d[0]).toMatchObject({ allPass: false, policy: ['final:claude', 'final:muse'], reviewers: 2 });
    expect(d.at(-1)).toMatchObject({ allPass: true });
  });

  it('a policy naming a slot that is not in the roster stops for the user instead of passing', async () => {
    const { engine, slots, store } = setup(defaultRouter);
    const id = engine.create(problem, { slots, finalReviewers: ['final:muse'] });
    expect(await engine.run(id)).toBe('PAUSED');
    expect(engine.research(id).status_note).toMatch(/final:muse/);
    expect(events(store, id, 'final.decision')).toHaveLength(0);
  });
});

describe('settings defaults', () => {
  it('new studies default to escalate + Claude-only final review; final:muse is available in the roster', () => {
    tempHome();
    const s = loadSettings();
    expect(s.solverStrategy).toBe('escalate');
    expect(s.finalReviewers).toEqual(['final:claude']);
    expect(defaultSlots().find((x) => x.slot === 'final:muse')).toMatchObject({ provider: 'muse-email', role: 'final-reviewer' });
    expect(policyFrom({}, s)).toEqual({ solverStrategy: 'escalate', finalReviewers: ['final:claude'] });
    // A roster without the named slot falls back to the original rule rather than failing at the last step.
    expect(policyFrom({ slots: mockSlots().filter((x) => x.slot !== 'final:claude'), finalReviewers: ['final:claude'] }, s).finalReviewers).toBeUndefined();
  });
});
