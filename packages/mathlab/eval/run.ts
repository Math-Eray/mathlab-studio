/**
 * CLI: npm run mathlab:eval -- --config C --suite smoke [options]
 *
 *   --config A|B|C            A direct answer · B + Lean feedback loop · C full harness (default A)
 *   --suite NAME              smoke (default) · intro · medium · lean · full
 *   --mock | --real           mock models (default, offline, CI) or the real roster from Settings
 *   --max-calls N             HARD limit on model calls for the whole run (required with --real)
 *   --max-tokens N            hard token limit (checked before each call)
 *   --max-minutes N           hard wall-time limit (default 60)
 *   --yes                     confirm a real run after reading the estimate
 *   --slot SLOT               slot for A/B (default: first solver slot)
 *   --lean-attempts N         B: Lean attempts per problem (default 3)
 *   --solvers N               C: number of solver slots used (default: all solver slots of the roster)
 *   --solver-strategy S       C: escalate (default: Settings) | parallel
 *   --final-reviewers A,B     C: final-reviewer slots that must all pass (default: Settings; `triple` = original rule)
 *   --no-literature           C: ablation, skip literature research
 *   --no-adversarial-review   C: ablation, skip the adversarial referee
 *   --max-calls-per-problem N C: cap per problem (default 40)
 *   --out DIR                 output directory (default ~/.mathlab/eval)
 *   --compare latest|FILE     compare with an earlier results.json of the same suite/config
 */
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { BudgetGuard, BudgetedProvider, HeldOutError, estimateCalls, loadBank, pairedMarkdown, runEval, suiteProblems, writeRun, type EvalConfigName, type EvalContext, type EvalOptions, type RunResult } from './lib.ts';
import { runTrustSuite, trustMarkdown } from './trust.ts';
import { wilson } from './stats.ts';
import { MOCK_SLOTS, mockRegistry, offlineSearch } from './mock.ts';
import { ProviderRegistry, loadSettings, policyFrom } from '../src/providers/registry.ts';
import { mathlabHome } from '../src/util/system.ts';

export interface ParsedArgs { opts: EvalOptions; yes: boolean; real: boolean; explicitMaxCalls: boolean; repeats: number; finalTest: boolean }

export function parseArgs(argv: string[], defaults: { solverStrategy?: 'parallel' | 'escalate'; finalReviewers?: string[] } = {}): ParsedArgs {
  const flags = new Map<string, string | true>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (!a.startsWith('--')) throw new Error(`unexpected argument ${a}`);
    const [k, inline] = a.slice(2).split('=', 2) as [string, string | undefined];
    const takesValue = ['config', 'suite', 'max-calls', 'max-tokens', 'max-minutes', 'slot', 'lean-attempts', 'solvers', 'solver-strategy', 'final-reviewers', 'search-policy', 'repeats', 'max-calls-per-problem', 'out', 'compare'].includes(k);
    if (takesValue) { const v = inline ?? argv[++i]; if (v === undefined) throw new Error(`--${k} needs a value`); flags.set(k, v); } else flags.set(k, true);
  }
  const known = new Set(['config', 'suite', 'mock', 'real', 'max-calls', 'max-tokens', 'max-minutes', 'yes', 'slot', 'lean-attempts', 'solvers', 'solver-strategy', 'final-reviewers', 'search-policy', 'repeats', 'final-test', 'no-literature', 'no-adversarial-review', 'max-calls-per-problem', 'out', 'compare']);
  for (const k of flags.keys()) if (!known.has(k)) throw new Error(`unknown option --${k}`);
  const num = (k: string, d?: number): number | undefined => { const v = flags.get(k); if (v === undefined) return d; const n = Number(v); if (!Number.isFinite(n) || n <= 0) throw new Error(`--${k} must be a positive number`); return n; };
  const config = String(flags.get('config') ?? 'A').toUpperCase() as EvalConfigName;
  if (!['A', 'B', 'C'].includes(config)) throw new Error('--config must be A, B or C');
  if (flags.has('real') && flags.has('mock')) throw new Error('choose --mock or --real, not both');
  const real = flags.has('real');
  return {
    real, yes: flags.has('yes'), explicitMaxCalls: flags.has('max-calls'), repeats: num('repeats', 1)!, finalTest: flags.has('final-test'),
    opts: {
      config, suite: String(flags.get('suite') ?? 'smoke'), mock: !real,
      budget: { maxCalls: num('max-calls', real ? 1 : 200)!, maxTokens: num('max-tokens'), maxMinutes: num('max-minutes', 60) },
      slot: flags.has('slot') ? String(flags.get('slot')) : undefined,
      leanAttempts: num('lean-attempts', 3)!, solvers: num('solvers', 99)!, maxCallsPerProblem: num('max-calls-per-problem', 40)!,
      solverStrategy: (() => { const v = String(flags.get('solver-strategy') ?? defaults.solverStrategy ?? 'escalate'); if (v !== 'escalate' && v !== 'parallel') throw new Error('--solver-strategy must be escalate or parallel'); return v; })(),
      finalReviewers: (() => { const v = flags.get('final-reviewers'); if (v === undefined) return defaults.finalReviewers; return v === 'triple' ? undefined : String(v).split(',').map((x) => x.trim()).filter(Boolean); })(),
      searchPolicy: (() => { const v = String(flags.get('search-policy') ?? 'v1-linear'); if (v !== 'v1-linear' && v !== 'best-first') throw new Error('--search-policy must be v1-linear or best-first'); return v; })(),
      ablations: { literature: !flags.has('no-literature'), adversarialReview: !flags.has('no-adversarial-review') },
      // A relative --out is relative to where the user ran `npm run` (INIT_CWD), not the package directory.
      outDir: flags.has('out') ? resolve(process.env.INIT_CWD ?? process.cwd(), String(flags.get('out'))) : join(mathlabHome(), 'eval'),
      compareWith: flags.has('compare') ? String(flags.get('compare')) : undefined,
    },
  };
}

export async function main(argv: string[], log: (s: string) => void = console.log): Promise<number> {
  // `--paired A.json B.json`: compare two finished runs on the same problems (no model calls).
  if (argv[0] === '--paired') {
    if (argv.length !== 3) { log('usage: --paired <results A.json> <results B.json>'); return 2; }
    const [a, b] = [argv[1]!, argv[2]!].map((f) => JSON.parse(readFileSync(resolve(process.env.INIT_CWD ?? process.cwd(), f), 'utf8')) as RunResult);
    log(pairedMarkdown(a!, b!)); return 0;
  }
  // `--config T`: the verifier trust suite (labelled attack files; no model calls).
  const ci = argv.indexOf('--config');
  if ((ci >= 0 && /^t$/i.test(argv[ci + 1] ?? '')) || argv.some((x) => /^--config=t$/i.test(x))) {
    const oi = argv.indexOf('--out');
    const out = oi >= 0 ? resolve(process.env.INIT_CWD ?? process.cwd(), argv[oi + 1]!) : join(mathlabHome(), 'eval');
    const r = await runTrustSuite(); const dir = join(out, r.runId); mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'results.json'), JSON.stringify(r, null, 2)); writeFileSync(join(dir, 'summary.md'), trustMarkdown(r));
    log(trustMarkdown(r)); log(`results: ${join(dir, 'results.json')}`); return 0;
  }
  let parsed: ParsedArgs;
  // Real runs follow the policy in Settings; mock runs default to the same user preference (escalate, Claude only).
  const real0 = argv.includes('--real');
  const settingsPolicy = real0 ? policyFrom({}, loadSettings()) : { solverStrategy: 'escalate' as const, finalReviewers: ['final:claude'] };
  try { parsed = parseArgs(argv, settingsPolicy); } catch (e) { log(`error: ${(e as Error).message}`); return 2; }
  const { opts } = parsed;
  const bank = loadBank();
  let problems;
  try { problems = suiteProblems(bank, opts.suite, { allowHeldOut: parsed.finalTest }); } catch (e) { if (e instanceof HeldOutError) { log(`Refusing: ${e.message}`); return 2; } throw e; }
  if (parsed.finalTest) {
    // Every use of the held-out set is logged, so repeated peeking is visible.
    mkdirSync(join(mathlabHome(), 'eval'), { recursive: true });
    appendFileSync(join(mathlabHome(), 'eval', 'heldout-log.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), suite: opts.suite, config: opts.config, real: parsed.real, searchPolicy: opts.searchPolicy })}\n`);
    log(`HELD-OUT final evaluation of suite ${opts.suite}: logged in ${join(mathlabHome(), 'eval', 'heldout-log.jsonl')}. Do not tune anything on these results.`);
  }
  process.env.MATHLAB_EVAL = '1';

  if (parsed.real) {
    const estimate = estimateCalls(problems, opts);
    log(`Real run: config ${opts.config}, suite ${opts.suite} (${problems.length} problems). Upper estimate: ${estimate} model calls on your subscription roster (Settings → Models).`);
    if (!parsed.explicitMaxCalls) { log('Refusing: a real run needs an explicit hard limit, e.g. --max-calls 10.'); return 2; }
    if (!parsed.yes) { log(`Hard limit: ${opts.budget.maxCalls} calls. Nothing was called. Re-run with --yes to start.`); return 2; }
    if (process.env.MATHLAB_TEST === '1') { log('Refusing: MATHLAB_TEST=1 is set; a real run must not run in test mode.'); return 2; }
  } else {
    process.env.MATHLAB_TEST = '1'; // mock models are test-only; mock output is labelled everywhere
    process.env.MATHLAB_SKIP_PDF = '1';
  }

  const runs: RunResult[] = [];
  for (let rep = 1; rep <= parsed.repeats; rep++) {
  const guard = new BudgetGuard(opts.budget);
  const registry = parsed.real ? new ProviderRegistry(loadSettings()) : mockRegistry(problems);
  // Every model provider goes through the hard budget. Manual handoff/email providers are run by the user
  // (no model quota is spent by MathLab) and keep their own class, which the engine needs for handoffs.
  for (const p of registry.list()) if ((await p.discover_capabilities()).billing !== 'manual') registry.register(new BudgetedProvider(p, guard));
  const slots = parsed.real ? loadSettings().defaultSlots : MOCK_SLOTS;
  const home = mkdtempSync(join(tmpdir(), `mathlab-eval-${opts.config}-`));
  const ctx: EvalContext = { registry, slots, guard, home };
  const run0 = await runEval(ctx, problems, opts, parsed.real ? {} : { search: offlineSearch, verifyCitations: async () => [] });
  const run: RunResult = { ...run0, heldOut: parsed.finalTest, runId: parsed.repeats > 1 ? `${run0.runId}-r${rep}` : run0.runId };
  runs.push(run);
  const { dir, previous } = writeRun(opts.outDir, run, opts.compareWith as string | 'latest' | undefined);
  const t = run.totals;
  log(`${run.mock ? '[MOCK] ' : ''}config ${run.config} · suite ${run.suite}: passed ${t.passed}/${t.passed + t.failed}${t.undecided ? `, undecided ${t.undecided}` : ''}${t.notRun ? `, not run ${t.notRun}` : ''} · ${t.calls} calls · ${t.tokens} tokens · ${(t.durationMs / 1000).toFixed(1)} s${run.budgetStop ? ` · STOPPED BY BUDGET (${run.budgetStop})` : ''}`);
  log(`results: ${join(dir, 'results.json')}\nsummary: ${join(dir, 'summary.md')}${previous ? `\ncompared with: ${previous}` : ''}`);
  }
  if (runs.length > 1) {
    // Repeated trials: per-run strict solve rates and the pooled rate over problems × repeats.
    const all = runs.flatMap((r) => r.results);
    const pooled = wilson(all.filter((r) => r.pass === true).length, all.length);
    const agg = { format: 'mathlab-eval-repeats/v1', runs: runs.map((r) => ({ runId: r.runId, strict: r.metrics?.strictSolveRate })), pooledStrictSolveRate: pooled, perProblemPassCounts: Object.fromEntries(runs[0]!.results.map((x) => [x.id, runs.filter((r) => r.results.find((y) => y.id === x.id)?.pass === true).length])) };
    const f = join(opts.outDir, `${runs[0]!.runId.replace(/-r1$/, '')}-repeats.json`); writeFileSync(f, JSON.stringify(agg, null, 2));
    log(`${runs.length} repeats: pooled strict solve rate ${pooled.rate === null ? '—' : `${(100 * pooled.rate).toFixed(1)}%`} (95% CI ${pooled.ci95 ? pooled.ci95.map((x) => `${(100 * x).toFixed(1)}%`).join('–') : '—'}) → ${f}`);
  }
  return 0;
}

if (process.argv[1] && /eval[\\/]run\.ts$/.test(process.argv[1])) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { console.error(e); process.exitCode = 1; });
}
