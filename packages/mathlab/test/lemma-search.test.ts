/**
 * Phase 3a — context engine, strategy memory, and lemma-level local repair with multi-strategy proof search and
 * counterexample hunting (engine, mock providers, real sandboxed SymPy).
 */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { MemoryStore } from '../src/memory/db.ts';
import { ResearchHypergraph } from '../src/memory/hypergraph.ts';
import { buildNodeContext, extractSymbols, ContextOverflow } from '../src/context/math-context.ts';
import { StrategyMemory, PROOF_STRATEGIES, COUNTEREXAMPLE_STRATEGY } from '../src/engine/strategies.ts';
import { setup, defaultRouter, proof, pass, revise, plan, tempHome, type Router } from './testkit.ts';

const problem = { title: 'Sum of the first n odd numbers', statement: 'Prove that for every integer $n \\ge 1$, $\\sum_{k=1}^{n} (2k-1) = n^2$.' };
const tags = (mocks: Record<string, { calls: unknown[] }>) => Object.values(mocks).flatMap((m) => m.calls.map((c) => (c as { tag?: string }).tag ?? ''));
const attempt = (o: Record<string, unknown> = {}) => ({ strategy: 'direct', status: 'proved', proof: 'Since (n+1)^2 - n^2 = 2n+1, S(n+1) = S(n) + 2n + 1.', usesAssumptions: ['n ≥ 1'], counterexample: null, computations: [], notes: '', ...o });

describe('context engine', () => {
  const graph = () => { const store = new MemoryStore(join(tempHome(), 'c.db')); return new ResearchHypergraph(store, 'res_c'); };
  it('keeps every protected item, adds established premises and negative knowledge, and flags undefined symbols', () => {
    const g = graph();
    const T = g.addNode({ kind: 'Lemma', label: 'L1', statement: '$S(n+1) = S(n) + 2n + 1$ for $n \\ge 1$ and $m$' }).id;
    const A = g.addNode({ kind: 'Lemma', label: 'L0', statement: 'S(1) = 1', direct: { level: 'FORMAL' } }).id;
    const B = g.addNode({ kind: 'Lemma', label: 'Lx', statement: 'unproved helper' }).id;
    g.addRoute({ target: T, premises: [A, B], label: 'r' });
    const r = g.addRoute({ target: T, premises: [A], label: 'r2' }); g.failRoute(r, 'induction step skipped the case n = 1');
    const nc = buildNodeContext({ g, nodeId: T, originalStatement: problem.statement, statementHash: 'h', plan: { ...plan, definitions: [{ term: 'S(n)', meaning: 'sum of the first n odd numbers' }] }, task: 'Prove the lemma.', budgetTokens: 4000, issues: ['[MAJOR] L1 not justified'] });
    const p = nc.built.prompt;
    for (const item of nc.protectedItems) expect(p).toContain(item);
    expect(p).toContain('[FORMAL] L0: S(1) = 1');
    expect(p).not.toContain('unproved helper'); // only established premises count as verified knowledge
    expect(p).toContain('induction step skipped the case n = 1'); // failed attempt, as untrusted data
    expect(nc.symbols.used).toEqual(expect.arrayContaining(['S(·)', 'n', 'm']));
    expect(nc.symbols.undefined).toEqual(['m']);
    expect(p).toContain('UNDEFINED SYMBOLS in the target: m');
    expect(nc.provenance.some((x) => x.source === `node:${A}`)).toBe(true);
  });
  it('raises ContextOverflow instead of truncating protected conditions', () => {
    const g = graph();
    const T = g.addNode({ kind: 'Lemma', label: 'L', statement: 'x'.repeat(4000) }).id;
    expect(() => buildNodeContext({ g, nodeId: T, originalStatement: 'S', statementHash: 'h', task: 't', budgetTokens: 200 })).toThrow(ContextOverflow);
  });
  it('symbol extraction ignores standard operators', () => {
    expect(extractSymbols('$\\sum_{k=1}^{n} f(k) \\le \\alpha$')).toEqual(['\\alpha', 'f(·)', 'k', 'n']);
  });
});

describe('strategy memory', () => {
  it('excludes strategies that failed here, deprioritises (not excludes) failures elsewhere, ranks by recorded success', () => {
    const { store } = setup(defaultRouter);
    const sm = new StrategyMemory(store);
    const base = { canonHash: 'c', signatureHash: 's', domain: 'number theory' };
    sm.record({ ...base, researchId: 'r1', nodeId: 'n1', strategy: 'direct', outcome: 'fail' });
    sm.record({ ...base, researchId: 'r0', nodeId: 'n0', strategy: 'induction', outcome: 'fail' });
    for (let i = 0; i < 3; i++) sm.record({ canonHash: `x${i}`, signatureHash: 's', domain: 'number theory', researchId: 'r9', nodeId: `m${i}`, strategy: 'contradiction', outcome: 'success' });
    const r = sm.rank({ ...base, researchId: 'r1', nodeId: 'n1', suspectFalse: false }).map((x) => x.strategy);
    expect(r).not.toContain('direct');
    expect(r[0]).toBe('contradiction');
    expect(r).toContain('induction');
    expect(r.at(-1)).toBe('induction');
    expect(r).toHaveLength(PROOF_STRATEGIES.length - 1);
    expect(sm.rank({ ...base, researchId: 'r1', nodeId: 'n1', suspectFalse: true })[0]!.strategy).toBe(COUNTEREXAMPLE_STRATEGY);
  });
});

describe('local repair (best-first)', () => {
  const run = async (router: Router, budget: Record<string, number> = {}) => {
    const { engine, slots, mocks, store } = setup(router);
    const id = engine.create(problem, { slots, solverStrategy: 'escalate', searchPolicy: 'best-first', budget } as never);
    const state = await engine.run(id);
    return { engine, id, state, calls: tags(mocks), store, rec: engine.graph(id) };
  };

  it('proves and reviews only the flagged lemma, merges it into a new candidate, and establishes the statement', async () => {
    let reviews = 0;
    const router: Router = (node, slot, call, prompt) => {
      if (node === 'ADVERSARIAL_REVIEW') return ++reviews === 1 ? revise : pass;
      if (node === 'LEMMA_PROVING') { expect(prompt).toMatch(/L1 not justified/); expect(prompt).toMatch(/strategy: direct/); return attempt(); }
      if (node === 'LEMMA_REVIEW') { expect(prompt).toMatch(/Proof under review/); return pass; }
      return defaultRouter(node, slot, call, prompt);
    };
    const r = await run(router);
    expect(r.state).toBe('WAITING_FOR_HUMAN');
    expect(r.calls.filter((t) => t.startsWith('PROOF_REPAIR'))).toHaveLength(0);
    expect(r.calls.filter((t) => t.startsWith('ADVERSARIAL_REVIEW'))).toHaveLength(1); // no full re-review
    expect(r.calls.filter((t) => t.startsWith('LEMMA_'))).toEqual(expect.arrayContaining(['LEMMA_PROVING-solver:gpt', 'LEMMA_REVIEW-reviewer:claude']));
    const merged = r.store.get<any>("SELECT * FROM candidates WHERE research_id = ? AND status = 'REVIEW_PASSED' ORDER BY created_at DESC LIMIT 1", r.id);
    expect(merged.parent_candidate).toBeTruthy();
    expect(JSON.parse(merged.json).lemmas[0].proof).toMatch(/\(n\+1\)\^2 - n\^2/);
    const refs = r.rec.refs()!;
    expect(r.rec.g.node(refs.main)!.status).toBe('ESTABLISHED');
    const local = r.rec.g.routes(refs.main).find((x) => JSON.parse(x.payload_json).localRepairOf)!;
    expect(local.status).toBe('ESTABLISHED');
    expect(refs.candidates[merged.id].route).toBe(local.id);
    expect(r.store.all("SELECT 1 FROM issues WHERE research_id = ? AND status = 'OPEN'", r.id)).toHaveLength(0);
    expect(r.store.all("SELECT 1 FROM events WHERE research_id = ? AND type = 'context.built'", r.id).length).toBeGreaterThan(0);
    expect(new StrategyMemory(r.store).attempts(r.id, local.premises[0]!)).toEqual([{ strategy: 'direct', outcome: 'success' }]);
    expect(r.engine.actions.verify(r.id)).toEqual([]);
  });

  it('a rejected lemma proof moves to the next strategy, with the failed attempt in the context', async () => {
    let reviews = 0; let lemmaReviews = 0; const strategies: string[] = [];
    const router: Router = (node, slot, call, prompt) => {
      if (node === 'ADVERSARIAL_REVIEW') return ++reviews === 1 ? revise : pass;
      if (node === 'LEMMA_PROVING') { const s = /strategy: ([a-z-]+)/.exec(prompt)![1]!; strategies.push(s); if (strategies.length === 2) expect(prompt).toMatch(/\[strategy direct\] the algebra skips a case/); return attempt({ strategy: s }); }
      if (node === 'LEMMA_REVIEW') return ++lemmaReviews === 1 ? { ...revise, summary: 'the algebra skips a case' } : pass;
      return defaultRouter(node, slot, call, prompt);
    };
    const r = await run(router);
    expect(r.state).toBe('WAITING_FOR_HUMAN');
    expect(strategies).toEqual(['direct', 'induction']);
    expect(r.rec.g.nodes().filter((n) => n.kind === 'FailedAttempt' && /Rejected: direct/.test(n.label))).toHaveLength(1);
  });

  it('a referee objection that the lemma is false triggers a counterexample hunt first; a confirmed one refutes the lemma (not the theorem)', async () => {
    let reviews = 0;
    const falseLemma = { ...revise, issues: [{ ...revise.issues[0]!, category: 'counterexample', description: 'L1 fails for n = 0' }] };
    const router: Router = (node, slot, call, prompt) => {
      if (node === 'ADVERSARIAL_REVIEW') return ++reviews === 1 ? falseLemma : pass;
      if (node === 'LEMMA_PROVING') { expect(prompt).toMatch(/Search for a counterexample/); return attempt({ strategy: 'counterexample-search', status: 'disproved', proof: '', counterexample: 'n = 0', computations: [{ purpose: 'check', sympy: 'print("COUNTEREXAMPLE_CONFIRMED")' }] }); }
      if (node === 'PROOF_REPAIR') return proof({ proofLatex: 'Repaired without L1.', lemmas: [{ id: 'L2', statement: '(n+1)^2 - n^2 = 2n + 1 for all integers n', proof: 'expand', status: 'proved' }] });
      return defaultRouter(node, slot, call, prompt);
    };
    const r = await run(router);
    expect(r.state).toBe('WAITING_FOR_HUMAN');
    const refs = r.rec.g;
    const l1 = r.rec.g.nodes().find((n) => n.kind === 'Lemma' && n.status === 'REFUTED')!;
    expect(l1).toBeTruthy();
    expect(r.rec.g.node(r.rec.refs()!.main)!.status).toBe('ESTABLISHED'); // via the repaired candidate, never refuted
    expect(r.calls.filter((t) => t.startsWith('PROOF_REPAIR'))).toHaveLength(1);
    expect(refs.routes(r.rec.refs()!.main).filter((x) => JSON.parse(x.payload_json).localRepairOf).map((x) => x.status)).toEqual(['FAILED']);
    expect(r.store.all("SELECT 1 FROM actions WHERE research_id = ? AND name = 'SYMPY'", r.id).length).toBeGreaterThan(0);
  });

  it('S-8 closed (Phase 4a firewall): a repaired candidate that reuses a refuted lemma is sent back to repair, never accepted', async () => {
    let reviews = 0;
    const falseLemma = { ...revise, issues: [{ ...revise.issues[0]!, category: 'counterexample', description: 'L1 fails for n = 0' }] };
    const r = await run((node, slot, call, prompt) => {
      if (node === 'ADVERSARIAL_REVIEW') return ++reviews === 1 ? falseLemma : pass; // the referee would pass it…
      if (node === 'LEMMA_PROVING') return attempt({ strategy: 'counterexample-search', status: 'disproved', proof: '', counterexample: 'n = 0', computations: [{ purpose: 'check', sympy: 'print("COUNTEREXAMPLE_CONFIRMED")' }] });
      if (node === 'PROOF_REPAIR') return proof({ proofLatex: `Same lemma again ${call}.` }); // reuses the refuted L1
      return defaultRouter(node, slot, call, prompt);
    }, { maxRepairAttempts: 2 });
    expect(r.state).not.toBe('WAITING_FOR_HUMAN'); // …but the firewall does not let the run claim the theorem
    expect(r.rec.g.node(r.rec.refs()!.main)!.status).toBe('OPEN');
    const blocked = r.store.all<{ payload_json: string }>("SELECT payload_json FROM events WHERE research_id = ? AND type = 'firewall.blocked'", r.id).map((e) => JSON.parse(e.payload_json));
    expect(blocked.length).toBeGreaterThan(0);
    expect(blocked[0].issues[0]).toMatchObject({ category: 'counterexample', location: 'L1' });
    expect(r.store.all<{ verdict: string }>("SELECT verdict FROM reviews WHERE research_id = ? AND kind = 'adversarial'", r.id).slice(1).every((x) => x.verdict !== 'PASS')).toBe(true);
    expect(r.calls.filter((t) => t.startsWith('MANUSCRIPT_GENERATION'))).toHaveLength(0);
  });

  it('a counterexample search that finds nothing is recorded as an experiment (not evidence) and proving continues', async () => {
    let reviews = 0;
    const suspicious = { ...revise, issues: [{ ...revise.issues[0]!, description: 'L1 may not hold at the boundary' }] };
    const router: Router = (node, slot, call, prompt) => {
      if (node === 'ADVERSARIAL_REVIEW') return ++reviews === 1 ? suspicious : pass;
      if (node === 'LEMMA_PROVING') return /Search for a counterexample/.test(prompt) ? attempt({ status: 'no-counterexample', proof: '', notes: 'checked n ≤ 200', computations: [{ purpose: 'scan', sympy: 'print("none")' }] }) : attempt();
      if (node === 'LEMMA_REVIEW') return pass;
      return defaultRouter(node, slot, call, prompt);
    };
    const r = await run(router);
    expect(r.state).toBe('WAITING_FOR_HUMAN');
    const ex = r.rec.g.nodes().find((n) => n.kind === 'Experiment')!;
    expect(ex.level).toBe('NONE');
    expect(JSON.parse(ex.payload_json).note).toMatch(/searched cases only/);
  });

  it('after maxLemmaAttempts failures it falls back to the full repair and does not offer the local repair again', async () => {
    let reviews = 0;
    const router: Router = (node, slot, call, prompt) => {
      if (node === 'ADVERSARIAL_REVIEW') return ++reviews === 1 ? revise : pass;
      if (node === 'LEMMA_PROVING') return attempt({ status: 'stuck', proof: '', notes: 'no idea' });
      if (node === 'PROOF_REPAIR') return proof({ proofLatex: 'Repaired.' });
      return defaultRouter(node, slot, call, prompt);
    };
    const r = await run(router, { maxLemmaAttempts: 2 });
    expect(r.state).toBe('WAITING_FOR_HUMAN');
    expect(r.calls.filter((t) => t.startsWith('LEMMA_PROVING'))).toHaveLength(2);
    expect(r.calls.filter((t) => t.startsWith('PROOF_REPAIR'))).toHaveLength(1);
    const ev = r.store.all<{ payload_json: string }>("SELECT payload_json FROM events WHERE research_id = ? AND type = 'scheduler.decision'", r.id).map((e) => JSON.parse(e.payload_json));
    expect(ev[0].chosen.kind).toBe('PROVE_PREMISE');
    expect(ev[1].considered.map((a: { kind: string }) => a.kind)).not.toContain('PROVE_PREMISE');
  });

  it('an objection outside the lemmas is not local: the candidate is repaired as in v1', async () => {
    let reviews = 0;
    const global = { ...revise, issues: [{ ...revise.issues[0]!, location: 'overall structure', description: 'the induction hypothesis is used for n+2' }] };
    const r = await run((node, slot, call, prompt) => (node === 'ADVERSARIAL_REVIEW' ? (++reviews === 1 ? global : pass) : node === 'PROOF_REPAIR' ? proof({ proofLatex: 'Fixed.' }) : defaultRouter(node, slot, call, prompt)));
    expect(r.state).toBe('WAITING_FOR_HUMAN');
    expect(r.calls.filter((t) => t.startsWith('LEMMA_'))).toHaveLength(0);
    expect(r.calls.filter((t) => t.startsWith('PROOF_REPAIR'))).toHaveLength(1);
  });

  it('v1-linear never does lemma-level work', async () => {
    let reviews = 0;
    const { engine, slots, mocks } = setup((node, slot, call, prompt) => (node === 'ADVERSARIAL_REVIEW' ? (++reviews === 1 ? revise : pass) : node === 'PROOF_REPAIR' ? proof({ proofLatex: 'Fixed.' }) : defaultRouter(node, slot, call, prompt)));
    const id = engine.create(problem, { slots, solverStrategy: 'escalate' });
    expect(await engine.run(id)).toBe('WAITING_FOR_HUMAN');
    expect(tags(mocks).filter((t) => t.startsWith('LEMMA_'))).toHaveLength(0);
  });
});

describe('measured: context size of the repair phase', () => {
  it('local repair sends less context than a full repair + full re-review on the same objection', async () => {
    const measure = async (searchPolicy: 'v1-linear' | 'best-first') => {
      let reviews = 0;
      const router: Router = (node, slot, call, prompt) => {
        if (node === 'ADVERSARIAL_REVIEW') return ++reviews === 1 ? revise : pass;
        if (node === 'PROOF_REPAIR') return proof({ proofLatex: 'Repaired: L1 holds since (n+1)^2 - n^2 = 2n+1.' });
        if (node === 'LEMMA_PROVING') return attempt();
        if (node === 'LEMMA_REVIEW') return pass;
        return defaultRouter(node, slot, call, prompt);
      };
      const { engine, slots, store } = setup(router);
      const id = engine.create(problem, { slots, solverStrategy: 'escalate', searchPolicy });
      expect(await engine.run(id)).toBe('WAITING_FOR_HUMAN');
      const ev = store.all<{ node: string; payload_json: string }>("SELECT node, payload_json FROM events WHERE research_id = ? AND type = 'node.started' ORDER BY seq", id).map((e) => ({ node: e.node, t: JSON.parse(e.payload_json).contextTokens as number }));
      const firstReview = ev.findIndex((e) => e.node === 'ADVERSARIAL_REVIEW');
      const repairPhase = ev.slice(firstReview + 1).filter((e) => ['PROOF_REPAIR', 'ADVERSARIAL_REVIEW', 'LEMMA_PROVING', 'LEMMA_REVIEW'].includes(e.node));
      return { calls: repairPhase.length, tokens: repairPhase.reduce((n, e) => n + e.t, 0) };
    };
    const v1 = await measure('v1-linear'); const local = await measure('best-first');
    expect(local.calls).toBe(v1.calls); // 2 calls each: repair + review vs lemma proof + lemma review
    expect(local.tokens).toBeLessThan(v1.tokens);
    process.env.MATHLAB_MEASURE_OUT && (await import('node:fs')).writeFileSync(process.env.MATHLAB_MEASURE_OUT, JSON.stringify({ v1, local }));
  });
});
