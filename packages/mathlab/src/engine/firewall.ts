/**
 * Semantic verification firewall, graph gates (Directive §12) — MathLab 2.0 Phase 4a.
 *
 * A referee's PASS is necessary but not sufficient. Before the program accepts a candidate proof of the ORIGINAL
 * statement, the research hypergraph must agree:
 *  - every premise of the candidate's route is the current version (not superseded) and not refuted;
 *  - the candidate's lemma structure produced a route at all (no circular structure: a lemma that is the main statement
 *    itself or depends on it is rejected by the graph);
 *  - at the end, the main statement node — version 1 of the original, locked statement — is established. A weaker,
 *    revised or different statement being established never counts as solving the original problem.
 * Violations become mechanical review issues (the research goes to repair) or block the research for a person.
 */
import type { AdjustedIssue } from './mechanical.ts';
import type { ResearchGraphRecorder } from './research-graph.ts';

const issue = (n: number, category: AdjustedIssue['category'], location: string, description: string, evidence: string, requiredRepair: string): AdjustedIssue =>
  ({ id: `FW${n}`, severity: 'MAJOR', category, location, description, evidence, requiredRepair, mechanical: true });

/** Graph objections to accepting candidate `cid` as a proof of the main statement (empty = no objection). */
export function candidateGateIssues(rec: ResearchGraphRecorder, cid: string): AdjustedIssue[] {
  const refs = rec.refs(); const c = refs?.candidates[cid];
  if (!refs || !c) return []; // runs recorded before Phase 2a have no graph to consult
  const g = rec.g; const out: AdjustedIssue[] = [];
  if (!c.route) {
    out.push(issue(1, 'circular', 'proof structure', 'The candidate\'s lemma structure could not be recorded as a proof route: a lemma is the main statement itself or depends on it (circular).', 'hypergraph rejected the route (see event hypergraph.route_rejected)', 'Restructure the proof so that no lemma assumes the statement being proved.'));
    return out;
  }
  const route = g.route(c.route);
  if (!route) return out;
  for (const p of route.premises) {
    const n = g.node(p); if (!n) continue;
    if (n.status === 'REFUTED') {
      const ce = g.edges().find((e) => e.dst === p && e.type === 'disproves');
      const ceNode = ce ? g.node(ce.src) : undefined;
      out.push(issue(out.length + 1, 'counterexample', n.label, `The proof uses ${n.label}, which was refuted by a confirmed counterexample: ${ceNode?.statement ?? 'see the hypergraph'}.`, `hypergraph node ${p} is REFUTED (${ceNode?.level ?? 'COMPUTATIONAL'} evidence)`, `Do not use ${n.label}; replace it with a correct statement and prove that.`));
    } else if (n.status === 'SUPERSEDED') {
      out.push(issue(out.length + 1, 'statement-substitution', n.label, `The proof uses an old version of ${n.label}; that statement was revised.`, `hypergraph node ${p} is SUPERSEDED`, `Use the current version of ${n.label}, or prove the old version again explicitly.`));
    }
  }
  return out;
}

/** Final gate: may the run claim the ORIGINAL statement as proved? */
export function originalSolvedGate(rec: ResearchGraphRecorder): { ok: boolean; reason?: string } {
  const refs = rec.refs(); if (!refs) return { ok: true }; // no graph (pre-2a run): v1 rules apply
  const main = rec.g.node(refs.main);
  if (!main) return { ok: false, reason: 'main statement node missing from the research graph' };
  if (main.version !== 1 || main.status === 'SUPERSEDED') return { ok: false, reason: 'the main statement was revised; a revised statement is not the original problem' };
  if (main.status === 'REFUTED') return { ok: false, reason: 'the main statement is refuted' };
  if (!rec.g.isEstablished(refs.main)) return { ok: false, reason: `the research graph does not establish the original statement (status ${main.status}, evidence ${main.level})` };
  return { ok: true };
}
