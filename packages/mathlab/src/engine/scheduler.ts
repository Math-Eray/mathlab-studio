/**
 * Research scheduler (Phase 2b): enumerates candidate actions from the research hypergraph and lets a pluggable
 * SearchPolicy choose one. Every decision is logged with all score terms (ARCHITECTURE_V2 §5).
 *
 * Score(a | G) = wP·P + wI·I + wV·V + wR·R + wD·D − wC·C − wK·K   (Directive §5.2 — an initial, unvalidated design)
 *   P  expected proof progress: share of the route's premises that are already established (after the action)
 *   I  information gain: 1 for a route never reviewed, 0.5 for one reviewed before, 0 otherwise
 *   V  verification value: 1 if success would establish the target at the threshold, else 0.5
 *   R  reuse: share of the route's premises that are shared with other routes or reused from other research
 *   D  diversity: 1 if the route's strategy (solver slot) differs from every failed route's strategy
 *   C  cost: expected model calls, divided by the remaining call budget (clipped to 1)
 *   K  failure/repeat risk: failed routes in the same lineage or with the same strategy, normalised
 * Model self-reported confidence is never an input. Weights are versioned and recorded with each decision.
 */
import type { ResearchHypergraph, HgRoute } from '../memory/hypergraph.ts';

export type ActionKind = 'REPAIR_ROUTE' | 'REVIEW_ALTERNATIVE' | 'PROVE_PREMISE';
export interface CandidateAction { kind: ActionKind; route: string; target: string; strategy: string | null; branch: string | null; expectedCalls: number; premises?: string[] }
export interface ScoreTerms { P: number; I: number; V: number; R: number; D: number; C: number; K: number }
export interface Weights { P: number; I: number; V: number; R: number; D: number; C: number; K: number }
export interface ScoredAction extends CandidateAction { terms: ScoreTerms; score: number }
export interface Decision { policy: string; weightsVersion: string; chosen: ScoredAction | null; considered: ScoredAction[] }

export const DEFAULT_WEIGHTS: Weights = { P: 1, I: 0.5, V: 0.5, R: 0.25, D: 0.5, C: 1, K: 1 };
export const WEIGHTS_VERSION = 'w0-2026-12-01';

export interface SearchPolicy { readonly name: string; choose(actions: ScoredAction[]): ScoredAction | null }

/** v1 behaviour as a policy: always repair the route that just failed. */
export const LinearV1Policy: SearchPolicy = { name: 'v1-linear', choose: (a) => a.find((x) => x.kind === 'REPAIR_ROUTE') ?? null };
/** Highest score wins; ties broken by the order the actions were enumerated (repair first). */
export const BestFirstPolicy: SearchPolicy = { name: 'best-first', choose: (a) => a.reduce<ScoredAction | null>((best, x) => (!best || x.score > best.score + 1e-9 ? x : best), null) };
export const POLICIES: Record<string, SearchPolicy> = { [LinearV1Policy.name]: LinearV1Policy, [BestFirstPolicy.name]: BestFirstPolicy };

export interface SchedulerContext {
  g: ResearchHypergraph;
  /** The route that just failed review and could be repaired (if repair is still allowed). */
  failedRoute?: string;
  remainingCalls: number;
  /** Branches whose budget is exhausted: their actions are not offered (the kernel enforces budgets, not the policy). */
  exhaustedBranches?: Set<string>;
  weights?: Weights;
  /**
   * Phase 3a: the review issues of the failed route all point at these premises (lemmas). Then a local repair — prove
   * just these premises, keep the rest — is offered. `priorAttempts` = failed lemma attempts on them so far.
   */
  localized?: { premises: string[]; priorAttempts: number; exhausted: boolean };
}

const clip = (x: number) => Math.max(0, Math.min(1, x));

/** Enumerate the actions available for the main target of the failed route. */
export function enumerate(ctx: SchedulerContext): CandidateAction[] {
  const out: CandidateAction[] = [];
  const failed = ctx.failedRoute ? ctx.g.route(ctx.failedRoute) : undefined;
  if (!failed) return out;
  const ok = (branch: string | null) => !branch || !ctx.exhaustedBranches?.has(branch);
  if (ok(failed.branch_id)) out.push({ kind: 'REPAIR_ROUTE', route: failed.id, target: failed.target, strategy: failed.strategy, branch: failed.branch_id, expectedCalls: 2 });
  const loc = ctx.localized;
  if (loc && loc.premises.length && !loc.exhausted && loc.premises.every((p) => failed.premises.includes(p) && ctx.g.node(p)?.status !== 'REFUTED') && ok(failed.branch_id)) {
    out.push({ kind: 'PROVE_PREMISE', route: failed.id, target: failed.target, strategy: failed.strategy, branch: failed.branch_id, expectedCalls: 2 * loc.premises.length, premises: loc.premises });
  }
  for (const r of ctx.g.routes(failed.target)) {
    if (r.id === failed.id || r.status !== 'OPEN' || r.strategy === 'plan' || r.strategy === 'v1') continue;
    if (r.step_level !== 'MODEL_CLAIM') continue; // only unreviewed candidate routes are alternatives here
    if (ok(r.branch_id)) out.push({ kind: 'REVIEW_ALTERNATIVE', route: r.id, target: r.target, strategy: r.strategy, branch: r.branch_id, expectedCalls: 1 });
  }
  return out;
}

export function scoreAction(a: CandidateAction, ctx: SchedulerContext): ScoredAction {
  const g = ctx.g; const w = ctx.weights ?? DEFAULT_WEIGHTS;
  const route = g.route(a.route)!;
  const all = g.routes(a.target);
  const failedRoutes = all.filter((r) => r.status === 'FAILED');
  const prem = route.premises;
  const est = prem.filter((p) => g.isEstablished(p)).length;
  const shared = prem.filter((p) => all.some((r) => r.id !== route.id && r.premises.includes(p)) || !!JSON.parse(g.node(p)?.payload_json ?? '{}').reusedFrom).length;
  const lineageFailures = a.kind === 'REPAIR_ROUTE' ? countLineage(route, all) : 0;
  const sameStrategyFailures = failedRoutes.filter((r) => r.id !== route.id && r.strategy === route.strategy).length;
  const local = a.kind === 'PROVE_PREMISE';
  const terms: ScoreTerms = {
    // local repair keeps every premise the referee accepted: only the flagged ones remain to establish
    P: local ? (prem.length - (a.premises?.length ?? 0)) / Math.max(1, prem.length) : prem.length ? est / prem.length : 1,
    I: a.kind === 'REVIEW_ALTERNATIVE' ? 1 : 0.5,
    V: 1,
    R: prem.length ? shared / prem.length : 0,
    D: a.kind === 'REVIEW_ALTERNATIVE' && failedRoutes.every((r) => r.strategy !== route.strategy) ? 1 : local ? 0.5 : 0,
    C: clip(a.expectedCalls / Math.max(1, ctx.remainingCalls)),
    K: local ? clip((ctx.localized?.priorAttempts ?? 0) / 3) : clip((lineageFailures + sameStrategyFailures) / 3),
  };
  const score = w.P * terms.P + w.I * terms.I + w.V * terms.V + w.R * terms.R + w.D * terms.D - w.C * terms.C - w.K * terms.K;
  return { ...a, terms, score: Math.round(score * 1e6) / 1e6 };
}

/** Number of failed routes in the repair lineage of `route` (itself included when failed). */
function countLineage(route: HgRoute, all: HgRoute[]): number {
  const byCandidate = new Map(all.map((r) => [JSON.parse(r.payload_json).candidate as string | undefined, r]));
  let n = 0; let cur: HgRoute | undefined = route; const seen = new Set<string>();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id); if (cur.status === 'FAILED') n++;
    const parent = JSON.parse(cur.payload_json).parent as string | null | undefined;
    cur = parent ? byCandidate.get(parent) : undefined;
  }
  return n;
}

export function decide(ctx: SchedulerContext, policy: SearchPolicy): Decision {
  const considered = enumerate(ctx).map((a) => scoreAction(a, ctx));
  return { policy: policy.name, weightsVersion: WEIGHTS_VERSION, chosen: policy.choose(considered), considered };
}
