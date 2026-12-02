/**
 * Records the research run into the Mathematical Research Hypergraph (Phase 2a). The orchestrator calls one method per
 * event; every mathematical object the run produces becomes a node, every proof candidate an AND-route to the main
 * statement (several candidates = OR-alternatives), and reviews, counterexamples and Lean results become evidence.
 *
 * In 2a the v1 decisions are unchanged (the linear policy still decides transitions); the graph is kept in step with
 * them and checked against them in tests. Phase 2b's scheduler reads it to choose actions.
 */
import type { MemoryStore } from '../memory/db.ts';
import { ResearchHypergraph, HypergraphError, type Signature } from '../memory/hypergraph.ts';
import type { CandidateOutput, PlanOutput } from '../types.ts';

export interface GraphRefs { problem: string; main: string; signature: Signature; candidates: Record<string, { node: string; route?: string }> }
type Emit = (type: string, payload: unknown) => void;

export class ResearchGraphRecorder {
  readonly g: ResearchHypergraph;
  constructor(private readonly store: MemoryStore, readonly researchId: string, private readonly emit: Emit) {
    this.g = new ResearchHypergraph(store, researchId);
    store.db.exec('CREATE TABLE IF NOT EXISTS hg_refs (research_id TEXT PRIMARY KEY, json TEXT NOT NULL)');
  }
  /** The run's graph handles, kept in their own row (not in working memory, which callers rewrite wholesale). */
  refs(): GraphRefs | undefined { const r = this.store.get<{ json: string }>('SELECT json FROM hg_refs WHERE research_id = ?', this.researchId); return r ? JSON.parse(r.json) as GraphRefs : undefined; }
  private save(refs: GraphRefs): void { this.store.run('INSERT INTO hg_refs (research_id, json) VALUES (?,?) ON CONFLICT(research_id) DO UPDATE SET json = excluded.json', this.researchId, JSON.stringify(refs)); }
  private need(): GraphRefs { const r = this.refs(); if (!r) throw new Error('research graph not initialised (planning has not run)'); return r; }

  /** Problem + main statement nodes; created once per research (at planning, when the signature is known). */
  ensure(r: { title: string; statement: string; statement_hash: string }, plan?: PlanOutput, branchId?: string): GraphRefs {
    const existing = this.refs(); if (existing) return existing;
    const signature = signatureOf(plan);
    const problem = this.g.addNode({ kind: 'ResearchProblem', label: r.title, statement: r.statement, branchId, payload: { statementHash: r.statement_hash } }).id;
    const main = this.g.addNode({ kind: 'Conjecture', label: 'Main statement', statement: r.statement, signature, branchId, payload: { statementHash: r.statement_hash, signatureSource: plan ? 'planner reading of the statement' : 'none' } }).id;
    this.g.addEdge(main, problem, 'formalizes');
    const refs = { problem, main, signature, candidates: {} };
    this.save(refs);
    return refs;
  }

  /** Planner's definitions/hypotheses are GIVEN; its sub-problems become an open AND-route (a proposed decomposition). */
  plan(plan: PlanOutput, branchId?: string): void {
    const refs = this.need();
    for (const d of plan.definitions) this.g.addEdge(refs.main, this.g.addNode({ kind: 'Definition', label: d.term, statement: `${d.term}: ${d.meaning}`, signature: refs.signature, branchId, direct: { level: 'GIVEN', ref: 'problem statement' } }).id, 'dependsOn');
    for (const a of plan.assumptions) this.g.addEdge(refs.main, this.g.addNode({ kind: 'Assumption', label: 'Hypothesis', statement: a, signature: refs.signature, branchId, direct: { level: 'GIVEN', ref: 'problem statement' } }).id, 'dependsOn');
    if (!plan.subproblems.length) return;
    const local = new Map<string, string>();
    for (const s of plan.subproblems) local.set(s.id, this.g.addNode({ kind: 'Lemma', label: s.id, statement: s.statement, signature: refs.signature, branchId, payload: { from: 'plan' } }).id);
    this.tryRoute({ target: refs.main, premises: [...local.values()], label: 'Planned decomposition', strategy: 'plan', branchId });
    for (const s of plan.subproblems) {
      const deps = s.dependsOn.map((d) => local.get(d)).filter((x): x is string => !!x);
      if (deps.length) this.tryRoute({ target: local.get(s.id)!, premises: deps, label: `${s.id} uses ${s.dependsOn.join(', ')}`, strategy: 'plan', branchId });
    }
  }

  /** A proof candidate: its lemmas (shared with other candidates when identical) form one route to the main statement. */
  candidate(cid: string, c: CandidateOutput, slot: string, parent?: string, branchId?: string, existingRoute?: string): void {
    const refs = this.refs(); if (!refs) return; // runs created before Phase 2a have no graph
    const node = this.g.addNode({ kind: 'ProofCandidate', label: `Candidate ${cid}`, statement: c.verdictOnStatement, branchId, payload: { candidate: cid, slot, verdict: c.verdictOnStatement } }).id;
    refs.candidates[cid] = { node }; this.save(refs);
    if (parent && refs.candidates[parent]) this.g.addEdge(node, refs.candidates[parent]!.node, 'repairs');
    if (c.verdictOnStatement !== 'PROVED') { this.g.addEdge(node, refs.main, c.verdictOnStatement === 'DISPROVED' ? 'refutes' : 'supports'); return; }
    if (existingRoute) { this.g.addEdge(node, refs.main, 'proves'); refs.candidates[cid] = { node, route: existingRoute }; this.save(refs); return; } // merged candidate: carried by its local-repair route
    const premises = c.lemmas.map((l) => this.g.addNode({ kind: 'Lemma', label: l.id, statement: l.statement, signature: refs.signature, branchId, payload: { candidate: cid, localId: l.id, claimedStatus: l.status } }).id);
    this.g.addEdge(node, refs.main, 'proves');
    const route = this.tryRoute({ target: refs.main, premises, label: `Candidate ${cid} (${slot})`, strategy: slot, step: { level: 'MODEL_CLAIM', ref: cid }, branchId, payload: { candidate: cid, parent: parent ?? null } });
    if (route) { refs.candidates[cid] = { node, route }; this.save(refs); }
  }

  /** Adversarial review accepted the candidate: its inference step and the lemmas it proves are REVIEWED. */
  reviewPassed(cid: string, reviewId: string): void {
    const c = this.refs()?.candidates[cid]; if (!c?.route) return;
    const route = this.g.route(c.route); if (!route || route.status === 'FAILED' || route.status === 'STALE') return;
    for (const p of route.premises) { const n = this.g.node(p); if (n && n.kind === 'Lemma' && n.status !== 'SUPERSEDED' && n.status !== 'REFUTED') this.g.setDirectEvidence(p, 'REVIEWED', reviewId); }
    this.g.setStepEvidence(c.route, 'REVIEWED', reviewId);
  }

  /** Review rejected the candidate's route: the route fails, the statement stays open. */
  reviewFailed(cid: string, reviewId: string, issues: Array<{ location: string; description: string; severity: string }>): void {
    const c = this.refs()?.candidates[cid]; if (!c?.route) return;
    const route = this.g.route(c.route); if (!route || route.status === 'FAILED') return;
    this.g.failRoute(c.route, issues.map((i) => `${i.severity} ${i.location}: ${i.description}`).join('; ') || 'review did not pass', { review: reviewId });
  }

  /** A counterexample confirmed by sandboxed computation and accepted by the referee refutes the main statement. */
  refuted(cid: string, counterexample: string, reviewId: string): void {
    const refs = this.refs(); if (!refs) return;
    const { counterexample: ce } = this.g.refute(refs.main, { statement: counterexample, level: 'COMPUTATIONAL', ref: reviewId, payload: { candidate: cid, review: reviewId } });
    const c = refs.candidates[cid]; if (c) this.g.addEdge(c.node, ce, 'derives');
  }

  /** Lean kernel accepted a proof of the locked statement: FORMAL evidence for the main statement. */
  formalVerified(report: { fileHash: string; leanVersion: string; axioms: string[] }, projectDir: string): void {
    const refs = this.refs(); if (!refs) return;
    const fp = this.g.addNode({ kind: 'FormalProof', label: 'Lean proof', statement: report.fileHash, payload: { projectDir } }).id;
    const cert = this.g.addNode({ kind: 'VerificationCertificate', label: report.leanVersion.split(',')[0] ?? 'Lean', statement: report.fileHash, payload: { axioms: report.axioms, projectDir } }).id;
    this.g.addEdge(fp, refs.main, 'formalizes'); this.g.addEdge(cert, fp, 'proves');
    this.g.setDirectEvidence(refs.main, 'FORMAL', `lean:${report.fileHash}`);
  }

  private tryRoute(r: Parameters<ResearchHypergraph['addRoute']>[0]): string | undefined {
    try { return this.g.addRoute(r); }
    catch (e) { if (e instanceof HypergraphError) { this.emit('hypergraph.route_rejected', { label: r.label, error: e.message }); return undefined; } throw e; }
  }
}

export function signatureOf(plan?: PlanOutput): Signature {
  return plan ? { definitions: plan.definitions.map((d) => `${d.term}: ${d.meaning}`), assumptions: plan.assumptions } : {};
}
