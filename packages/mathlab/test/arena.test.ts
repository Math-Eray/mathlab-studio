/** Phase 5 — Benchmark Arena (datasets, splits, held-out lock, metrics, statistics, trust suite) and the strategy
 *  release process. */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { wilson, mcnemarExact, bootstrapDiff } from '../eval/stats.ts';
import { loadBank, suiteProblems, HeldOutError, assembleLeanFile, needsMathlib, computeMetrics, comparePaired, type RunResult, type ProblemResult } from '../eval/lib.ts';
import { runTrustSuite } from '../eval/trust.ts';
import { main } from '../eval/run.ts';
import { strategyMain, makeRunner } from '../eval/strategy.ts';
import { validateParams, proposeCandidates, evaluateCandidate, loadRegistry, recordCandidate, approve, rollback, saveRegistry, productionParams, StrategyError, type RunLike } from '../src/evolution/release.ts';
import { policyFrom, loadSettings } from '../src/providers/registry.ts';
import { tempHome } from './testkit.ts';

const quiet = () => {};
const R = (id: string, pass: boolean | null, extra: Partial<ProblemResult> = {}): ProblemResult => ({ id, difficulty: 'intro', kind: 'answer', pass, status: pass === null ? 'LEAN_UNAVAILABLE' : pass ? 'ANSWER_MATCH' : 'ANSWER_MISMATCH', detail: '', calls: 1, tokens: 10, costUsd: 0, durationMs: 100, humanInterventions: 0, ...extra });

describe('statistics', () => {
  it('Wilson interval, exact McNemar and the paired bootstrap', () => {
    expect(wilson(0, 10).ci95).toEqual([0, 0.2775]);
    expect(wilson(5, 10)).toMatchObject({ rate: 0.5, ci95: [0.2366, 0.7634] });
    expect(wilson(0, 0).rate).toBeNull();
    expect(mcnemarExact(0, 6)).toBeCloseTo(0.03125, 6);
    expect(mcnemarExact(3, 3)).toBe(1);
    expect(bootstrapDiff([1, 0, 1, 0], [1, 0, 1, 0])).toEqual({ diff: 0, ci95: [0, 0] });
    const b = bootstrapDiff([0, 0, 0, 0, 0, 0, 0, 0], [1, 1, 1, 1, 1, 1, 0, 0]);
    expect(b.diff).toBe(0.75); expect(b.ci95[0]).toBeGreaterThan(0);
    expect(bootstrapDiff([0, 1, 0, 1], [1, 1, 0, 0], 500, 7)).toEqual(bootstrapDiff([0, 1, 0, 1], [1, 1, 0, 0], 500, 7)); // seeded
  });
});

describe('datasets and splits', () => {
  const bank = loadBank();
  it('includes the miniF2F Lean 4 port with provenance, licence and a deterministic dev/validation/test split', () => {
    const mini = bank.problems.filter((p) => p.source?.dataset === 'miniF2F-lean4');
    expect(mini).toHaveLength(488);
    expect(mini.filter((p) => p.split === 'test')).toHaveLength(244);
    expect(mini.filter((p) => p.split === 'test').every((p) => p.source!.upstreamSplit === 'test')).toBe(true);
    expect(new Set(mini.filter((p) => p.split !== 'test').map((p) => p.source!.upstreamSplit))).toEqual(new Set(['valid']));
    const raw = JSON.parse(readFileSync(new URL('../eval/datasets/minif2f-lean4.json', import.meta.url), 'utf8'));
    expect(raw.provenance).toMatchObject({ repository: 'https://github.com/yangky11/miniF2F-lean4', commit: '5746b7d6c47855ce1294bed87329618ff7f1bc31' });
    expect(readFileSync(new URL('../eval/datasets/minif2f-lean4.LICENSE', import.meta.url), 'utf8')).toMatch(/MIT License/);
    for (const p of mini.slice(0, 20)) { expect(p.leanStatement).toMatch(/^theorem mathlab_main/); expect(needsMathlib(p)).toBe(true); }
  });
  it('held-out test problems are refused unless a final evaluation asks for them', () => {
    expect(() => suiteProblems(bank, 'minif2f-test')).toThrow(HeldOutError);
    expect(suiteProblems(bank, 'minif2f-test', { allowHeldOut: true })).toHaveLength(244);
    expect(suiteProblems(bank, 'minif2f-dev').every((p) => p.split === 'dev')).toBe(true);
    const dev = new Set(bank.suites['minif2f-dev']); expect(bank.suites['minif2f-validation']!.some((id) => dev.has(id))).toBe(false);
    expect(suiteProblems(bank, 'dev').every((p) => p.split === 'dev')).toBe(true);
  });
  it('the checked Lean file is the problem preamble plus the model proof without its own imports/opens', () => {
    const p = suiteProblems(bank, 'minif2f-dev')[0]!;
    const f = assembleLeanFile(p, `import Mathlib\nimport Evil\nopen Foo\n${p.leanStatement} := by norm_num`);
    expect(f.startsWith(p.leanPreamble!)).toBe(true);
    expect(f).not.toContain('import Evil'); expect(f).not.toContain('open Foo');
    expect(f).toContain(`${p.leanStatement} := by norm_num`);
  });
});

describe('metrics and comparison', () => {
  it('strict solve rate counts not-run, undecided, budget-stopped and errors as unsolved', () => {
    const m = computeMetrics([R('a', true), R('b', false), R('c', null), R('d', null, { status: 'NOT_RUN_BUDGET', calls: 0 }), R('e', false, { status: 'ERROR' })]);
    expect(m.strictSolveRate).toMatchObject({ k: 1, n: 5, rate: 0.2 });
    expect(m.decidedSolveRate).toMatchObject({ k: 1, n: 3 });
    expect(m.notSolved).toEqual({ failed: 1, undecided: 1, notRun: 1, budgetStopped: 0, errors: 1 });
    expect(m.callsPerVerified).toBe(4); expect(m.timeToFirstVerifiedMs).toBe(100);
  });
  it('paired comparison on the same problems', () => {
    const run = (passes: boolean[]): RunResult => ({ format: 'mathlab-eval-results/v1', runId: 'x', createdAt: '', config: 'C', suite: 's', mock: true, options: {} as never, problemBankHash: 'h', budgetStop: null, totals: {} as never, results: passes.map((p, i) => R(`p${i}`, p)) });
    const c = comparePaired(run([true, true, false, false, false, false, false, false]), run([true, false, true, true, true, true, true, true]));
    expect(c).toMatchObject({ n: 8, both: 1, onlyA: 1, onlyB: 6, neither: 0, sameProblems: true });
    expect(c.mcnemarP).toBeCloseTo(0.125, 3);
    expect(c.diff).toBe(0.625);
  });
});

describe('verifier trust suite', () => {
  it('no attack is accepted by the static guard; a verifier that accepts everything is caught', async () => {
    const r = await runTrustSuite();
    expect(r.falseAcceptance.k).toBe(0);
    expect(r.falseAcceptance.n).toBeGreaterThanOrEqual(22);
    const lax = await runTrustSuite({ verify: async () => ({ ok: true, stage: 'passed', guardIssues: [], statementLocked: true, compileOutput: '', axioms: [], untrustedAxioms: [], toolchain: '', leanVersion: '', isolation: 'none', fileHash: '', statementHash: '', theoremName: 'mathlab_main', durationMs: 0 }) });
    expect(lax.falseAcceptance.rate).toBe(1);
  });
});

describe('eval CLI', () => {
  it('refuses the held-out split without --final-test, logs every final evaluation, aggregates repeats, compares runs', async () => {
    const home = tempHome(); const out = mkdtempSync(join(tmpdir(), 'arena-'));
    const lines: string[] = []; const log = (s: string) => lines.push(s);
    expect(await main(['--config', 'A', '--suite', 'minif2f-test', '--out', out], log)).toBe(2);
    expect(lines.join('\n')).toMatch(/held-out test problem/);
    expect(await main(['--config', 'A', '--suite', 'minif2f-test', '--final-test', '--max-calls', '1', '--out', out], quiet)).toBe(0);
    expect(readFileSync(join(home, 'eval', 'heldout-log.jsonl'), 'utf8')).toMatch(/"suite":"minif2f-test"/);
    expect(await main(['--config', 'A', '--suite', 'smoke', '--repeats', '2', '--out', out], log)).toBe(0);
    const rep = readdirSync(out).find((f) => f.endsWith('-repeats.json'))!;
    expect(JSON.parse(readFileSync(join(out, rep), 'utf8')).runs).toHaveLength(2);
    const runs = readdirSync(out).filter((d) => /-r[12]$/.test(d)).sort();
    const res: string[] = [];
    expect(await main(['--paired', join(out, runs[0]!, 'results.json'), join(out, runs[1]!, 'results.json')], (s) => res.push(s))).toBe(0);
    expect(res.join('\n')).toMatch(/McNemar exact p \| 1/);
    expect(readFileSync(join(out, runs[0]!, 'summary.md'), 'utf8')).toMatch(/strict solve rate/);
  }, 120_000);
});

describe('strategy release process', () => {
  const stub = (passes: Record<string, Record<string, boolean[]>>, calls: Record<string, number> = {}, mock = false) => async (params: Record<string, unknown>, suite: string): Promise<RunLike & { mock: boolean }> => {
    const key = JSON.stringify(params); const p = passes[key]?.[suite] ?? passes.default![suite]!;
    return { runId: `${key}-${suite}`, problemBankHash: suite, mock, totals: { calls: calls[key] ?? 10, passed: p.filter(Boolean).length, problems: p.length }, results: p.map((x, i) => ({ id: `${suite}-${i}`, pass: x })) };
  };
  const deps = (run: ReturnType<typeof stub>, fa = 0) => ({ run, trust: async () => ({ falseAcceptance: { k: fa, n: 22 } }), mcnemar: mcnemarExact, devSuite: 'dev', validationSuite: 'validation' });

  it('only tunable parameters with allowed values; verifier, review policy and budgets are protected', () => {
    expect(() => validateParams({ trustedAxioms: [] })).toThrow(/protected/);
    expect(() => validateParams({ budget: { maxModelCalls: 1e9 } })).toThrow(/protected/);
    expect(() => validateParams({ finalReviewers: [] })).toThrow(/protected/);
    expect(() => validateParams({ temperature: 1 })).toThrow(/not a tunable/);
    expect(() => validateParams({ searchPolicy: 'yolo' })).toThrow(/not an allowed value/);
    expect(validateParams({ searchPolicy: 'best-first' })).toEqual({ searchPolicy: 'best-first' });
  });

  it('a candidate that solves more passes the gates, needs a person, becomes production, and can be rolled back', async () => {
    tempHome();
    let reg = loadRegistry();
    expect(reg.production).toBe('v0-defaults');
    const cands = proposeCandidates(reg);
    expect(cands.map((c) => c.params)).toContainEqual({ searchPolicy: 'best-first' });
    expect(cands.some((c) => JSON.stringify(c.params) === '{}')).toBe(false);
    const bf = cands.find((c) => c.params.searchPolicy === 'best-first')!;
    reg = recordCandidate(reg, bf);
    const run = stub({ default: { dev: [true, false], validation: [true, false, false] }, [JSON.stringify(bf.params)]: { dev: [true, true], validation: [true, true, false] } });
    const ev = await evaluateCandidate(reg, bf.id, deps(run));
    expect(ev.decision).toBe('awaiting-approval');
    expect(ev.validation.onlyCandidate).toEqual(['validation-1']);
    expect(ev.report).toMatch(/held-out test split was not used/);
    reg = recordCandidate(reg, bf, ev);
    expect(() => approve(reg, bf.id, '')).toThrow(/name of the person/);
    reg = approve(reg, bf.id, 'Ray Tian'); saveRegistry(reg);
    expect(loadRegistry().production).toBe(bf.id);
    expect(productionParams()).toEqual({ searchPolicy: 'best-first' });
    expect(policyFrom({}, loadSettings())).toMatchObject({ searchPolicy: 'best-first', solverStrategy: 'escalate' }); // new studies use it
    expect(policyFrom({}, loadSettings(), {})).not.toHaveProperty('searchPolicy');
    reg = rollback(loadRegistry(), 'Ray Tian'); saveRegistry(reg);
    expect(loadRegistry().production).toBe('v0-defaults');
    expect(() => rollback(loadRegistry(), 'x')).toThrow(/nothing to roll back/);
  });

  it('gates reject: a lost validation problem, a verifier false acceptance, higher cost without gain; mock results are never released', async () => {
    tempHome();
    let reg = loadRegistry(); const c = proposeCandidates(reg).find((x) => x.params.routingPolicy === 'calibrated')!; reg = recordCandidate(reg, c);
    const key = JSON.stringify(c.params);
    const lost = await evaluateCandidate(reg, c.id, deps(stub({ default: { dev: [true], validation: [true, true] }, [key]: { dev: [true], validation: [false, true] } })));
    expect(lost.decision).toBe('rejected'); expect(lost.gates.find((g) => /lost/.test(g.gate))!.ok).toBe(false);
    const fa = await evaluateCandidate(reg, c.id, deps(stub({ default: { dev: [true], validation: [false] }, [key]: { dev: [true], validation: [true] } }), 1));
    expect(fa.decision).toBe('rejected');
    const costly = await evaluateCandidate(reg, c.id, deps(stub({ default: { dev: [true], validation: [true] } }, { [key]: 20 })));
    expect(costly.decision).toBe('rejected');
    const mock = await evaluateCandidate(reg, c.id, deps(stub({ default: { dev: [true], validation: [false] }, [key]: { dev: [true], validation: [true] } }, {}, true)));
    expect(mock.decision).toBe('awaiting-approval');
    reg = recordCandidate(reg, c, mock);
    expect(() => approve(reg, c.id, 'Ray Tian')).toThrow(/MOCK/);
  });

  it('the evaluation runner can never see the held-out split; the CLI runs a mock evaluation end to end', async () => {
    tempHome();
    await expect(makeRunner({ real: false, maxCallsPerRun: 10 })({}, 'minif2f-test')).rejects.toThrow(HeldOutError);
    const lines: string[] = [];
    expect(await strategyMain(['propose'], (s) => lines.push(s))).toBe(0);
    const id = lines.find((l) => l.includes('"searchPolicy":"best-first"'))!.split(/\s+/)[0]!;
    const out: string[] = [];
    expect(await strategyMain(['evaluate', id], (s) => out.push(s))).toBe(0);
    expect(out.join('\n')).toMatch(/MOCK models: this exercises the release process only/);
    expect(await strategyMain(['approve', id, '--by', 'Ray Tian'], quiet)).toBe(2); // mock evaluation: refused
    expect(await strategyMain(['evaluate', id, '--real'], quiet)).toBe(2); // real needs --max-calls and --yes
    expect(existsSync(join(process.env.MATHLAB_HOME!, 'strategies.json'))).toBe(true);
  }, 300_000);
});
