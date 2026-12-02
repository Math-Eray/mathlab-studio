/** Task B — evaluation harness: problem bank, answer matching, hard budget, configs A/B/C in mock mode, ablations, output + comparison. */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { answersMatch, BudgetExhausted, BudgetGuard, BudgetedProvider, loadBank, runEval, suiteProblems, textContainsAnswer, type EvalOptions, type RunResult } from '../eval/lib.ts';
import { main, parseArgs } from '../eval/run.ts';
import { MOCK_SLOTS, mockRegistry, offlineSearch } from '../eval/mock.ts';
import { setup, defaultRouter } from './testkit.ts';

const out = () => mkdtempSync(join(tmpdir(), 'eval-out-'));
const latest = (dir: string): RunResult => { const d = readdirSync(dir).sort().pop()!; return JSON.parse(readFileSync(join(dir, d, 'results.json'), 'utf8')); };
const quiet = () => {};
afterEach(() => { delete process.env.MATHLAB_EVAL; });

describe('problem bank', () => {
  const bank = loadBank(new URL('../eval/problems.json', import.meta.url).pathname); // MathLab's own bank (datasets are tested in arena.test.ts)
  it('has 15 problems: 5 intro, 5 medium, 5 with Lean statements; suites are consistent', () => {
    expect(bank.problems).toHaveLength(15);
    for (const d of ['intro', 'medium', 'lean']) expect(bank.problems.filter((p) => p.difficulty === d)).toHaveLength(5);
    for (const p of bank.problems.filter((x) => x.difficulty === 'lean')) { expect(p.leanStatement).toMatch(/^theorem mathlab_main/); expect(p.reference.leanProof?.startsWith(p.leanStatement!)).toBe(true); }
    for (const p of bank.problems) if (p.acceptance.kind === 'answer') expect(answersMatch(p.acceptance.answer, p.reference.answer!, p.acceptance.match)).toBe(true);
    expect(suiteProblems(bank, 'smoke').map((p) => p.id)).toEqual(['intro-01', 'med-02', 'lean-01']);
    expect(() => suiteProblems(bank, 'nope')).toThrow(/unknown suite/);
  });
  it('matches answers leniently in form, strictly in value', () => {
    expect(answersMatch('5050', '$\\boxed{5050}$', 'integer')).toBe(true);
    expect(answersMatch('23', 'n = 23.', 'integer')).toBe(true);
    expect(answersMatch('23', '23.5', 'integer')).toBe(false);
    expect(answersMatch('{1,2}', '{2, 1}', 'set')).toBe(true);
    expect(textContainsAnswer('the value 2000 follows', '2000')).toBe(true);
    expect(textContainsAnswer('the value 20001 follows', '2000')).toBe(false);
  });
});

describe('hard budget', () => {
  it('refuses a call before it starts once calls + in-flight reach the limit, and stays exhausted', () => {
    const g = new BudgetGuard({ maxCalls: 2 });
    g.reserve(); g.reserve(); // two in flight
    expect(() => g.reserve()).toThrow(BudgetExhausted);
    g.settle(5, 0); g.settle(5, 0);
    expect(g.exhausted).toBe(true);
    expect(() => g.reserve()).toThrow(/hard limit/);
    const t = new BudgetGuard({ maxCalls: 10, maxTokens: 8 }); t.reserve(); t.settle(9, 0);
    expect(() => t.reserve()).toThrow(/tokens/);
  });

  it('stops the run at the limit: the inner provider is never called beyond it and later problems are not run', async () => {
    const dir = out();
    expect(await main(['--config', 'A', '--suite', 'full', '--max-calls', '3', '--out', dir], quiet)).toBe(0);
    const r = latest(dir);
    expect(r.totals.calls).toBe(3);
    expect(r.budgetStop).toMatch(/model calls 3\/3/);
    expect(r.results.filter((x) => x.status === 'NOT_RUN_BUDGET')).toHaveLength(12);
    expect(readFileSync(join(dir, r.runId, 'summary.md'), 'utf8')).toMatch(/Stopped by the hard budget/);
  });

  it('wrapped providers count every started call, including failed ones', async () => {
    process.env.MATHLAB_EVAL = '1';
    const problems = suiteProblems(loadBank(), 'smoke');
    const reg = mockRegistry(problems);
    const g = new BudgetGuard({ maxCalls: 1 });
    const p = new BudgetedProvider(reg.get('mock-gpt'), g);
    await expect(p.execute({ system: '', prompt: 'unknown', tag: 'EVAL_DIRECT' })).rejects.toThrow(/unknown problem/);
    await expect(p.execute({ system: '', prompt: problems[0]!.statement, tag: 'EVAL_DIRECT' })).rejects.toThrow(BudgetExhausted);
    expect(g.calls).toBe(1);
  });
});

describe('real runs are opt-in', () => {
  it('a real run needs an explicit --max-calls and --yes, and never runs in test mode', async () => {
    const lines: string[] = []; const log = (s: string) => lines.push(s);
    expect(await main(['--real', '--config', 'C', '--suite', 'smoke'], log)).toBe(2);
    expect(lines.join('\n')).toMatch(/Upper estimate: 120 model calls[\s\S]*explicit hard limit/);
    expect(await main(['--real', '--max-calls', '5'], log)).toBe(2);
    expect(lines.join('\n')).toMatch(/Re-run with --yes/);
    expect(await main(['--real', '--max-calls', '5', '--yes'], log)).toBe(2); // MATHLAB_TEST=1 in this process
    expect(parseArgs([]).opts.mock).toBe(true); // default is mock
    expect(() => parseArgs(['--max-calls', '0'])).toThrow(/positive/);
    expect(() => parseArgs(['--bogus'])).toThrow(/unknown option/);
  });
});

describe('configurations A/B/C (mock models)', () => {
  let prevLean: string | undefined;
  beforeAll(() => {
    const d = mkdtempSync(join(tmpdir(), 'fake-lean-'));
    const bin = join(d, 'lean');
    writeFileSync(bin, '#!/bin/sh\nif [ "$1" = "--version" ]; then echo "Lean (version 4.36.0, fake, Release)"; exit 0; fi\nfor f; do :; done\necho "\'mathlab_main\' depends on axioms: [propext]"\n');
    chmodSync(bin, 0o755);
    prevLean = process.env.MATHLAB_LEAN_BIN; process.env.MATHLAB_LEAN_BIN = bin;
  });
  afterAll(() => { if (prevLean === undefined) delete process.env.MATHLAB_LEAN_BIN; else process.env.MATHLAB_LEAN_BIN = prevLean; });

  it('A vs B: the Lean feedback loop recovers proofs that fail on the first attempt', async () => {
    const dir = out();
    await main(['--config', 'A', '--suite', 'lean', '--out', dir], quiet);
    const a = latest(dir);
    expect(a.totals).toMatchObject({ passed: 3, failed: 2, calls: 5 });
    await main(['--config', 'B', '--suite', 'lean', '--out', dir, '--compare', 'latest'], quiet);
    const b = JSON.parse(readFileSync(join(dir, readdirSync(dir).sort().find((x) => x.includes('-B-'))!, 'results.json'), 'utf8')) as RunResult;
    expect(b.totals).toMatchObject({ passed: 5, failed: 0, calls: 7 });
    expect(b.results.find((r) => r.id === 'lean-02')!.leanAttempts).toBe(2);
  });

  it('answers: A passes the intro/medium problems the mock gets right and fails the others', async () => {
    const dir = out();
    await main(['--config', 'A', '--suite', 'medium', '--out', dir], quiet);
    const r = latest(dir);
    expect(r.results.map((x) => x.pass)).toEqual([true, true, true, false, false]);
    expect(r.results[3]!.status).toBe('ANSWER_MISMATCH');
  });

  it('C runs the full harness; ablations and the solver count change what is called', async () => {
    const problems = suiteProblems(loadBank(), 'smoke');
    const run = async (o: Partial<EvalOptions>) => {
      process.env.MATHLAB_EVAL = '1';
      const reg = mockRegistry(problems);
      const guard = new BudgetGuard({ maxCalls: 500 });
      for (const p of reg.list()) if ((await p.discover_capabilities()).is_mock) reg.register(new BudgetedProvider(p, guard));
      const opts: EvalOptions = { config: 'C', suite: 'smoke', mock: true, budget: { maxCalls: 500 }, leanAttempts: 3, solvers: 1, solverStrategy: 'parallel', maxCallsPerProblem: 40, ablations: { literature: true, adversarialReview: true }, outDir: out(), ...o };
      return runEval({ registry: reg, slots: MOCK_SLOTS, guard, home: mkdtempSync(join(tmpdir(), 'evalC-')) }, problems, opts, { search: offlineSearch, verifyCitations: async () => [] });
    };
    const full = await run({});
    expect(full.results.map((r) => [r.id, r.pass, r.status])).toEqual([['intro-01', true, 'ANSWER_MATCH_REVIEWED'], ['med-02', true, 'ANSWER_MATCH_REVIEWED'], ['lean-01', true, 'LEAN_PASSED']]);
    const noReview = await run({ ablations: { literature: true, adversarialReview: false } });
    expect(noReview.totals.calls).toBe(full.totals.calls - 3); // one referee call per problem
    const twoSolvers = await run({ solvers: 2 });
    expect(twoSolvers.totals.calls).toBe(full.totals.calls + 3); // one extra solver call per problem
    expect(full.totals.humanInterventions).toBe(0);
  });

  it('C refuses a --final-reviewers value that names no final-reviewer slot, instead of reporting failures', async () => {
    const dir = out();
    await expect(main(['--config', 'C', '--suite', 'smoke', '--final-reviewers', 'claude', '--out', dir], quiet)).rejects.toThrow(/unknown slot\(s\) claude/);
  });

  it('writes results.json and a one-page summary, and compares with the previous run of the same suite/config', async () => {
    const dir = out();
    await main(['--config', 'A', '--suite', 'smoke', '--out', dir], quiet);
    await main(['--config', 'A', '--suite', 'smoke', '--out', dir, '--compare', 'latest'], quiet);
    const runs = readdirSync(dir).sort();
    expect(runs).toHaveLength(2);
    for (const d of runs) { expect(existsSync(join(dir, d, 'results.json'))).toBe(true); expect(existsSync(join(dir, d, 'summary.md'))).toBe(true); }
    const md = readFileSync(join(dir, runs[1]!, 'summary.md'), 'utf8');
    expect(md).toMatch(/MOCK models/);
    expect(md).toMatch(/## Compared with/);
    expect(md).toMatch(/\| problem \| difficulty \| pass \| status \| calls \| tokens \| time \| human \|/);
  });
});

describe('ablation switches cannot be used outside the evaluation harness', () => {
  it('a normal research ignores ablations (MATHLAB_EVAL unset): the referee is still called', async () => {
    delete process.env.MATHLAB_EVAL;
    const { engine, slots, mocks } = setup(defaultRouter);
    const id = engine.create({ title: 't', statement: 'Prove that for every integer $n \\ge 1$, $\\sum_{k=1}^{n} (2k-1) = n^2$.' }, { slots, ablations: { literature: false, adversarialReview: false } });
    await engine.run(id);
    expect(Object.values(mocks).flatMap((m) => m.calls).filter((c) => c.tag?.startsWith('ADVERSARIAL_REVIEW')).length).toBeGreaterThan(0);
    expect(engine.ablations(id)).toEqual({ literature: true, adversarialReview: true });
  });
});
