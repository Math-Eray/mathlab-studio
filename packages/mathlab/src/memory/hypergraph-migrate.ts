/**
 * Migration of a v1 proof dependency graph (`proof_nodes` / `proof_edges`) into the research hypergraph (Phase 2a).
 * Lossless: every v1 node becomes one hypergraph node and every v1 edge becomes exactly one hypergraph element (a
 * premise of the node's "v1 dependencies" route, or a binary edge); the v1 id is kept in the payload. Statement
 * de-duplication is bypassed so that two v1 nodes never collapse into one.
 */
import type { MemoryStore } from './db.ts';
import { ResearchHypergraph, type EvidenceLevel, type HgEdgeType, type HgNodeKind } from './hypergraph.ts';
import { newId, nowIso, sha256 } from '../util/core.ts';
import { canonicalStatement, signatureHash } from './hypergraph.ts';

const KIND: Record<string, HgNodeKind> = {
  THEOREM: 'Theorem', LEMMA: 'Lemma', DEFINITION: 'Definition', ASSUMPTION: 'Assumption', PROOF_STEP: 'MathematicalStatement',
  EXTERNAL_RESULT: 'LiteratureReference', COUNTEREXAMPLE: 'Counterexample', VERIFICATION_RESULT: 'VerificationCertificate',
};
/** v1 edges that are dependencies (become route premises) vs. binary relations (mapped type). */
const DEPENDENCY = new Set(['DEPENDS_ON', 'USES']);
const BINARY: Record<string, HgEdgeType> = { IMPLIES: 'derives', CONTRADICTS: 'disproves', VERIFIED_BY: 'proves', DERIVED_FROM: 'derives', SUPERSEDES: 'supersedes' };

export interface MigrationReport { nodes: number; edges: number; routes: number; premises: number; binary: number; map: Record<string, string> }

export function migrateProofGraph(store: MemoryStore, researchId: string): MigrationReport {
  const g = new ResearchHypergraph(store, researchId);
  const done = store.get<{ n: number }>("SELECT COUNT(*) AS n FROM hg_nodes WHERE research_id = ? AND json_extract(payload_json, '$.v1') IS NOT NULL", researchId);
  if (done && done.n > 0) throw new Error(`research ${researchId} was already migrated`);
  const v1Nodes = store.all<{ id: string; kind: string; label: string; statement: string; status: string; branch_id: string | null; version: number; payload_json: string }>('SELECT * FROM proof_nodes WHERE research_id = ? ORDER BY created_at, rowid', researchId);
  const v1Edges = store.all<{ id: string; src: string; dst: string; type: string }>('SELECT id, src, dst, type FROM proof_edges WHERE research_id = ? ORDER BY rowid', researchId);
  const verifiedBy = new Set(v1Edges.filter((e) => e.type === 'VERIFIED_BY').map((e) => e.src));
  const map: Record<string, string> = {}; const ts = nowIso();
  const report: MigrationReport = { nodes: 0, edges: 0, routes: 0, premises: 0, binary: 0, map };

  store.tx(() => {
    for (const n of v1Nodes) {
      const kind = KIND[n.kind] ?? 'MathematicalStatement';
      const id = newId('hn'); map[n.id] = id;
      store.insert('hg_nodes', { id, research_id: researchId, kind, label: n.label, statement: n.statement, canon_hash: sha256(canonicalStatement(n.statement)), signature_hash: signatureHash({}), lineage: id, version: n.version, status: n.status === 'SUPERSEDED' ? 'SUPERSEDED' : 'OPEN', level: 'NONE', direct_level: 'NONE', direct_ref: null, was_established: 0, branch_id: n.branch_id, payload_json: JSON.stringify({ ...JSON.parse(n.payload_json || '{}'), v1: { id: n.id, kind: n.kind, status: n.status } }), created_at: ts, updated_at: ts });
      report.nodes++;
    }
    // Dependencies of one v1 node → one AND-route (its v1 dependency set); the rest → binary edges.
    const deps = new Map<string, string[]>();
    for (const e of v1Edges) {
      report.edges++;
      if (DEPENDENCY.has(e.type)) { (deps.get(e.src) ?? deps.set(e.src, []).get(e.src)!).push(e.dst); continue; }
      const type = BINARY[e.type];
      if (!type || !map[e.src] || !map[e.dst]) throw new Error(`v1 edge ${e.id} (${e.type}) cannot be migrated`);
      store.run('INSERT OR IGNORE INTO hg_edges (id, research_id, src, dst, type, payload_json, created_at) VALUES (?,?,?,?,?,?,?)', newId('he'), researchId, map[e.src], map[e.dst], type, JSON.stringify({ v1: { id: e.id, type: e.type } }), ts);
      report.binary++;
    }
    for (const [src, dsts] of deps) {
      const rid = newId('hr');
      store.insert('hg_routes', { id: rid, research_id: researchId, target: map[src], label: 'v1 dependencies', strategy: 'v1', step_level: 'NONE', step_ref: null, status: 'OPEN', level: 'NONE', failure_json: null, branch_id: null, payload_json: JSON.stringify({ v1Edges: v1Edges.filter((e) => e.src === src && DEPENDENCY.has(e.type)).map((e) => e.id) }), created_at: ts, updated_at: ts });
      for (const d of new Set(dsts)) { store.run('INSERT INTO hg_route_premises (route_id, premise_id) VALUES (?,?)', rid, map[d]); report.premises++; }
      report.routes++;
    }
  });
  // Evidence: v1 had no inference-step evidence, so only direct statuses carry over.
  for (const n of v1Nodes) {
    const level = directLevel(n.kind, n.status, verifiedBy.has(n.id));
    if (n.status === 'REFUTED') store.run("UPDATE hg_nodes SET status = 'REFUTED' WHERE id = ?", map[n.id]);
    else if (level !== 'NONE' && n.status !== 'SUPERSEDED') g.setDirectEvidence(map[n.id]!, level, `v1:${n.status}`);
  }
  return report;
}

function directLevel(kind: string, status: string, verifiedByLean: boolean): EvidenceLevel {
  if (kind === 'DEFINITION' || kind === 'ASSUMPTION') return 'GIVEN';
  if (status === 'VERIFIED') return verifiedByLean || kind === 'VERIFICATION_RESULT' ? 'FORMAL' : kind === 'COUNTEREXAMPLE' ? 'COMPUTATIONAL' : 'REVIEWED';
  if (status === 'SOURCE_BACKED') return 'SOURCE';
  if (status === 'VERIFYING') return 'REVIEWED'; // v1: passed adversarial review, awaiting Lean
  return 'NONE';
}
