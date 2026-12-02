/**
 * Research strategy versions and their release process (Directive §16) — MathLab 2.0 Phase 5b.
 *
 * A strategy is a small set of TUNABLE parameters (search policy, routing policy, solver strategy, formal alignment,
 * lemma attempts). Everything that decides what counts as verified — trusted axioms, verifier settings, review policy,
 * run mode and budget limits — is PROTECTED: a candidate that touches it is refused (an agent may not change its own
 * verifier, safety policy, permissions or budgets).
 *
 * Release process
 *  1. candidates are generated from the production strategy (one parameter changed at a time — simple first);
 *  2./3. screening on the dev split (production and candidate, same problems and budget);
 *  4. evaluation on the separate validation split (paired comparison);
 *  5. gates: correctness (verifier trust suite: no false acceptance; no validation problem lost), cost, improvement;
 *  6. a comparison report is written;
 *  7. a person approves (never automatic);
 *  8. the candidate becomes the new production version;
 *  9. rollback to the previous production version at any time.
 * The held-out test split can never be used here (suites are resolved without `allowHeldOut`).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ensureDir, mathlabHome } from '../util/system.ts';
import { nowIso, sha256 } from '../util/core.ts';

export const TUNABLE = {
  searchPolicy: ['v1-linear', 'best-first'],
  routingPolicy: ['static', 'rule-based', 'calibrated', 'thompson'],
  solverStrategy: ['escalate', 'parallel'],
  formalAlignment: ['ai-reverse', 'ai-single'],
  maxLemmaAttempts: [2, 3, 4],
} as const;
export const PROTECTED = ['trustedAxioms', 'budget', 'runMode', 'mode', 'finalReviewers', 'ablations', 'slots', 'requireHumanApproval', 'independentFormalization'] as const;
export type StrategyParams = { [K in keyof typeof TUNABLE]?: (typeof TUNABLE)[K][number] };

export interface StrategyVersion { id: string; params: StrategyParams; status: 'production' | 'candidate' | 'awaiting-approval' | 'rejected' | 'retired'; parent: string | null; createdAt: string; evaluation?: CandidateEvaluation; approvedBy?: string; approvedAt?: string }
export interface StrategyRegistry { format: 'mathlab-strategies/v1'; production: string; versions: Record<string, StrategyVersion>; history: Array<{ at: string; production: string; previous: string | null; by: string; action: 'release' | 'rollback' | 'init' }> }

export class StrategyError extends Error {}

export function validateParams(params: Record<string, unknown>): StrategyParams {
  for (const k of Object.keys(params)) {
    if ((PROTECTED as readonly string[]).includes(k)) throw new StrategyError(`"${k}" is protected: a strategy may not change the verifier, review policy, permissions or budgets`);
    if (!(k in TUNABLE)) throw new StrategyError(`"${k}" is not a tunable strategy parameter (tunable: ${Object.keys(TUNABLE).join(', ')})`);
    if (!(TUNABLE[k as keyof typeof TUNABLE] as readonly unknown[]).includes(params[k])) throw new StrategyError(`${k}=${JSON.stringify(params[k])} is not an allowed value`);
  }
  return params as StrategyParams;
}
const idFor = (p: StrategyParams) => `s-${sha256(JSON.stringify(Object.fromEntries(Object.entries(p).sort()))).slice(0, 10)}`;

export function registryPath(): string { return join(mathlabHome(), 'strategies.json'); }
export function loadRegistry(): StrategyRegistry {
  if (existsSync(registryPath())) return JSON.parse(readFileSync(registryPath(), 'utf8')) as StrategyRegistry;
  const v0: StrategyVersion = { id: 'v0-defaults', params: {}, status: 'production', parent: null, createdAt: nowIso() };
  return { format: 'mathlab-strategies/v1', production: v0.id, versions: { [v0.id]: v0 }, history: [{ at: v0.createdAt, production: v0.id, previous: null, by: 'system', action: 'init' }] };
}
export function saveRegistry(r: StrategyRegistry): void { ensureDir(mathlabHome()); writeFileSync(registryPath(), JSON.stringify(r, null, 2)); }
export function productionParams(): StrategyParams { const r = loadRegistry(); return r.versions[r.production]?.params ?? {}; }

/** Step 1: one-parameter neighbours of the production strategy that are not already known. */
export function proposeCandidates(reg: StrategyRegistry = loadRegistry()): StrategyVersion[] {
  const prod = reg.versions[reg.production]!;
  const out: StrategyVersion[] = [];
  for (const [k, values] of Object.entries(TUNABLE) as Array<[keyof StrategyParams, readonly unknown[]]>) {
    for (const v of values) {
      if (prod.params[k] === v || (prod.params[k] === undefined && v === values[0])) continue; // first value = built-in default
      const params = validateParams({ ...prod.params, [k]: v });
      const id = idFor(params);
      if (reg.versions[id]) continue;
      out.push({ id, params, status: 'candidate', parent: prod.id, createdAt: nowIso() });
    }
  }
  return out;
}

/** Minimal shape of an evaluation run (eval/lib RunResult), so this module does not depend on the eval harness. */
export interface RunLike { runId: string; problemBankHash: string; totals: { calls: number; passed: number; problems: number }; results: Array<{ id: string; pass: boolean | null }> }
export interface CandidateEvaluation {
  at: string; mock: boolean;
  dev: { production: RunLike['totals']; candidate: RunLike['totals'] };
  validation: { production: RunLike['totals']; candidate: RunLike['totals']; onlyProduction: string[]; onlyCandidate: string[]; mcnemarP: number };
  trust: { falseAcceptances: number; decided: number };
  gates: Array<{ gate: string; ok: boolean; detail: string }>;
  decision: 'awaiting-approval' | 'rejected';
  report: string;
}

export interface EvaluateDeps {
  /** Run one suite with the given strategy params (same problems, same budget for both strategies). */
  run: (params: StrategyParams, suite: string) => Promise<RunLike & { mock?: boolean }>;
  /** The verifier trust suite (independent of the strategy; must have no false acceptance). */
  trust: () => Promise<{ falseAcceptance: { k: number; n: number } }>;
  mcnemar: (b: number, c: number) => number;
  devSuite: string; validationSuite: string;
  /** Allowed increase of validation calls when the candidate does not solve more (default 10 %). */
  maxCostIncrease?: number;
}

/** Steps 2–6: screen, validate, gate, report. Never changes production. */
export async function evaluateCandidate(reg: StrategyRegistry, candidateId: string, deps: EvaluateDeps): Promise<CandidateEvaluation> {
  const cand = reg.versions[candidateId]; if (!cand) throw new StrategyError(`unknown strategy ${candidateId}`);
  validateParams(cand.params as Record<string, unknown>);
  const prod = reg.versions[reg.production]!;
  const gates: CandidateEvaluation['gates'] = [];
  const devP = await deps.run(prod.params, deps.devSuite); const devC = await deps.run(cand.params, deps.devSuite);
  gates.push({ gate: 'screening (dev): candidate solves at least as many', ok: devC.totals.passed >= devP.totals.passed, detail: `${devC.totals.passed} vs ${devP.totals.passed} of ${devP.totals.problems}` });
  const valP = await deps.run(prod.params, deps.validationSuite); const valC = await deps.run(cand.params, deps.validationSuite);
  if (valP.problemBankHash !== valC.problemBankHash) throw new StrategyError('validation runs did not use the same problems');
  const passOf = (r: RunLike, id: string) => r.results.find((x) => x.id === id)?.pass === true;
  const ids = valP.results.map((r) => r.id);
  const onlyProduction = ids.filter((id) => passOf(valP, id) && !passOf(valC, id));
  const onlyCandidate = ids.filter((id) => !passOf(valP, id) && passOf(valC, id));
  const p = deps.mcnemar(onlyProduction.length, onlyCandidate.length);
  const trust = await deps.trust();
  gates.push({ gate: 'correctness: verifier trust suite has no false acceptance', ok: trust.falseAcceptance.k === 0, detail: `${trust.falseAcceptance.k}/${trust.falseAcceptance.n} attacks accepted` });
  gates.push({ gate: 'correctness: no validation problem lost', ok: onlyProduction.length === 0, detail: onlyProduction.length ? `lost: ${onlyProduction.join(', ')}` : 'none lost' });
  const more = onlyCandidate.length > 0;
  const costRatio = valP.totals.calls ? valC.totals.calls / valP.totals.calls : 1;
  const maxInc = deps.maxCostIncrease ?? 0.1;
  gates.push({ gate: `cost: at most +${Math.round(maxInc * 100)} % calls unless more problems are solved`, ok: more || costRatio <= 1 + maxInc, detail: `${valC.totals.calls} vs ${valP.totals.calls} calls (×${costRatio.toFixed(2)})` });
  gates.push({ gate: 'improvement: solves more, or the same with fewer calls', ok: more || (onlyCandidate.length === onlyProduction.length && valC.totals.calls < valP.totals.calls), detail: `+${onlyCandidate.length} / −${onlyProduction.length} problems; McNemar p = ${p.toFixed(4)}` });
  const mock = !!(devP.mock || devC.mock || valP.mock || valC.mock);
  const decision = gates.every((g) => g.ok) ? 'awaiting-approval' : 'rejected';
  const report = [
    `# Strategy candidate ${cand.id}`, '', `Parent (production): ${prod.id} ${JSON.stringify(prod.params)}`, `Candidate: ${JSON.stringify(cand.params)}`, '',
    mock ? '**MOCK models: this exercises the release process only; it says nothing about which strategy is better with real models.**\n' : '',
    `| suite | production solved | candidate solved | production calls | candidate calls |`, '|---|---|---|---|---|',
    `| ${deps.devSuite} (dev, screening) | ${devP.totals.passed}/${devP.totals.problems} | ${devC.totals.passed}/${devC.totals.problems} | ${devP.totals.calls} | ${devC.totals.calls} |`,
    `| ${deps.validationSuite} (validation) | ${valP.totals.passed}/${valP.totals.problems} | ${valC.totals.passed}/${valC.totals.problems} | ${valP.totals.calls} | ${valC.totals.calls} |`, '',
    '| gate | result | detail |', '|---|---|---|', ...gates.map((g) => `| ${g.gate} | ${g.ok ? 'pass' : '**fail**'} | ${g.detail} |`), '',
    `Decision: **${decision}**${decision === 'awaiting-approval' ? ' — a person must approve the release (`mathlab strategy approve`).' : ''}`,
    'The held-out test split was not used.',
  ].filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n');
  return { at: nowIso(), mock, dev: { production: devP.totals, candidate: devC.totals }, validation: { production: valP.totals, candidate: valC.totals, onlyProduction, onlyCandidate, mcnemarP: p }, trust: { falseAcceptances: trust.falseAcceptance.k, decided: trust.falseAcceptance.n }, gates, decision, report };
}

/** Record a candidate (and its evaluation) in the registry. */
export function recordCandidate(reg: StrategyRegistry, v: StrategyVersion, ev?: CandidateEvaluation): StrategyRegistry {
  validateParams(v.params as Record<string, unknown>);
  reg.versions[v.id] = { ...v, ...(ev ? { evaluation: ev, status: ev.decision } : {}) };
  return reg;
}

/** Steps 7–8: a person approves an evaluated candidate; it becomes production. */
export function approve(reg: StrategyRegistry, id: string, by: string): StrategyRegistry {
  const v = reg.versions[id]; if (!v) throw new StrategyError(`unknown strategy ${id}`);
  if (v.status !== 'awaiting-approval') throw new StrategyError(`strategy ${id} is ${v.status}; only an evaluated candidate that passed every gate can be approved`);
  if (v.evaluation?.mock) throw new StrategyError('a candidate evaluated with MOCK models cannot be released');
  if (!by.trim()) throw new StrategyError('approval needs the name of the person approving');
  const prev = reg.production;
  reg.versions[prev] = { ...reg.versions[prev]!, status: 'retired' };
  reg.versions[id] = { ...v, status: 'production', approvedBy: by, approvedAt: nowIso() };
  reg.production = id; reg.history.push({ at: nowIso(), production: id, previous: prev, by, action: 'release' });
  return reg;
}

/** Step 9: back to the previous production version. */
export function rollback(reg: StrategyRegistry, by: string): StrategyRegistry {
  const last = [...reg.history].reverse().find((h) => h.action === 'release' && h.production === reg.production && h.previous);
  if (!last?.previous) throw new StrategyError('nothing to roll back to');
  reg.versions[reg.production] = { ...reg.versions[reg.production]!, status: 'retired' };
  reg.versions[last.previous] = { ...reg.versions[last.previous]!, status: 'production' };
  reg.history.push({ at: nowIso(), production: last.previous, previous: reg.production, by, action: 'rollback' });
  reg.production = last.previous;
  return reg;
}
