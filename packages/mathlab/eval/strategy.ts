/**
 * `mathlab strategy …` — the release process of research strategies (Phase 5b) on top of the eval harness.
 *   list | propose | evaluate <id> [--real --max-calls N --yes] [--dev S] [--validation S] | approve <id> --by NAME | rollback --by NAME
 * Evaluation runs config C on the dev and validation splits (never the held-out test split) for production and
 * candidate with the same problems and per-run hard budget, plus the verifier trust suite. Mock evaluations exercise
 * the process only and can never be approved.
 */
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BudgetGuard, BudgetedProvider, loadBank, runEval, suiteProblems, type EvalContext, type EvalOptions } from './lib.ts';
import { MOCK_SLOTS, mockRegistry, offlineSearch } from './mock.ts';
import { runTrustSuite } from './trust.ts';
import { mcnemarExact } from './stats.ts';
import { ProviderRegistry, loadSettings } from '../src/providers/registry.ts';
import { approve, evaluateCandidate, loadRegistry, proposeCandidates, recordCandidate, rollback, saveRegistry, StrategyError, type StrategyParams } from '../src/evolution/release.ts';
import { mathlabHome } from '../src/util/system.ts';

export function makeRunner(o: { real: boolean; maxCallsPerRun: number }) {
  return async (params: StrategyParams, suite: string) => {
    const problems = suiteProblems(loadBank(), suite); // no allowHeldOut: the test split is refused here
    process.env.MATHLAB_EVAL = '1';
    if (!o.real) { process.env.MATHLAB_TEST = '1'; process.env.MATHLAB_SKIP_PDF = '1'; }
    const guard = new BudgetGuard({ maxCalls: o.maxCallsPerRun, maxMinutes: 120 });
    const registry = o.real ? new ProviderRegistry(loadSettings()) : mockRegistry(problems);
    for (const p of registry.list()) if ((await p.discover_capabilities()).billing !== 'manual') registry.register(new BudgetedProvider(p, guard));
    const ctx: EvalContext = { registry, slots: o.real ? loadSettings().defaultSlots : MOCK_SLOTS, guard, home: mkdtempSync(join(tmpdir(), 'mathlab-strategy-')) };
    const opts: EvalOptions = { config: 'C', suite, mock: !o.real, budget: { maxCalls: o.maxCallsPerRun, maxMinutes: 120 }, leanAttempts: 3, solvers: 99, solverStrategy: params.solverStrategy ?? 'escalate', finalReviewers: ['final:claude'], searchPolicy: params.searchPolicy, strategy: params, maxCallsPerProblem: 40, ablations: { literature: true, adversarialReview: true }, outDir: join(mathlabHome(), 'eval', 'strategies') };
    const run = await runEval(ctx, problems, opts, o.real ? {} : { search: offlineSearch, verifyCitations: async () => [] });
    return { ...run, mock: !o.real };
  };
}

export async function strategyMain(args: string[], log: (s: string) => void = console.log): Promise<number> {
  const [cmd, ...rest] = args;
  const flag = (k: string) => { const i = rest.indexOf(`--${k}`); return i >= 0 ? rest[i + 1] : undefined; };
  let reg = loadRegistry();
  try {
    switch (cmd) {
      case 'list': for (const v of Object.values(reg.versions)) log(`${v.id === reg.production ? '*' : ' '} ${v.id.padEnd(16)} ${v.status.padEnd(18)} ${JSON.stringify(v.params)}`); return 0;
      case 'propose': { const c = proposeCandidates(reg); for (const v of c) reg = recordCandidate(reg, v); saveRegistry(reg); for (const v of c) log(`${v.id}  ${JSON.stringify(v.params)}`); log(`${c.length} candidate(s) recorded. Evaluate one with: mathlab strategy evaluate <id>`); return 0; }
      case 'evaluate': {
        const id = rest[0]; if (!id) { log('usage: strategy evaluate <id> [--real --max-calls N --yes]'); return 2; }
        const real = rest.includes('--real'); const maxCalls = Number(flag('max-calls') ?? (real ? NaN : 400));
        if (real && (!Number.isFinite(maxCalls) || !rest.includes('--yes'))) { log('Refusing: a real evaluation needs --max-calls N (per run; 4 runs) and --yes.'); return 2; }
        const ev = await evaluateCandidate(reg, id, { run: makeRunner({ real, maxCallsPerRun: maxCalls }), trust: async () => runTrustSuite(), mcnemar: mcnemarExact, devSuite: flag('dev') ?? 'dev', validationSuite: flag('validation') ?? 'validation' });
        reg = recordCandidate(reg, reg.versions[id]!, ev); saveRegistry(reg);
        const dir = join(mathlabHome(), 'eval', 'strategies'); mkdirSync(dir, { recursive: true });
        const f = join(dir, `${id}-${ev.at.replace(/[:.]/g, '-')}.md`); writeFileSync(f, ev.report);
        log(ev.report); log(`report: ${f}`); return 0;
      }
      case 'approve': { const id = rest[0]!; reg = approve(reg, id, flag('by') ?? ''); saveRegistry(reg); log(`${id} is now the production strategy (approved by ${flag('by')}). New studies use it; roll back with: mathlab strategy rollback --by NAME`); return 0; }
      case 'rollback': { reg = rollback(reg, flag('by') ?? 'user'); saveRegistry(reg); log(`production strategy is now ${reg.production}`); return 0; }
      default: log('usage: mathlab strategy list | propose | evaluate <id> [--real --max-calls N --yes] | approve <id> --by NAME | rollback --by NAME'); return 2;
    }
  } catch (e) { if (e instanceof StrategyError) { log(`error: ${e.message}`); return 2; } throw e; }
}
