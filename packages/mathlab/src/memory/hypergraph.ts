/**
 * Mathematical Research Hypergraph (Directive §4, ARCHITECTURE_V2 §4) — MathLab 2.0 Phase 2a.
 *
 * Representation
 *  - Nodes: typed mathematical objects (statements, definitions, candidates, certificates, …), versioned. A statement's
 *    identity is (canonical statement hash, signature hash), where the signature is the set of definitions and
 *    assumptions it is stated under — the same words under different definitions are a different node.
 *  - Routes: AND-hyperedges `target ⇐ {premises}` with the evidence of the inference step itself. Several routes to one
 *    target form its OR-alternatives.
 *  - Edges: binary relations (proves, disproves, cites, supersedes, …).
 *
 * Semantics enforced here (tests: test/hypergraph.test.ts)
 *  1. A node is established at level L if it has direct evidence ≥ L, or some OPEN/ESTABLISHED route has every premise
 *     established and an inference step with evidence; the route's level is the minimum of those. Least fixed point:
 *     nothing is established through a cycle (and cycles in `requires` are rejected when a route is added).
 *  2. A failed route marks only that route. The target stays open; a node becomes REFUTED only through `refute` with
 *     evidence at least COMPUTATIONAL (never through failed proof attempts).
 *  3. Revising a statement creates a new version and supersedes the old one; routes that used the old version as a
 *     premise become STALE, so everything that depended on it loses its establishment (NEEDS_REVERIFICATION).
 *  4. Shared sub-goals are one node (dedup by canonical hash + signature) — within a research.
 *  5. Reuse of an established node from another research requires an identical signature.
 * Recomputation after a change is incremental: only the nodes above the changed ones are recomputed.
 */
import type { MemoryStore, Row } from './db.ts';
import { newId, nowIso, sha256 } from '../util/core.ts';

export const HG_NODE_KINDS = ['ResearchProblem', 'MathematicalStatement', 'Conjecture', 'Definition', 'Assumption', 'Theorem', 'Lemma', 'Corollary', 'ProofCandidate', 'FormalProof', 'Counterexample', 'ProofStrategy', 'ResearchBranch', 'LiteratureReference', 'Experiment', 'Review', 'VerificationCertificate', 'OpenQuestion', 'FailedAttempt'] as const;
export const HG_EDGE_TYPES = ['requires', 'proves', 'disproves', 'derives', 'equivalentTo', 'generalizes', 'specializes', 'contradicts', 'supports', 'refutes', 'cites', 'repairs', 'formalizes', 'dependsOn', 'supersedes', 'attempted'] as const;
/** Ordered from weakest to strongest. GIVEN = holds by stipulation of the problem (its definitions and hypotheses). */
export const EVIDENCE_LEVELS = ['NONE', 'MODEL_CLAIM', 'REVIEWED', 'COMPUTATIONAL', 'SOURCE', 'FORMAL', 'GIVEN'] as const;
export type HgNodeKind = (typeof HG_NODE_KINDS)[number];
export type HgEdgeType = (typeof HG_EDGE_TYPES)[number];
export type EvidenceLevel = (typeof EVIDENCE_LEVELS)[number];
export type HgNodeStatus = 'OPEN' | 'ESTABLISHED' | 'NEEDS_REVERIFICATION' | 'REFUTED' | 'SUPERSEDED';
export type RouteStatus = 'OPEN' | 'ESTABLISHED' | 'FAILED' | 'STALE';

export const rank = (l: EvidenceLevel | string | null | undefined): number => Math.max(0, EVIDENCE_LEVELS.indexOf((l ?? 'NONE') as EvidenceLevel));
const levelAt = (r: number): EvidenceLevel => EVIDENCE_LEVELS[r]!;
const STATEMENT_KINDS = new Set<HgNodeKind>(['MathematicalStatement', 'Conjecture', 'Definition', 'Assumption', 'Theorem', 'Lemma', 'Corollary', 'OpenQuestion']);

export const HG_SCHEMA = `
CREATE TABLE IF NOT EXISTS hg_nodes (
  id TEXT PRIMARY KEY, research_id TEXT NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL, statement TEXT NOT NULL,
  canon_hash TEXT NOT NULL, signature_hash TEXT NOT NULL, lineage TEXT NOT NULL, version INTEGER NOT NULL,
  status TEXT NOT NULL, level TEXT NOT NULL DEFAULT 'NONE', direct_level TEXT NOT NULL DEFAULT 'NONE', direct_ref TEXT,
  was_established INTEGER NOT NULL DEFAULT 0, branch_id TEXT, payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS hg_nodes_identity ON hg_nodes(canon_hash, signature_hash);
CREATE INDEX IF NOT EXISTS hg_nodes_research ON hg_nodes(research_id);
CREATE TABLE IF NOT EXISTS hg_routes (
  id TEXT PRIMARY KEY, research_id TEXT NOT NULL, target TEXT NOT NULL, label TEXT NOT NULL, strategy TEXT,
  step_level TEXT NOT NULL DEFAULT 'NONE', step_ref TEXT, status TEXT NOT NULL, level TEXT NOT NULL DEFAULT 'NONE',
  failure_json TEXT, branch_id TEXT, payload_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS hg_routes_target ON hg_routes(target);
CREATE TABLE IF NOT EXISTS hg_route_premises (route_id TEXT NOT NULL, premise_id TEXT NOT NULL, PRIMARY KEY (route_id, premise_id));
CREATE INDEX IF NOT EXISTS hg_premise_lookup ON hg_route_premises(premise_id);
CREATE TABLE IF NOT EXISTS hg_edges (
  id TEXT PRIMARY KEY, research_id TEXT NOT NULL, src TEXT NOT NULL, dst TEXT NOT NULL, type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, UNIQUE (src, dst, type));
CREATE TABLE IF NOT EXISTS kb_revocations (node_id TEXT PRIMARY KEY, reason TEXT NOT NULL, revoked_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS hg_snapshots (id TEXT PRIMARY KEY, research_id TEXT NOT NULL, label TEXT, hash TEXT NOT NULL, json TEXT NOT NULL, created_at TEXT NOT NULL);
`;

export interface HgNode { id: string; research_id: string; kind: HgNodeKind; label: string; statement: string; canon_hash: string; signature_hash: string; lineage: string; version: number; status: HgNodeStatus; level: EvidenceLevel; direct_level: EvidenceLevel; direct_ref: string | null; was_established: number; branch_id: string | null; payload_json: string }
export interface HgRoute { id: string; research_id: string; target: string; label: string; strategy: string | null; step_level: EvidenceLevel; step_ref: string | null; status: RouteStatus; level: EvidenceLevel; failure_json: string | null; branch_id: string | null; payload_json: string; premises: string[] }
export interface Signature { definitions?: string[]; assumptions?: string[] }

/** Whitespace/Unicode normalisation only: case and symbols carry mathematical meaning and are kept. */
export function canonicalStatement(s: string): string { return s.normalize('NFC').replace(/\s+/g, ' ').trim(); }
export function signatureHash(sig: Signature = {}): string {
  const norm = (xs?: string[]) => [...new Set((xs ?? []).map(canonicalStatement).filter(Boolean))].sort();
  return sha256(JSON.stringify({ d: norm(sig.definitions), a: norm(sig.assumptions) }));
}

export class HypergraphError extends Error {}

export class ResearchHypergraph {
  /** Evidence a node needs to count as ESTABLISHED (default: survived adversarial review). */
  constructor(private readonly store: MemoryStore, readonly researchId: string, readonly threshold: EvidenceLevel = 'REVIEWED') {
    store.db.exec(HG_SCHEMA);
  }

  // ─── Nodes ────────────────────────────────────────────────────────────────────
  /**
   * Add a node. Statement-like nodes are de-duplicated within the research: the same canonical statement under the same
   * signature returns the existing current version instead of a second node (shared sub-goal).
   */
  addNode(n: { kind: HgNodeKind; label: string; statement?: string; signature?: Signature; branchId?: string; payload?: unknown; direct?: { level: EvidenceLevel; ref?: string } }): { id: string; existed: boolean } {
    const statement = n.statement ?? '';
    const canon = sha256(canonicalStatement(statement)); const sig = signatureHash(n.signature);
    if (STATEMENT_KINDS.has(n.kind) && statement.trim()) {
      const hit = this.store.get<{ id: string }>("SELECT id FROM hg_nodes WHERE research_id = ? AND canon_hash = ? AND signature_hash = ? AND status <> 'SUPERSEDED' AND kind IN (" + [...STATEMENT_KINDS].map(() => '?').join(',') + ') ORDER BY created_at LIMIT 1', this.researchId, canon, sig, ...STATEMENT_KINDS);
      if (hit) { if (n.direct) this.setDirectEvidence(hit.id, n.direct.level, n.direct.ref); return { id: hit.id, existed: true }; }
    }
    const id = newId('hn'); const ts = nowIso();
    this.store.insert('hg_nodes', { id, research_id: this.researchId, kind: n.kind, label: n.label, statement, canon_hash: canon, signature_hash: sig, lineage: id, version: 1, status: 'OPEN', level: 'NONE', direct_level: 'NONE', direct_ref: null, was_established: 0, branch_id: n.branchId ?? null, payload_json: JSON.stringify(n.payload ?? {}), created_at: ts, updated_at: ts });
    if (n.direct) this.setDirectEvidence(id, n.direct.level, n.direct.ref);
    return { id, existed: false };
  }
  node(id: string): HgNode | undefined { return this.store.get<HgNode>('SELECT * FROM hg_nodes WHERE id = ?', id); }
  nodes(): HgNode[] { return this.store.all<HgNode>('SELECT * FROM hg_nodes WHERE research_id = ? ORDER BY created_at, rowid', this.researchId); }
  private mustNode(id: string): HgNode { const n = this.node(id); if (!n) throw new HypergraphError(`unknown node ${id}`); return n; }

  /** Direct evidence for exactly this statement version (e.g. a Lean certificate, a verified citation). Never lowers. */
  setDirectEvidence(id: string, level: EvidenceLevel, ref?: string): string[] {
    const n = this.mustNode(id);
    if (n.status === 'SUPERSEDED') throw new HypergraphError(`node ${id} is superseded; attach evidence to the current version`);
    if (rank(level) <= rank(n.direct_level)) return [];
    this.store.run('UPDATE hg_nodes SET direct_level = ?, direct_ref = ?, updated_at = ? WHERE id = ?', level, ref ?? null, nowIso(), id);
    return this.recompute([id], false);
  }

  // ─── Edges ────────────────────────────────────────────────────────────────────
  addEdge(src: string, dst: string, type: HgEdgeType, payload?: unknown): void {
    if (!HG_EDGE_TYPES.includes(type)) throw new HypergraphError(`unknown edge type ${type}`);
    this.mustNode(src); this.mustNode(dst);
    if (src === dst) throw new HypergraphError('self-edge');
    this.store.run('INSERT OR IGNORE INTO hg_edges (id, research_id, src, dst, type, payload_json, created_at) VALUES (?,?,?,?,?,?,?)', newId('he'), this.researchId, src, dst, type, JSON.stringify(payload ?? {}), nowIso());
  }
  edges(): Array<{ id: string; src: string; dst: string; type: HgEdgeType; payload_json: string }> { return this.store.all('SELECT id, src, dst, type, payload_json FROM hg_edges WHERE research_id = ? ORDER BY created_at, rowid', this.researchId); }

  // ─── Routes (AND-hyperedges; several per target = OR) ─────────────────────────
  addRoute(r: { target: string; premises: string[]; label: string; strategy?: string; step?: { level: EvidenceLevel; ref?: string }; branchId?: string; payload?: unknown }): string {
    const target = this.mustNode(r.target);
    if (target.status === 'SUPERSEDED') throw new HypergraphError('cannot add a route to a superseded statement');
    const premises = [...new Set(r.premises)];
    for (const p of premises) {
      const pn = this.mustNode(p);
      if (p === r.target) throw new HypergraphError('a statement cannot be a premise of its own route (circular)');
      if (pn.status === 'SUPERSEDED') throw new HypergraphError(`premise ${p} is superseded`);
      if (this.requiresClosure(p).has(r.target)) throw new HypergraphError(`route would create a dependency cycle: ${p} already requires ${r.target}`);
    }
    const id = newId('hr'); const ts = nowIso();
    this.store.insert('hg_routes', { id, research_id: this.researchId, target: r.target, label: r.label, strategy: r.strategy ?? null, step_level: r.step?.level ?? 'NONE', step_ref: r.step?.ref ?? null, status: 'OPEN', level: 'NONE', failure_json: null, branch_id: r.branchId ?? null, payload_json: JSON.stringify(r.payload ?? {}), created_at: ts, updated_at: ts });
    for (const p of premises) this.store.run('INSERT INTO hg_route_premises (route_id, premise_id) VALUES (?,?)', id, p);
    this.recompute([r.target], false);
    return id;
  }
  route(id: string): HgRoute | undefined {
    const r = this.store.get<Omit<HgRoute, 'premises'>>('SELECT * FROM hg_routes WHERE id = ?', id);
    return r ? { ...r, premises: this.premisesOf(id) } : undefined;
  }
  routes(target?: string): HgRoute[] {
    const rows = target ? this.store.all<Omit<HgRoute, 'premises'>>('SELECT * FROM hg_routes WHERE target = ? ORDER BY created_at, rowid', target) : this.store.all<Omit<HgRoute, 'premises'>>('SELECT * FROM hg_routes WHERE research_id = ? ORDER BY created_at, rowid', this.researchId);
    return rows.map((r) => ({ ...r, premises: this.premisesOf(r.id) }));
  }
  private premisesOf(routeId: string): string[] { return this.store.all<{ premise_id: string }>('SELECT premise_id FROM hg_route_premises WHERE route_id = ? ORDER BY rowid', routeId).map((x) => x.premise_id); }

  /** Evidence for the inference step of a route (e.g. the referee accepted "premises ⇒ target"). Never lowers. */
  setStepEvidence(routeId: string, level: EvidenceLevel, ref?: string): string[] {
    const r = this.route(routeId); if (!r) throw new HypergraphError(`unknown route ${routeId}`);
    if (r.status === 'FAILED' || r.status === 'STALE') throw new HypergraphError(`route ${routeId} is ${r.status}`);
    if (rank(level) <= rank(r.step_level)) return [];
    this.store.run('UPDATE hg_routes SET step_level = ?, step_ref = ?, updated_at = ? WHERE id = ?', level, ref ?? null, nowIso(), routeId);
    return this.recompute([r.target], false);
  }

  /**
   * A proof route failed (review rejected it, a premise turned out false, Lean failed…). Only the route is marked; the
   * target is never refuted by this. A FailedAttempt node keeps the record for negative knowledge.
   */
  failRoute(routeId: string, reason: string, evidence?: unknown): { failedAttempt: string; changed: string[] } {
    const r = this.route(routeId); if (!r) throw new HypergraphError(`unknown route ${routeId}`);
    this.store.run("UPDATE hg_routes SET status = 'FAILED', failure_json = ?, updated_at = ? WHERE id = ?", JSON.stringify({ reason, evidence: evidence ?? null, at: nowIso() }), nowIso(), routeId);
    const fa = this.addNode({ kind: 'FailedAttempt', label: `Failed: ${r.label}`, statement: reason, branchId: r.branch_id ?? undefined, payload: { route: routeId, strategy: r.strategy, premises: r.premises, evidence: evidence ?? null } }).id;
    this.addEdge(fa, r.target, 'attempted');
    return { failedAttempt: fa, changed: this.recompute([r.target], false) };
  }

  /**
   * Refute a statement with a counterexample. Needs evidence at least COMPUTATIONAL (a confirmed computation, a verified
   * source, or a formal proof of the negation). Routes that use the refuted statement as a premise fail; their targets
   * stay open.
   */
  refute(id: string, counterexample: { statement: string; level: EvidenceLevel; ref?: string; payload?: unknown }): { counterexample: string; changed: string[] } {
    if (rank(counterexample.level) < rank('COMPUTATIONAL')) throw new HypergraphError(`refutation needs evidence ≥ COMPUTATIONAL, got ${counterexample.level}`);
    const n = this.mustNode(id);
    if (n.status === 'SUPERSEDED') throw new HypergraphError('cannot refute a superseded version');
    if (n.kind === 'Assumption' || n.kind === 'Definition') throw new HypergraphError('hypotheses and definitions are stipulated, not refutable');
    const ce = this.addNode({ kind: 'Counterexample', label: `Counterexample to ${n.label}`, statement: counterexample.statement, branchId: n.branch_id ?? undefined, payload: counterexample.payload, direct: { level: counterexample.level, ref: counterexample.ref } }).id;
    this.addEdge(ce, id, 'disproves');
    this.store.run("UPDATE hg_nodes SET status = 'REFUTED', level = 'NONE', updated_at = ? WHERE id = ?", nowIso(), id);
    const changed = [id];
    for (const r of this.routesUsing(id)) if (r.status !== 'FAILED' && r.status !== 'STALE') { this.failRoute(r.id, `premise ${n.label} was refuted`, { counterexample: ce }); changed.push(r.target); }
    return { counterexample: ce, changed: [...new Set([...changed, ...this.recompute(changed)])] };
  }

  /**
   * Revise a statement: a new version replaces it. Routes that used the old version become STALE (the new statement
   * may not suffice for them), so their targets lose establishment; routes *to* the old version stay with it.
   */
  revise(id: string, statement: string, opts: { signature?: Signature; reason?: string } = {}): { id: string; changed: string[] } {
    const old = this.mustNode(id);
    if (old.status === 'SUPERSEDED') throw new HypergraphError('revise the current version');
    const nid = newId('hn'); const ts = nowIso();
    const sig = opts.signature ? signatureHash(opts.signature) : old.signature_hash;
    this.store.insert('hg_nodes', { id: nid, research_id: old.research_id, kind: old.kind, label: old.label, statement, canon_hash: sha256(canonicalStatement(statement)), signature_hash: sig, lineage: old.lineage, version: old.version + 1, status: 'OPEN', level: 'NONE', direct_level: 'NONE', direct_ref: null, was_established: 0, branch_id: old.branch_id, payload_json: JSON.stringify({ ...JSON.parse(old.payload_json), revisedFrom: id, reason: opts.reason ?? null }), created_at: ts, updated_at: ts });
    this.addEdge(nid, id, 'supersedes');
    this.store.run("UPDATE hg_nodes SET status = 'SUPERSEDED', updated_at = ? WHERE id = ?", ts, id);
    const changed: string[] = [];
    for (const r of this.routesUsing(id)) if (r.status !== 'FAILED' && r.status !== 'STALE') {
      this.store.run("UPDATE hg_routes SET status = 'STALE', level = 'NONE', failure_json = ?, updated_at = ? WHERE id = ?", JSON.stringify({ reason: `premise ${old.label} revised to v${old.version + 1}`, newVersion: nid }), ts, r.id);
      changed.push(r.target);
    }
    return { id: nid, changed: this.recompute(changed) };
  }

  private routesUsing(premise: string): HgRoute[] {
    return this.store.all<{ route_id: string }>('SELECT route_id FROM hg_route_premises WHERE premise_id = ?', premise).map((x) => this.route(x.route_id)!).filter(Boolean);
  }
  /** All nodes `id` requires through routes (any status except FAILED/STALE). */
  private requiresClosure(id: string): Set<string> {
    const seen = new Set<string>(); const stack = [id];
    while (stack.length) {
      const cur = stack.pop()!;
      for (const r of this.store.all<{ premise_id: string }>("SELECT p.premise_id FROM hg_routes r JOIN hg_route_premises p ON p.route_id = r.id WHERE r.target = ? AND r.status NOT IN ('FAILED','STALE')", cur)) {
        if (!seen.has(r.premise_id)) { seen.add(r.premise_id); stack.push(r.premise_id); }
      }
    }
    return seen;
  }

  // ─── Establishment (incremental least fixed point) ───────────────────────────
  /**
   * Recompute levels for `changed` and everything above it. Returns the ids whose status or level changed.
   * Nodes are processed in dependency order; a node inside a (defensively detected) cycle gets only its direct level.
   */
  recompute(changed: string[], forced = true): string[] {
    // `forced`: the caller changed the nodes' own state (refuted, superseded…), so their dependents must be re-evaluated
    // even if the nodes' level is unchanged. Otherwise (new route, step/direct evidence, failed route) the nodes are
    // re-evaluated first and, when none of them changes, nothing above them can change: return without walking upward.
    if (!forced) {
      const out = changed.filter((id) => this.evaluate(id, (p) => this.storedRank(p)));
      if (!out.length) return [];
      return [...new Set([...out, ...this.recomputeFrom(out, new Set(out))])];
    }
    return this.recomputeFrom(changed, new Set());
  }

  private storedRank(id: string): number { const n = this.node(id); return !n || n.status === 'REFUTED' || n.status === 'SUPERSEDED' ? 0 : rank(n.level); }

  /** Re-evaluate one node from its direct evidence and live routes (premise ranks from `premiseRank`). True if it changed. */
  private evaluate(id: string, premiseRank: (p: string) => number): boolean {
    const n = this.node(id); if (!n || n.status === 'REFUTED' || n.status === 'SUPERSEDED') return false;
    let best = rank(n.direct_level);
    for (const r of this.routes(id)) {
      if (r.status === 'FAILED' || r.status === 'STALE') continue;
      let lv = rank(r.step_level);
      for (const p of r.premises) { lv = Math.min(lv, premiseRank(p)); if (lv === 0) break; }
      const rs: RouteStatus = lv >= rank(this.threshold) ? 'ESTABLISHED' : 'OPEN';
      if (r.status !== rs || rank(r.level) !== lv) this.store.run('UPDATE hg_routes SET status = ?, level = ?, updated_at = ? WHERE id = ?', rs, levelAt(lv), nowIso(), r.id);
      best = Math.max(best, lv);
    }
    const est = best >= rank(this.threshold);
    const status: HgNodeStatus = est ? 'ESTABLISHED' : n.was_established ? 'NEEDS_REVERIFICATION' : 'OPEN';
    if (status === n.status && levelAt(best) === n.level) return false;
    this.store.run('UPDATE hg_nodes SET status = ?, level = ?, was_established = ?, updated_at = ? WHERE id = ?', status, levelAt(best), est ? 1 : n.was_established, nowIso(), id);
    return true;
  }

  /** Propagate from `changed` (all treated as changed) upward in dependency order; nodes in `done` are already evaluated. */
  private recomputeFrom(changed: string[], done: Set<string>): string[] {
    // Upward closure: changed nodes + targets of routes that use them, transitively; remember which affected premise
    // feeds which affected target so the evaluation below can skip targets none of whose inputs changed.
    const initial = new Set(changed);
    const affected = new Set<string>(); const stack = [...changed];
    const ups = new Map<string, Set<string>>(); const downs = new Map<string, Set<string>>();
    while (stack.length) {
      const cur = stack.pop()!; if (affected.has(cur)) continue; affected.add(cur);
      for (const r of this.store.all<{ target: string }>('SELECT r.target FROM hg_route_premises p JOIN hg_routes r ON r.id = p.route_id WHERE p.premise_id = ?', cur)) {
        (ups.get(cur) ?? ups.set(cur, new Set()).get(cur)!).add(r.target);
        (downs.get(r.target) ?? downs.set(r.target, new Set()).get(r.target)!).add(cur);
        stack.push(r.target);
      }
    }
    // Dependency order (premises before targets) over the affected region. Nodes left over sit on a cycle, which
    // addRoute forbids; defensively they are evaluated last and get no justification through the cycle.
    const indeg = new Map<string, number>(); for (const id of affected) indeg.set(id, downs.get(id)?.size ?? 0);
    const order: string[] = []; const queue = [...affected].filter((id) => indeg.get(id) === 0);
    while (queue.length) { const u = queue.pop()!; order.push(u); for (const t of ups.get(u) ?? []) { const d = indeg.get(t)! - 1; indeg.set(t, d); if (d === 0) queue.push(t); } }
    const cyclic = new Set([...affected].filter((id) => indeg.get(id)! > 0));
    order.push(...cyclic);

    const premiseRank = (id: string): number => (cyclic.has(id) ? 0 : this.storedRank(id));
    const touched = new Set<string>(); const out: string[] = [];
    for (const id of order) {
      // A target whose affected premises are all unchanged would recompute to its stored value: skip it. The starting
      // nodes always count as changed for their dependents.
      if (initial.has(id)) { touched.add(id); if (done.has(id)) continue; }
      else if (![...(downs.get(id) ?? [])].some((c) => touched.has(c))) continue;
      if (this.evaluate(id, premiseRank)) { out.push(id); touched.add(id); }
    }
    return out;
  }

  isEstablished(id: string, atLeast: EvidenceLevel = this.threshold): boolean { const n = this.node(id); return !!n && n.status !== 'REFUTED' && n.status !== 'SUPERSEDED' && rank(n.level) >= rank(atLeast); }

  /** Open premises still needed by the most advanced open route of `id` (the frontier for that goal). */
  frontier(id: string): Array<{ route: string; missing: string[] }> {
    return this.routes(id).filter((r) => r.status === 'OPEN').map((r) => ({ route: r.id, missing: r.premises.filter((p) => !this.isEstablished(p)) })).sort((a, b) => a.missing.length - b.missing.length);
  }

  /** Defensive cycle search over `requires` (premise → target). Returns a cycle or null. */
  findCycle(): string[] | null {
    const adj = new Map<string, string[]>();
    for (const r of this.routes()) if (r.status !== 'FAILED' && r.status !== 'STALE') for (const p of r.premises) (adj.get(r.target) ?? adj.set(r.target, []).get(r.target)!).push(p);
    const color = new Map<string, number>(); const path: string[] = [];
    const dfs = (u: string): string[] | null => {
      color.set(u, 1); path.push(u);
      for (const v of adj.get(u) ?? []) { if (color.get(v) === 1) return [...path.slice(path.indexOf(v)), v]; if (!color.get(v)) { const c = dfs(v); if (c) return c; } }
      color.set(u, 2); path.pop(); return null;
    };
    for (const u of adj.keys()) if (!color.get(u)) { const c = dfs(u); if (c) return c; }
    return null;
  }

  // ─── Cross-research reuse ─────────────────────────────────────────────────────
  /** Established statements from any research with the same canonical statement AND the same signature. */
  findReusable(statement: string, signature: Signature = {}, atLeast: EvidenceLevel = this.threshold): HgNode[] {
    return this.store.all<HgNode>("SELECT * FROM hg_nodes WHERE canon_hash = ? AND signature_hash = ? AND status = 'ESTABLISHED' AND research_id <> ? AND id NOT IN (SELECT node_id FROM kb_revocations)", sha256(canonicalStatement(statement)), signatureHash(signature), this.researchId)
      .filter((n) => rank(n.level) >= rank(atLeast));
  }
  /** Import an established node from another research as direct evidence (level kept, provenance recorded). */
  reuse(sourceId: string, opts: { kind?: HgNodeKind; label?: string; signature: Signature; branchId?: string }): string {
    const src = this.mustNode(sourceId);
    if (src.research_id === this.researchId) throw new HypergraphError('reuse is for nodes of another research');
    if (src.status !== 'ESTABLISHED') throw new HypergraphError('only established statements can be reused');
    if (this.store.get('SELECT 1 FROM kb_revocations WHERE node_id = ?', sourceId)) throw new HypergraphError('this statement was revoked from the knowledge bank');
    if (signatureHash(opts.signature) !== src.signature_hash) throw new HypergraphError('definitions/assumptions differ: not the same statement, cannot reuse');
    const level = src.level === 'GIVEN' ? 'REVIEWED' : src.level; // another problem's hypotheses are not given here
    const { id } = this.addNode({ kind: opts.kind ?? (src.kind as HgNodeKind), label: opts.label ?? src.label, statement: src.statement, signature: opts.signature, branchId: opts.branchId, payload: { reusedFrom: { research: src.research_id, node: src.id, level: src.level } }, direct: { level, ref: `reuse:${src.research_id}/${src.id}` } });
    return id;
  }

  // ─── Snapshots ────────────────────────────────────────────────────────────────
  export(): { nodes: Row[]; routes: HgRoute[]; edges: Row[] } {
    const strip = (r: Row) => { const { created_at: _c, updated_at: _u, ...rest } = r as Row & { created_at?: unknown; updated_at?: unknown }; return rest; };
    return { nodes: this.nodes().map((n) => strip(n as unknown as Row)), routes: this.routes().map((r) => strip(r as unknown as Row) as unknown as HgRoute), edges: this.edges().map((e) => e as unknown as Row) };
  }
  snapshot(label?: string): { id: string; hash: string } {
    const json = JSON.stringify(this.export()); const hash = sha256(json); const id = newId('hs');
    this.store.insert('hg_snapshots', { id, research_id: this.researchId, label: label ?? null, hash, json, created_at: nowIso() });
    return { id, hash };
  }
  /**
   * Roll the graph back to a snapshot of this research (local undo after a bad repair or a wrong decomposition). The
   * snapshot itself and later snapshots are kept, so a rollback can be rolled back too.
   */
  rollback(snapshotId: string): { restoredHash: string } {
    const snap = this.store.get<{ json: string; hash: string; research_id: string }>('SELECT json, hash, research_id FROM hg_snapshots WHERE id = ?', snapshotId);
    if (!snap || snap.research_id !== this.researchId) throw new HypergraphError(`unknown snapshot ${snapshotId} for this research`);
    const data = JSON.parse(snap.json) as { nodes: Row[]; routes: Array<Row & { premises: string[] }>; edges: Row[] };
    const ts = nowIso();
    this.store.tx(() => {
      this.store.run('DELETE FROM hg_route_premises WHERE route_id IN (SELECT id FROM hg_routes WHERE research_id = ?)', this.researchId);
      for (const t of ['hg_routes', 'hg_edges', 'hg_nodes']) this.store.run(`DELETE FROM ${t} WHERE research_id = ?`, this.researchId);
      for (const n of data.nodes) this.store.insert('hg_nodes', { ...n, created_at: ts, updated_at: ts });
      for (const { premises, ...r } of data.routes) { this.store.insert('hg_routes', { ...r, created_at: ts, updated_at: ts }); for (const p of premises) this.store.run('INSERT INTO hg_route_premises (route_id, premise_id) VALUES (?,?)', r.id, p); }
      for (const e of data.edges) this.store.insert('hg_edges', { ...e, research_id: this.researchId, created_at: ts });
    });
    const restoredHash = sha256(JSON.stringify(this.export()));
    if (restoredHash !== snap.hash) throw new HypergraphError('rollback did not reproduce the snapshot');
    return { restoredHash };
  }

  /** Everything whose establishment depends on `id` (what a change to `id` requires re-verifying). */
  dependents(id: string): string[] {
    const out = new Set<string>(); const stack = [id];
    while (stack.length) { const cur = stack.pop()!; for (const r of this.routesUsing(cur)) if (!out.has(r.target)) { out.add(r.target); stack.push(r.target); } }
    return [...out];
  }

  snapshots(): Array<{ id: string; label: string | null; hash: string; created_at: string }> { return this.store.all('SELECT id, label, hash, created_at FROM hg_snapshots WHERE research_id = ? ORDER BY created_at, rowid', this.researchId); }
}
