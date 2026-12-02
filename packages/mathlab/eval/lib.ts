/**
 * MathLab evaluation harness (spec §25).
 *
 * Configurations
 *   A  one model answers directly (one call per problem; Lean problems get one Lean check).
 *   B  one model + Lean feedback loop (Lean problems: up to `leanAttempts` attempts, each failure fed back
 *      as a short structured summary; answer problems behave exactly like A — there is nothing to check).
 *   C  the full research harness (ResearchEngine), with ablation switches and an adjustable solver count.
 *
 * Metrics per problem: pass (Lean kernel check of the locked statement, or answer match), model calls,
 * tokens, API cost, wall time, human interventions, final status. Output: results.json + summary.md,
 * optionally compared with an earlier run of the same suite.
 *
 * Budget: `BudgetGuard` is a HARD limit shared by every provider call of the run. A call is refused
 * before it starts when `calls + in-flight >= maxCalls`, or when the token / time limit is already
 * reached; once exhausted, no further problem is started. Default runs use mock providers only.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { ProviderError, type ExecuteRequest, type ExecuteResult, type Provider, type ProviderEvent } from '../src/providers/types.ts';
import type { ProviderRegistry } from '../src/providers/registry.ts';
import { verifyLean, type LeanReport } from '../src/tools/lean.ts';
import { summarizeLeanFailure } from '../src/tools/lean-diagnostics.ts';
import { ResearchEngine } from '../src/engine/orchestrator.ts';
import { MemoryStore, type Row } from '../src/memory/db.ts';
import { extractJson, parseWith, sha256 } from '../src/util/core.ts';
import { mathlibStatus } from '../src/tools/mathlib.ts';
import type { StrategyParams } from '../src/evolution/release.ts';
import { wilson, mcnemarExact, bootstrapDiff, type Proportion } from './stats.ts';
import type { AgentSlot, ResearchState } from '../src/types.ts';

const HERE = dirname(fileURLToPath(import.meta.url));

// ─── Problem bank ─────────────────────────────────────────────────────────────

export const Acceptance = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('answer'), answer: z.string(), match: z.enum(['integer', 'exact', 'set']).default('exact') }),
  z.object({ kind: z.literal('lean') }),
]);
export const EvalProblem = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  difficulty: z.enum(['intro', 'medium', 'lean', 'hard', 'competition']),
  /** Phase 5: dev (screening) / validation (release decisions) / test (held out: never for tuning). */
  split: z.enum(['dev', 'validation', 'test']).optional(),
  source: z.object({ dataset: z.string(), upstreamSplit: z.string().optional(), name: z.string().optional() }).optional(),
  /** Lines that must precede the theorem (imports, options, `open`), e.g. for Mathlib-based public sets. */
  leanPreamble: z.string().optional(),
  statement: z.string().min(1),
  leanStatement: z.string().startsWith('theorem mathlab_main').optional(),
  acceptance: Acceptance,
  /** Offline mock models only. Never shown to a real model. */
  reference: z.object({ answer: z.string().optional(), leanProof: z.string().optional() }).default({}),
}).refine((p) => p.acceptance.kind !== 'lean' || !!p.leanStatement, { message: 'a Lean problem needs leanStatement' });
export type EvalProblem = z.infer<typeof EvalProblem>;
export const ProblemBank = z.object({ format: z.literal('mathlab-eval-problems/v1'), note: z.string().optional(), provenance: z.record(z.string(), z.unknown()).optional(), problems: z.array(EvalProblem), suites: z.record(z.string(), z.array(z.string())) });
export type ProblemBank = z.infer<typeof ProblemBank>;

/** One bank file, or (default) MathLab's own bank merged with every imported dataset in eval/datasets/. */
export function loadBank(path?: string): ProblemBank {
  const files = path ? [path] : [join(HERE, 'problems.json'), ...(existsSync(join(HERE, 'datasets')) ? readdirSync(join(HERE, 'datasets')).filter((f) => f.endsWith('.json')).sort().map((f) => join(HERE, 'datasets', f)) : [])];
  const parts = files.map((f) => ProblemBank.parse(JSON.parse(readFileSync(f, 'utf8'))));
  const bank: ProblemBank = { format: 'mathlab-eval-problems/v1', note: parts.map((b) => b.note).filter(Boolean).join(' | ') || undefined, problems: parts.flatMap((b) => b.problems), suites: Object.assign({}, ...parts.map((b) => b.suites)) };
  const ids = new Set<string>();
  for (const p of bank.problems) { if (ids.has(p.id)) throw new Error(`duplicate problem id ${p.id}`); ids.add(p.id); }
  for (const [name, list] of Object.entries(bank.suites)) for (const id of list) if (!ids.has(id)) throw new Error(`suite ${name} references unknown problem ${id}`);
  return bank;
}
export class HeldOutError extends Error {}
/**
 * Problems of a suite. A suite that contains held-out test problems is refused unless `allowHeldOut` is set (the
 * `--final-test` flag of a final evaluation); tuning code never sets it.
 */
export function suiteProblems(bank: ProblemBank, suite: string, opts: { allowHeldOut?: boolean } = {}): EvalProblem[] {
  const ids = bank.suites[suite];
  if (!ids) throw new Error(`unknown suite "${suite}" (available: ${Object.keys(bank.suites).join(', ')})`);
  const problems = ids.map((id) => bank.problems.find((p) => p.id === id)!);
  const held = problems.filter((p) => p.split === 'test').length;
  if (held && !opts.allowHeldOut) throw new HeldOutError(`suite "${suite}" contains ${held} held-out test problem(s); they are only for a final evaluation (--final-test) and never for tuning`);
  return problems;
}

/** Mathlib-based problems need the Mathlib environment for the Lean check. */
export const needsMathlib = (p: EvalProblem) => /\bimport\s+Mathlib\b/.test(p.leanPreamble ?? '') || /\bimport\s+Mathlib\b/.test(p.leanStatement ?? '');
/** The checked file: the problem's own preamble, then the model's file without its own imports/options/opens. */
export function assembleLeanFile(p: EvalProblem, file: string): string {
  if (!p.leanPreamble) return file;
  const body = file.split('\n').filter((l) => !/^\s*(import|open|set_option)\b/.test(l)).join('\n').trim();
  return `${p.leanPreamble}\n\n${body}\n`;
}

// ─── Answer matching ──────────────────────────────────────────────────────────

export function normalizeAnswer(s: string): string {
  return s.replace(/\\boxed\{([^}]*)\}/g, '$1').replace(/\$|\\[,;!]|\\left|\\right|\s+/g, '').replace(/^(answer|n|x)?[:=]/i, '').replace(/\.$/, '').toLowerCase();
}
export function answersMatch(expected: string, got: string, match: 'integer' | 'exact' | 'set'): boolean {
  const e = normalizeAnswer(expected); const g = normalizeAnswer(got);
  if (match === 'integer') { const gi = /^[-+]?\d+$/.test(g) ? BigInt(g) : null; return gi !== null && gi === BigInt(e); }
  if (match === 'set') { const split = (x: string) => x.replace(/^[{[(]|[}\])]$/g, '').split(',').filter(Boolean).sort().join(','); return split(e) === split(g); }
  return e === g;
}
/** Does a proof text state the expected integer answer (as a standalone number)? Used for configuration C. */
export function textContainsAnswer(text: string, expected: string): boolean {
  const e = normalizeAnswer(expected);
  return new RegExp(`(^|[^0-9.])${e.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^0-9]|$)`).test(text.replace(/\{,\}|\\,/g, ''));
}

// ─── Hard budget ──────────────────────────────────────────────────────────────

export interface BudgetLimits { maxCalls: number; maxTokens?: number; maxMinutes?: number }
export class BudgetExhausted extends ProviderError {
  constructor(reason: string) { super('USAGE_LIMIT', `evaluation budget exhausted (hard limit): ${reason}`, { remedy: 'Raise --max-calls/--max-tokens/--max-minutes explicitly to continue.', retryable: false }); }
}
export class BudgetGuard {
  calls = 0; tokens = 0; costUsd = 0; private inflight = 0; private readonly t0 = Date.now(); reason: string | null = null;
  constructor(readonly limits: BudgetLimits) { if (!(limits.maxCalls > 0)) throw new Error('maxCalls must be a positive number'); }
  get exhausted(): boolean { return this.check() !== null; }
  check(): string | null {
    if (this.reason) return this.reason;
    if (this.calls + this.inflight >= this.limits.maxCalls) return `model calls ${this.calls + this.inflight}/${this.limits.maxCalls}`;
    if (this.limits.maxTokens !== undefined && this.tokens >= this.limits.maxTokens) return `tokens ${this.tokens}/${this.limits.maxTokens}`;
    if (this.limits.maxMinutes !== undefined && Date.now() - this.t0 >= this.limits.maxMinutes * 60_000) return `time ${this.limits.maxMinutes} min`;
    return null;
  }
  /** Reserve one call; throws BudgetExhausted (and latches the reason) when no budget is left. */
  reserve(): void { const r = this.check(); if (r) { this.reason = r; throw new BudgetExhausted(r); } this.inflight++; }
  settle(tokens: number, costUsd: number): void { this.inflight--; this.calls++; this.tokens += tokens; this.costUsd += costUsd; }
  cancel(): void { this.inflight--; this.calls++; } // a started call counts even if it failed
  snapshot() { return { calls: this.calls, tokens: this.tokens, costUsd: this.costUsd }; }
}

/** Wraps a provider so that every call passes the shared hard budget. */
export class BudgetedProvider implements Provider {
  constructor(private readonly inner: Provider, private readonly guard: BudgetGuard) {}
  get id(): string { return this.inner.id; }
  authenticate() { return this.inner.authenticate(); }
  check_authentication() { return this.inner.check_authentication(); }
  discover_models() { return this.inner.discover_models(); }
  discover_capabilities() { return this.inner.discover_capabilities(); }
  get_available_reasoning_levels(model?: string) { return this.inner.get_available_reasoning_levels(model); }
  create_session() { return this.inner.create_session(); }
  async execute(req: ExecuteRequest): Promise<ExecuteResult> {
    this.guard.reserve();
    try { const r = await this.inner.execute(req); this.guard.settle(r.tokens, r.costUsd); return r; } catch (e) { this.guard.cancel(); throw e; }
  }
  async *stream(req: ExecuteRequest): AsyncIterable<ProviderEvent | { type: 'result'; result: ExecuteResult }> { yield { type: 'result', result: await this.execute(req) }; }
  resume(sessionId: string, req: ExecuteRequest) { return this.execute({ ...req, sessionId, resume: true }); }
  cancel() { return this.inner.cancel(); }
  get_usage() { return this.inner.get_usage(); }
  health_check() { return this.inner.health_check(); }
}

// ─── Run configuration ────────────────────────────────────────────────────────

export type EvalConfigName = 'A' | 'B' | 'C';
export interface EvalOptions {
  config: EvalConfigName;
  suite: string;
  mock: boolean;
  budget: BudgetLimits;
  /** Slot used by A and B (default: the first solver slot of the roster). */
  slot?: string;
  leanAttempts: number;
  ablations: { literature: boolean; adversarialReview: boolean };
  solvers: number;
  /** C: solver strategy and final-review policy of the studies (see ResearchConfig). */
  solverStrategy: 'parallel' | 'escalate';
  finalReviewers?: string[];
  searchPolicy?: 'v1-linear' | 'best-first';
  /** Phase 5b: a strategy version's parameters (applied to config C studies; overrides searchPolicy/solverStrategy). */
  strategy?: StrategyParams;
  /** Per-problem cap on C's own model-call budget (also bounded by what is left of the hard budget). */
  maxCallsPerProblem: number;
  outDir: string;
  compareWith?: string | 'latest';
  /** Lean checker (injectable for tests). */
  verify?: typeof verifyLean;
}

export interface ProblemResult {
  id: string; difficulty: string; kind: 'answer' | 'lean';
  pass: boolean | null; // null = could not be decided (e.g. Lean not installed)
  status: string; detail: string;
  calls: number; tokens: number; costUsd: number; durationMs: number; humanInterventions: number;
  leanAttempts?: number; finalState?: ResearchState | null; researchId?: string;
}
export interface RunResult {
  format: 'mathlab-eval-results/v1';
  runId: string; createdAt: string; config: EvalConfigName; suite: string; mock: boolean;
  options: { budget: BudgetLimits; leanAttempts: number; ablations: EvalOptions['ablations']; solvers: number; solverStrategy: EvalOptions['solverStrategy']; finalReviewers: string[] | null; searchPolicy: string; maxCallsPerProblem: number; slot: string | null };
  problemBankHash: string;
  budgetStop: string | null;
  totals: { problems: number; run: number; passed: number; failed: number; undecided: number; notRun: number; passRate: number | null; calls: number; tokens: number; costUsd: number; durationMs: number; humanInterventions: number };
  /** Phase 5 metrics: every problem of the suite counts — not run, undecided, budget-stopped and errors are not solved. */
  metrics?: RunMetrics;
  heldOut?: boolean;
  results: ProblemResult[];
}
export interface RunMetrics {
  strictSolveRate: Proportion; decidedSolveRate: Proportion; formalVerificationRate: Proportion;
  callsPerVerified: number | null; tokensPerVerified: number | null; costPerVerifiedUsd: number | null; timeToFirstVerifiedMs: number | null;
  notSolved: { failed: number; undecided: number; notRun: number; budgetStopped: number; errors: number };
}
export function computeMetrics(results: ProblemResult[]): RunMetrics {
  const passed = results.filter((r) => r.pass === true);
  const decided = results.filter((r) => r.pass !== null);
  const lean = results.filter((r) => r.kind === 'lean');
  const sum = (k: 'calls' | 'tokens' | 'costUsd') => results.reduce((a, r) => a + r[k], 0);
  let t = 0; let first: number | null = null;
  for (const r of results) { t += r.durationMs; if (r.pass === true) { first = t; break; } }
  const per = (x: number) => (passed.length ? Math.round((x / passed.length) * 100) / 100 : null);
  return {
    strictSolveRate: wilson(passed.length, results.length), decidedSolveRate: wilson(passed.length, decided.length), formalVerificationRate: wilson(lean.filter((r) => r.pass === true).length, lean.length),
    callsPerVerified: per(sum('calls')), tokensPerVerified: per(sum('tokens')), costPerVerifiedUsd: per(sum('costUsd')), timeToFirstVerifiedMs: first,
    notSolved: { failed: results.filter((r) => r.pass === false && r.status !== 'ERROR').length, undecided: results.filter((r) => r.pass === null && r.status !== 'NOT_RUN_BUDGET' && r.status !== 'BUDGET_STOPPED').length, notRun: results.filter((r) => r.status === 'NOT_RUN_BUDGET').length, budgetStopped: results.filter((r) => r.status === 'BUDGET_STOPPED').length, errors: results.filter((r) => r.status === 'ERROR').length },
  };
}

/** Paired comparison of two runs on the same problems (McNemar exact test + paired bootstrap of the solve-rate gap). */
export function comparePaired(a: RunResult, b: RunResult): { n: number; both: number; onlyA: number; onlyB: number; neither: number; mcnemarP: number; diff: number; ci95: [number, number]; sameProblems: boolean; missing: string[] } {
  const ids = a.results.map((r) => r.id).filter((id) => b.results.some((x) => x.id === id));
  const missing = [...a.results, ...b.results].map((r) => r.id).filter((id) => !ids.includes(id));
  const pa = ids.map((id) => (a.results.find((r) => r.id === id)!.pass === true ? 1 : 0));
  const pb = ids.map((id) => (b.results.find((r) => r.id === id)!.pass === true ? 1 : 0));
  let both = 0, onlyA = 0, onlyB = 0, neither = 0;
  for (let i = 0; i < ids.length; i++) { if (pa[i] && pb[i]) both++; else if (pa[i]) onlyA++; else if (pb[i]) onlyB++; else neither++; }
  const boot = ids.length ? bootstrapDiff(pa, pb) : { diff: 0, ci95: [0, 0] as [number, number] };
  return { n: ids.length, both, onlyA, onlyB, neither, mcnemarP: Math.round(mcnemarExact(onlyA, onlyB) * 1e4) / 1e4, diff: boot.diff, ci95: boot.ci95, sameProblems: missing.length === 0 && a.problemBankHash === b.problemBankHash, missing: [...new Set(missing)] };
}
export function pairedMarkdown(a: RunResult, b: RunResult): string {
  const c = comparePaired(a, b);
  return [`# Paired comparison`, '', `A: \`${a.runId}\` (${a.config}${a.options.searchPolicy ? `, ${a.options.searchPolicy}` : ''})`, `B: \`${b.runId}\` (${b.config}${b.options.searchPolicy ? `, ${b.options.searchPolicy}` : ''})`, '',
    '| | value |', '|---|---|', `| paired problems | ${c.n} |`, `| both solved | ${c.both} |`, `| only A | ${c.onlyA} |`, `| only B | ${c.onlyB} |`, `| neither | ${c.neither} |`,
    `| solve-rate difference B − A | ${(100 * c.diff).toFixed(1)} pp (95 % paired bootstrap: ${(100 * c.ci95[0]).toFixed(1)} … ${(100 * c.ci95[1]).toFixed(1)}) |`, `| McNemar exact p | ${c.mcnemarP} |`, '',
    c.sameProblems ? '' : `_Warning: the runs do not cover the same problems (${c.missing.length} unpaired) or the problem set changed; only paired problems are compared._`,
    a.mock || b.mock ? '_At least one run used MOCK models: this compares harness behaviour, not model ability._' : '',
  ].filter((l, i, arr) => !(l === '' && arr[i - 1] === '')).join('\n') + '\n';
}

export interface EvalContext {
  registry: ProviderRegistry;
  slots: AgentSlot[];
  guard: BudgetGuard;
  home: string;
}

// ─── A / B ────────────────────────────────────────────────────────────────────

const DirectAnswer = z.object({ answer: z.string(), leanProof: z.string(), explanation: z.string() });
export const EVAL_SYSTEM = 'You are a careful mathematician. Answer with exactly one JSON object {"answer": string, "leanProof": string, "explanation": string}. For a question with a numerical answer put only the final value in "answer". When a Lean 4 statement is given, put a complete Lean 4 file in "leanProof" that proves EXACTLY that statement (core Lean 4 only: no Mathlib, no sorry, no axioms); otherwise leave "leanProof" empty.';

export function promptFor(p: EvalProblem): string {
  return [`Problem: ${p.statement}`, p.leanStatement ? `\nLean 4 statement to prove (copy it verbatim, then \`:=\` and the proof):\n\`\`\`lean\n${p.leanStatement}\n\`\`\`` : ''].join('\n');
}

/** Short structured feedback for the next attempt (line, message, unsolved goals — never the whole raw log). */
export function leanFeedback(r: LeanReport, source?: string): string { return summarizeLeanFailure(r, source); }

async function callDirect(ctx: EvalContext, slot: AgentSlot, prompt: string, signal?: AbortSignal): Promise<z.infer<typeof DirectAnswer>> {
  const provider = await ctx.registry.assertSlotAllowed(slot, 'subscription');
  const res = await provider.execute({ system: EVAL_SYSTEM, prompt, jsonSchema: z.toJSONSchema(DirectAnswer, { target: 'draft-7' }) as Record<string, unknown>, model: slot.model, effort: slot.effort, timeoutMs: 30 * 60_000, signal, tag: 'EVAL_DIRECT' });
  const raw = res.json ?? extractJson(res.text);
  const parsed = parseWith(DirectAnswer, raw);
  if (!parsed.ok) throw new ProviderError('INVALID_OUTPUT', parsed.error);
  return parsed.value;
}

export async function runDirect(ctx: EvalContext, p: EvalProblem, opts: { slot: AgentSlot; leanLoop: boolean; leanAttempts: number; verify: typeof verifyLean }): Promise<Omit<ProblemResult, 'calls' | 'tokens' | 'costUsd' | 'durationMs'>> {
  const base = { id: p.id, difficulty: p.difficulty, kind: p.acceptance.kind, humanInterventions: 0 } as const;
  if (p.acceptance.kind === 'answer') {
    const a = await callDirect(ctx, opts.slot, promptFor(p));
    const ok = answersMatch(p.acceptance.answer, a.answer, p.acceptance.match);
    return { ...base, pass: ok, status: ok ? 'ANSWER_MATCH' : 'ANSWER_MISMATCH', detail: `answer "${a.answer.slice(0, 80)}" (expected ${p.acceptance.answer})` };
  }
  const attempts = opts.leanLoop ? opts.leanAttempts : 1;
  let prompt = promptFor(p); let last: LeanReport | null = null;
  for (let i = 1; i <= attempts; i++) {
    const a = await callDirect(ctx, opts.slot, prompt);
    const dir = join(ctx.home, 'lean', `${p.id}-${Date.now()}-${i}`);
    last = await opts.verify(dir, assembleLeanFile(p, a.leanProof), p.leanStatement!, { trustedAxioms: ['propext', 'Classical.choice', 'Quot.sound'], ...(needsMathlib(p) ? { allowMathlib: true, mathlib: mathlibStatus() } : {}) });
    if (last.ok) return { ...base, pass: true, status: 'LEAN_PASSED', detail: `kernel check passed on attempt ${i} (axioms: ${last.axioms.join(', ') || 'none'})`, leanAttempts: i };
    if (last.stage === 'toolchain') return { ...base, pass: null, status: 'LEAN_UNAVAILABLE', detail: last.compileOutput.slice(0, 200), leanAttempts: i };
    prompt = `${promptFor(p)}\n\nYour previous Lean file failed.\n${leanFeedback(last, a.leanProof)}\nFix it and answer again.`;
  }
  return { ...base, pass: false, status: 'LEAN_FAILED', detail: `${last?.stage}: ${leanFeedback(last!).slice(0, 300)}`, leanAttempts: attempts };
}

// ─── C: the full harness ──────────────────────────────────────────────────────

const OK_STATES = new Set<ResearchState>(['NOVELTY_AUDIT', 'WAITING_FOR_HUMAN', 'READY_FOR_EXPORT', 'COMPLETED']);

export async function runHarness(ctx: EvalContext, p: EvalProblem, opts: { ablations: EvalOptions['ablations']; solvers: number; solverStrategy: EvalOptions['solverStrategy']; finalReviewers?: string[]; searchPolicy?: EvalOptions['searchPolicy']; strategy?: StrategyParams; maxCalls: number; engineOptions?: ConstructorParameters<typeof ResearchEngine>[3] }): Promise<Omit<ProblemResult, 'calls' | 'tokens' | 'costUsd' | 'durationMs'>> {
  const base = { id: p.id, difficulty: p.difficulty, kind: p.acceptance.kind } as const;
  const store = new MemoryStore(join(ctx.home, 'eval.db'));
  // Benchmark isolation: evaluation runs never see externally imported experience (seed, prior work).
  const engine = new ResearchEngine(store, ctx.registry, join(ctx.home, 'research-projects'), { memoryProfile: 'clean-eval', ...(opts.engineOptions ?? {}) });
  const solverSlots = ctx.slots.filter((s) => s.role === 'solver');
  const slots = [...ctx.slots.filter((s) => s.role !== 'solver'), ...solverSlots.slice(0, Math.max(1, opts.solvers))];
  const id = engine.create({ title: `eval ${p.id}`, statement: p.statement }, {
    slots, mode: p.leanStatement ? 'strict-formal' : 'exploratory', requireHumanApproval: true, ablations: opts.ablations, solverStrategy: opts.strategy?.solverStrategy ?? opts.solverStrategy, finalReviewers: opts.finalReviewers, searchPolicy: opts.strategy?.searchPolicy ?? opts.searchPolicy ?? 'v1-linear',
    ...(opts.strategy?.routingPolicy ? { routingPolicy: opts.strategy.routingPolicy } : {}), ...(opts.strategy?.formalAlignment ? { formalAlignment: opts.strategy.formalAlignment } : {}),
    budget: { maxModelCalls: Math.max(1, opts.maxCalls), maxParallelSolvers: Math.max(1, opts.solvers), maxRounds: 3, maxRepairAttempts: 3, maxRuntimeMinutes: 120, stagnationThreshold: 4, ...(opts.strategy?.maxLemmaAttempts ? { maxLemmaAttempts: opts.strategy.maxLemmaAttempts } : {}) },
  });
  if (p.leanStatement) {
    // The suite supplies the locked statement (as a user would by confirming it); no formalization call is made.
    const w = engine.working(id); w.formal = { statement: p.leanStatement, hash: sha256(p.leanStatement), aligned: true, usesMathlib: needsMathlib(p) }; store.saveWorking(id, w);
  }
  let interventions = 0; let state: ResearchState = engine.research(id).state; let detail = '';
  try {
    state = await engine.run(id);
    const w = engine.working(id);
    if (state === 'PAUSED' || (state === 'WAITING_FOR_HUMAN' && w.waiting?.kind !== 'approval')) { interventions++; detail = `stopped for a human: ${w.waiting?.detail ?? engine.research(id).status_note ?? ''}`.slice(0, 300); }
  } finally { /* the store is kept for inspection */ }
  const r = engine.research(id); const w = engine.working(id);
  const finalOk = store.all<Row>("SELECT payload_json FROM events WHERE research_id = ? AND type = 'final.decision'", id).some((e) => { const d = JSON.parse(String(e.payload_json)); return d.formalOk && d.citationsOk && (d.allPass || d.passedPolicy); })
    || store.all<Row>("SELECT 1 FROM events WHERE research_id = ? AND type = 'final.degraded'", id).length > 0;
  const reached = OK_STATES.has(state) && (state !== 'WAITING_FOR_HUMAN' || w.waiting?.kind === 'approval' || finalOk);
  let pass: boolean | null;
  let status: string;
  if (store.all<Row>("SELECT 1 FROM events WHERE research_id = ? AND type = 'node.failed' AND payload_json LIKE '%evaluation budget exhausted%'", id).length) { pass = false; status = 'BUDGET_STOPPED'; }
  else if (p.acceptance.kind === 'lean') {
    const toolchainMissing = (w.lastLeanErrors ?? []).some((e) => e.startsWith('toolchain'));
    pass = w.formal?.verified ? reached || finalOk : toolchainMissing ? null : false;
    status = w.formal?.verified ? 'LEAN_PASSED' : toolchainMissing ? 'LEAN_UNAVAILABLE' : `NOT_VERIFIED (${state})`;
  } else {
    const cand = w.selectedCandidate ? store.get<Row>('SELECT json FROM candidates WHERE id = ?', w.selectedCandidate) : undefined;
    const c = cand ? JSON.parse(String(cand.json)) as { proofLatex: string; verdictOnStatement: string } : null;
    const answerOk = !!c && textContainsAnswer(c.proofLatex, p.acceptance.answer);
    pass = answerOk && (reached || finalOk);
    status = !c ? `NO_CANDIDATE (${state})` : !answerOk ? 'ANSWER_NOT_FOUND' : pass ? 'ANSWER_MATCH_REVIEWED' : `ANSWER_FOUND_NOT_ACCEPTED (${state})`;
  }
  return { ...base, pass, status, detail: detail || (r.status_note ?? ''), humanInterventions: interventions, finalState: state, researchId: id };
}

// ─── Orchestration, output, comparison ────────────────────────────────────────

export async function runEval(ctx: EvalContext, problems: EvalProblem[], opts: EvalOptions, engineOptions?: ConstructorParameters<typeof ResearchEngine>[3]): Promise<RunResult> {
  const results: ProblemResult[] = [];
  const verify = opts.verify ?? verifyLean;
  const slot = opts.slot ? ctx.slots.find((s) => s.slot === opts.slot) : ctx.slots.find((s) => s.role === 'solver');
  if (!slot && opts.config !== 'C') throw new Error(`no slot ${opts.slot ?? '(first solver)'} in the roster`);
  if (opts.config === 'C' && opts.finalReviewers) {
    const finals = ctx.slots.filter((s) => s.role === 'final-reviewer').map((s) => s.slot);
    const unknown = opts.finalReviewers.filter((x) => !finals.includes(x));
    if (unknown.length) throw new Error(`--final-reviewers: unknown slot(s) ${unknown.join(', ')} (final reviewers in the roster: ${finals.join(', ')})`);
  }
  for (const p of problems) {
    const stop = ctx.guard.check();
    if (stop) { ctx.guard.reason = stop; results.push({ id: p.id, difficulty: p.difficulty, kind: p.acceptance.kind, pass: null, status: 'NOT_RUN_BUDGET', detail: stop, calls: 0, tokens: 0, costUsd: 0, durationMs: 0, humanInterventions: 0 }); continue; }
    const before = ctx.guard.snapshot(); const t0 = Date.now();
    let r: Omit<ProblemResult, 'calls' | 'tokens' | 'costUsd' | 'durationMs'>;
    try {
      r = opts.config === 'C'
        ? await runHarness(ctx, p, { ablations: opts.ablations, solvers: opts.solvers, solverStrategy: opts.solverStrategy, finalReviewers: opts.finalReviewers, searchPolicy: opts.searchPolicy, strategy: opts.strategy, maxCalls: Math.min(opts.maxCallsPerProblem, opts.budget.maxCalls - ctx.guard.calls), engineOptions })
        : await runDirect(ctx, p, { slot: slot!, leanLoop: opts.config === 'B', leanAttempts: opts.leanAttempts, verify });
    } catch (e) {
      const budget = e instanceof BudgetExhausted;
      r = { id: p.id, difficulty: p.difficulty, kind: p.acceptance.kind, pass: budget ? null : false, status: budget ? 'BUDGET_STOPPED' : 'ERROR', detail: (e as Error).message.slice(0, 300), humanInterventions: 0 };
    }
    const after = ctx.guard.snapshot();
    results.push({ ...r, calls: after.calls - before.calls, tokens: after.tokens - before.tokens, costUsd: after.costUsd - before.costUsd, durationMs: Date.now() - t0 });
  }
  const run = results.filter((r) => r.status !== 'NOT_RUN_BUDGET');
  const decided = run.filter((r) => r.pass !== null);
  const sum = (k: 'calls' | 'tokens' | 'costUsd' | 'durationMs' | 'humanInterventions') => results.reduce((a, r) => a + r[k], 0);
  const createdAt = new Date().toISOString();
  return {
    format: 'mathlab-eval-results/v1', runId: `${createdAt.replace(/[:.]/g, '-')}-${opts.config}-${opts.suite}${opts.mock ? '-mock' : ''}`, createdAt, config: opts.config, suite: opts.suite, mock: opts.mock,
    options: { budget: opts.budget, leanAttempts: opts.leanAttempts, ablations: opts.ablations, solvers: opts.solvers, solverStrategy: opts.solverStrategy, finalReviewers: opts.finalReviewers ?? null, searchPolicy: opts.searchPolicy ?? 'v1-linear', maxCallsPerProblem: opts.maxCallsPerProblem, slot: slot?.slot ?? null },
    problemBankHash: sha256(JSON.stringify(problems)),
    budgetStop: ctx.guard.reason,
    metrics: computeMetrics(results),
    totals: { problems: results.length, run: run.length, passed: decided.filter((r) => r.pass).length, failed: decided.filter((r) => r.pass === false).length, undecided: run.length - decided.length, notRun: results.length - run.length, passRate: decided.length ? decided.filter((r) => r.pass).length / decided.length : null, calls: sum('calls'), tokens: sum('tokens'), costUsd: sum('costUsd'), durationMs: sum('durationMs'), humanInterventions: sum('humanInterventions') },
    results,
  };
}

export function findPrevious(outDir: string, run: RunResult): string | null {
  if (!existsSync(outDir)) return null;
  const dirs = readdirSync(outDir).filter((d) => d !== run.runId && existsSync(join(outDir, d, 'results.json'))).sort().reverse();
  for (const d of dirs) {
    try { const r = JSON.parse(readFileSync(join(outDir, d, 'results.json'), 'utf8')) as RunResult; if (r.suite === run.suite && r.config === run.config && r.mock === run.mock) return join(outDir, d, 'results.json'); } catch { /* skip unreadable */ }
  }
  return null;
}

const pct = (x: number | null) => (x === null ? '—' : `${(100 * x).toFixed(0)}%`);
const sec = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const delta = (a: number, b: number, f: (x: number) => string = String) => `${f(a)} (${a - b >= 0 ? '+' : ''}${f(a - b)})`;

export function summaryMarkdown(run: RunResult, prev?: RunResult | null): string {
  const t = run.totals;
  const lines = [
    `# MathLab evaluation — config ${run.config}, suite \`${run.suite}\`${run.mock ? ' (MOCK models — not a measurement of any real model)' : ''}`, '',
    `Run \`${run.runId}\` · ${run.createdAt}`, '',
    `Options: hard budget ${run.options.budget.maxCalls} calls${run.options.budget.maxTokens ? `, ${run.options.budget.maxTokens} tokens` : ''}${run.options.budget.maxMinutes ? `, ${run.options.budget.maxMinutes} min` : ''}; ${run.config === 'C' ? `solvers ${run.options.solvers} (${run.options.solverStrategy}), final review ${run.options.finalReviewers?.join(' + ') ?? 'triple'}, search policy ${run.options.searchPolicy ?? 'v1-linear'}, literature ${run.options.ablations.literature ? 'on' : 'OFF'}, adversarial review ${run.options.ablations.adversarialReview ? 'on' : 'OFF'}, ≤${run.options.maxCallsPerProblem} calls/problem` : `slot ${run.options.slot}${run.config === 'B' ? `, Lean attempts ≤${run.options.leanAttempts}` : ''}`}.`,
    run.budgetStop ? `\n**Stopped by the hard budget:** ${run.budgetStop}.` : '', '',
    '| | value |', '|---|---|',
    ...(run.metrics ? [`| **strict solve rate (all problems; not run / undecided / errors count as unsolved)** | ${pct(run.metrics.strictSolveRate.rate)} (${t.passed}/${t.problems}; 95 % CI ${run.metrics.strictSolveRate.ci95 ? `${pct(run.metrics.strictSolveRate.ci95[0])}–${pct(run.metrics.strictSolveRate.ci95[1])}` : '—'}) |`, `| formal verification rate (Lean problems) | ${pct(run.metrics.formalVerificationRate.rate)} (${run.metrics.formalVerificationRate.k}/${run.metrics.formalVerificationRate.n}) |`, `| calls / tokens / cost per solved problem | ${run.metrics.callsPerVerified ?? '—'} / ${run.metrics.tokensPerVerified ?? '—'} / ${run.metrics.costPerVerifiedUsd ?? '—'} |`, `| time to first solved problem | ${run.metrics.timeToFirstVerifiedMs === null ? '—' : sec(run.metrics.timeToFirstVerifiedMs)} |`] : []),
    `| pass rate (decided problems) | ${pct(t.passRate)} (${t.passed}/${t.passed + t.failed}) |`,
    `| undecided (e.g. Lean not installed) | ${t.undecided} |`, `| not run (budget) | ${t.notRun} |`,
    `| model calls | ${t.calls} |`, `| tokens | ${t.tokens} |`, `| API cost (USD) | ${t.costUsd.toFixed(2)} |`, `| wall time | ${sec(t.durationMs)} |`, `| human interventions | ${t.humanInterventions} |`, '',
    '| problem | difficulty | pass | status | calls | tokens | time | human |', '|---|---|---|---|---|---|---|---|',
    ...run.results.map((r) => `| ${r.id} | ${r.difficulty} | ${r.pass === null ? '—' : r.pass ? '✅' : '❌'} | ${r.status} | ${r.calls} | ${r.tokens} | ${sec(r.durationMs)} | ${r.humanInterventions} |`),
  ];
  if (prev) {
    const p = prev.totals;
    lines.push('', `## Compared with \`${prev.runId}\``, '', '| | now (Δ) |', '|---|---|',
      `| pass rate | ${pct(t.passRate)} (was ${pct(p.passRate)}) |`, `| passed | ${delta(t.passed, p.passed)} |`, `| model calls | ${delta(t.calls, p.calls)} |`, `| tokens | ${delta(t.tokens, p.tokens)} |`, `| wall time | ${delta(t.durationMs, p.durationMs, sec)} |`, `| human interventions | ${delta(t.humanInterventions, p.humanInterventions)} |`);
    const changed = run.results.filter((r) => { const o = prev.results.find((x) => x.id === r.id); return o && o.pass !== r.pass; });
    if (changed.length) lines.push('', 'Changed outcomes: ' + changed.map((r) => `${r.id} ${String(prev.results.find((x) => x.id === r.id)!.pass)} → ${String(r.pass)}`).join(', '));
    if (prev.problemBankHash !== run.problemBankHash) lines.push('', '_Warning: the problem set differs from the earlier run; the comparison is only indicative._');
  }
  return lines.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n') + '\n';
}

export function writeRun(outDir: string, run: RunResult, compareWith?: string | 'latest'): { dir: string; previous: string | null } {
  const dir = join(outDir, run.runId);
  mkdirSync(dir, { recursive: true });
  const previous = compareWith === 'latest' ? findPrevious(outDir, run) : compareWith ?? null;
  const prev = previous ? JSON.parse(readFileSync(previous, 'utf8')) as RunResult : null;
  writeFileSync(join(dir, 'results.json'), JSON.stringify(run, null, 2));
  writeFileSync(join(dir, 'summary.md'), summaryMarkdown(run, prev));
  return { dir, previous };
}

/** Rough upper bound on model calls, shown before any real run. */
export function estimateCalls(problems: EvalProblem[], opts: Pick<EvalOptions, 'config' | 'leanAttempts' | 'maxCallsPerProblem'>): number {
  return problems.reduce((n, p) => n + (opts.config === 'C' ? opts.maxCallsPerProblem : opts.config === 'B' && p.acceptance.kind === 'lean' ? opts.leanAttempts : 1), 0);
}

