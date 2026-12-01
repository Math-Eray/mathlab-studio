/**
 * Proof Dependency Graph (spec §11.5). Nodes are theorems, lemmas, definitions, assumptions,
 * proof steps, external results, counterexamples and verification results. Changing or refuting a
 * node invalidates the verification status of everything that (transitively) depends on it.
 */
import type { MemoryStore } from './db.ts';
import { newId, nowIso } from '../util/core.ts';

export const NODE_KINDS = ['THEOREM', 'LEMMA', 'DEFINITION', 'ASSUMPTION', 'PROOF_STEP', 'EXTERNAL_RESULT', 'COUNTEREXAMPLE', 'VERIFICATION_RESULT'] as const;
export const EDGE_TYPES = ['DEPENDS_ON', 'IMPLIES', 'USES', 'CONTRADICTS', 'VERIFIED_BY', 'DERIVED_FROM', 'SUPERSEDES'] as const;
/** UI colours (spec §20.5): VERIFIED green, VERIFYING blue, UNPROVED yellow, ERROR red, NOT_STARTED grey. */
export const NODE_STATUSES = ['VERIFIED', 'VERIFYING', 'UNPROVED', 'ERROR', 'NOT_STARTED', 'NEEDS_REVERIFICATION', 'REFUTED', 'SOURCE_BACKED', 'SUPERSEDED'] as const;
export type NodeKind = (typeof NODE_KINDS)[number];
export type EdgeType = (typeof EDGE_TYPES)[number];
export type NodeStatus = (typeof NODE_STATUSES)[number];

export interface ProofNode { id: string; research_id: string; branch_id: string | null; kind: NodeKind; label: string; statement: string; status: NodeStatus; version: number; payload_json: string }
export interface ProofEdge { id: string; src: string; dst: string; type: EdgeType }

export class ProofGraph {
  constructor(private readonly store: MemoryStore, private readonly researchId: string) {}

  addNode(n: { kind: NodeKind; label: string; statement: string; status?: NodeStatus; branchId?: string; payload?: unknown; id?: string }): string {
    const id = n.id ?? newId('pn');
    const ts = nowIso();
    this.store.insert('proof_nodes', { id, research_id: this.researchId, branch_id: n.branchId ?? null, kind: n.kind, label: n.label, statement: n.statement, status: n.status ?? 'NOT_STARTED', version: 1, payload_json: JSON.stringify(n.payload ?? {}), created_at: ts, updated_at: ts });
    return id;
  }
  /** `src DEPENDS_ON dst` means src needs dst. Rejects edges that would create a DEPENDS_ON cycle (circular reasoning). */
  addEdge(src: string, dst: string, type: EdgeType): void {
    if (src === dst) throw new Error('self-dependency is circular reasoning');
    if ((type === 'DEPENDS_ON' || type === 'USES') && this.reachable(dst, src)) throw new Error(`edge ${src} -> ${dst} would create a dependency cycle (circular argument)`);
    this.store.run('INSERT OR IGNORE INTO proof_edges (id, research_id, src, dst, type) VALUES (?,?,?,?,?)', newId('pe'), this.researchId, src, dst, type);
  }
  node(id: string): ProofNode | undefined { return this.store.get<ProofNode>('SELECT * FROM proof_nodes WHERE id = ? AND research_id = ?', id, this.researchId); }
  nodes(branchId?: string): ProofNode[] {
    return branchId ? this.store.all<ProofNode>('SELECT * FROM proof_nodes WHERE research_id = ? AND branch_id = ? ORDER BY created_at', this.researchId, branchId) : this.store.all<ProofNode>('SELECT * FROM proof_nodes WHERE research_id = ? ORDER BY created_at', this.researchId);
  }
  edges(): ProofEdge[] { return this.store.all<ProofEdge>('SELECT id, src, dst, type FROM proof_edges WHERE research_id = ?', this.researchId); }
  setStatus(id: string, status: NodeStatus, payloadPatch?: Record<string, unknown>): void {
    const n = this.node(id);
    if (!n) throw new Error(`unknown proof node ${id}`);
    const payload = { ...JSON.parse(n.payload_json), ...(payloadPatch ?? {}) };
    this.store.run('UPDATE proof_nodes SET status = ?, payload_json = ?, updated_at = ? WHERE id = ?', status, JSON.stringify(payload), nowIso(), id);
  }
  /** Replace a node's statement: new version, old one SUPERSEDED, dependents invalidated. */
  revise(id: string, statement: string): string {
    const old = this.node(id);
    if (!old) throw new Error(`unknown proof node ${id}`);
    const nid = this.addNode({ kind: old.kind, label: old.label, statement, status: 'UNPROVED', branchId: old.branch_id ?? undefined, payload: { ...JSON.parse(old.payload_json), version: old.version + 1 } });
    this.store.run('UPDATE proof_nodes SET version = ? WHERE id = ?', old.version + 1, nid);
    for (const e of this.store.all<ProofEdge>('SELECT * FROM proof_edges WHERE dst = ? AND type IN (\'DEPENDS_ON\',\'USES\')', id)) this.addEdge(e.src, nid, e.type);
    this.addEdge(nid, id, 'SUPERSEDES');
    this.setStatus(id, 'SUPERSEDED');
    this.invalidateDependents(id);
    return nid;
  }
  /** Everything that transitively DEPENDS_ON/USES `id`. */
  dependents(id: string): string[] {
    const out: string[] = []; const seen = new Set([id]); const queue = [id];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const e of this.store.all<{ src: string }>('SELECT src FROM proof_edges WHERE dst = ? AND type IN (\'DEPENDS_ON\',\'USES\',\'DERIVED_FROM\')', cur)) {
        if (!seen.has(e.src)) { seen.add(e.src); out.push(e.src); queue.push(e.src); }
      }
    }
    return out;
  }
  /** Everything `id` transitively depends on. */
  dependencies(id: string): string[] {
    const out: string[] = []; const seen = new Set([id]); const queue = [id];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const e of this.store.all<{ dst: string }>('SELECT dst FROM proof_edges WHERE src = ? AND type IN (\'DEPENDS_ON\',\'USES\',\'DERIVED_FROM\')', cur)) {
        if (!seen.has(e.dst)) { seen.add(e.dst); out.push(e.dst); queue.push(e.dst); }
      }
    }
    return out;
  }
  /** Refuting/changing a node: every verified dependent drops to NEEDS_REVERIFICATION. Returns affected ids. */
  invalidateDependents(id: string): string[] {
    const affected = this.dependents(id);
    for (const d of affected) {
      const n = this.node(d);
      if (n && n.status !== 'REFUTED' && n.status !== 'SUPERSEDED') this.setStatus(d, 'NEEDS_REVERIFICATION', { invalidatedBy: id });
    }
    return affected;
  }
  refute(id: string, counterexampleNodeId?: string): string[] {
    this.setStatus(id, 'REFUTED');
    if (counterexampleNodeId) this.addEdge(counterexampleNodeId, id, 'CONTRADICTS');
    return this.invalidateDependents(id);
  }
  private reachable(from: string, to: string): boolean {
    return from === to || this.dependencies(from).includes(to);
  }
  /** Detect any cycle over DEPENDS_ON/USES (defensive: edges are already guarded). */
  findCycle(): string[] | null {
    const adj = new Map<string, string[]>();
    for (const e of this.edges()) if (e.type === 'DEPENDS_ON' || e.type === 'USES') (adj.get(e.src) ?? adj.set(e.src, []).get(e.src)!).push(e.dst);
    const color = new Map<string, number>(); const stack: string[] = [];
    const dfs = (u: string): string[] | null => {
      color.set(u, 1); stack.push(u);
      for (const v of adj.get(u) ?? []) {
        if (color.get(v) === 1) return [...stack.slice(stack.indexOf(v)), v];
        if (!color.get(v)) { const c = dfs(v); if (c) return c; }
      }
      color.set(u, 2); stack.pop(); return null;
    };
    for (const u of adj.keys()) if (!color.get(u)) { const c = dfs(u); if (c) return c; }
    return null;
  }
  /** Main theorem is VERIFIED only if it and all its dependencies are VERIFIED or SOURCE_BACKED. */
  fullyVerified(id: string): { ok: boolean; blocking: string[] } {
    const blocking = [id, ...this.dependencies(id)].filter((d) => { const s = this.node(d)?.status; return s !== 'VERIFIED' && s !== 'SOURCE_BACKED'; });
    return { ok: blocking.length === 0, blocking };
  }
}
