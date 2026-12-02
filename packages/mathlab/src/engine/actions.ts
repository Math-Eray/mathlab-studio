/**
 * ActionRecord — the unit of research work (ARCHITECTURE_V2 §3), Phase 1.
 *
 * Every model call attempt and every tool call is one row in `actions`, written when it starts and closed when it
 * ends. Both transitions are also appended to the research's hash-chained, append-only event log
 * (`action.started` / `action.finished`, carrying the output hash), so the ledger can be audited independently of the
 * mutable-looking table: `verifyActions` recomputes every closed action's output hash and checks it against the
 * ledger. Closed actions are immutable (SQLite trigger).
 */
import { newId, nowIso, sha256 } from '../util/core.ts';
import type { MemoryStore, Row } from '../memory/db.ts';

export const ENGINE_POLICY_VERSION = 'mathlab-2.0-phase1';

export type ActionKind = 'model' | 'tool';
export type ActionState = 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | 'BLOCKED';

export const ACTIONS_SCHEMA = `
CREATE TABLE IF NOT EXISTS actions (
  id TEXT PRIMARY KEY, research_id TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, state TEXT NOT NULL,
  statement_hash TEXT, executor_json TEXT, model TEXT, reported_model TEXT, policy_version TEXT, tool_versions_json TEXT,
  context_hash TEXT, idem_key TEXT, attempt INTEGER NOT NULL DEFAULT 1, input_json TEXT, output_json TEXT, output_hash TEXT,
  resources_json TEXT, depends_on_json TEXT, evidence_level TEXT, verification_status TEXT, failure_kind TEXT, failure TEXT,
  started_at TEXT NOT NULL, finished_at TEXT, start_seq INTEGER, end_seq INTEGER);
CREATE INDEX IF NOT EXISTS actions_by_research ON actions(research_id, started_at);
CREATE TRIGGER IF NOT EXISTS actions_closed_immutable BEFORE UPDATE ON actions
  WHEN OLD.state <> 'RUNNING' BEGIN SELECT RAISE(ABORT, 'closed actions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS actions_no_delete BEFORE DELETE ON actions
  BEGIN SELECT RAISE(ABORT, 'actions are append-only'); END;
`;

export interface ActionStart {
  researchId: string; kind: ActionKind; name: string; statementHash?: string;
  executor?: { slot?: string; role?: string; provider?: string }; model?: string | null; policyVersion?: string;
  toolVersions?: unknown; contextHash?: string; idemKey?: string; attempt?: number; input?: unknown; dependsOn?: string[];
}
export interface ActionEnd {
  state: Exclude<ActionState, 'RUNNING'>; output?: unknown; reportedModel?: string | null; toolVersions?: unknown;
  resources?: { tokens?: number; costUsd?: number; durationMs?: number }; evidenceLevel?: string; verificationStatus?: string;
  failureKind?: string; failure?: string;
}

/** Canonical JSON (sorted keys) so the output hash does not depend on key order. */
export function canonicalJson(v: unknown): string {
  if (v === undefined) return 'null';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  return `{${Object.keys(v as object).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJson((v as Record<string, unknown>)[k])}`).join(',')}}`;
}
export const outputHash = (v: unknown) => sha256(canonicalJson(v));

const MAX_STORED = 200_000;
const clip = (s: string) => (s.length > MAX_STORED ? `${s.slice(0, MAX_STORED)}…[truncated]` : s);

export class ActionLedger {
  constructor(private readonly store: MemoryStore) { store.db.exec(ACTIONS_SCHEMA); }

  begin(a: ActionStart): string {
    const id = newId('act');
    const seq = this.store.appendEvent(a.researchId, 'action.started', { actionId: id, kind: a.kind, name: a.name, contextHash: a.contextHash ?? null, attempt: a.attempt ?? 1 }, a.name);
    this.store.insert('actions', {
      id, research_id: a.researchId, kind: a.kind, name: a.name, state: 'RUNNING', statement_hash: a.statementHash ?? null,
      executor_json: a.executor ? JSON.stringify(a.executor) : null, model: a.model ?? null, policy_version: a.policyVersion ?? ENGINE_POLICY_VERSION,
      tool_versions_json: a.toolVersions === undefined ? null : JSON.stringify(a.toolVersions), context_hash: a.contextHash ?? null,
      idem_key: a.idemKey ?? null, attempt: a.attempt ?? 1, input_json: a.input === undefined ? null : clip(JSON.stringify(a.input)),
      depends_on_json: a.dependsOn ? JSON.stringify(a.dependsOn) : null, started_at: nowIso(), start_seq: seq,
    });
    return id;
  }

  end(id: string, e: ActionEnd): void {
    const row = this.store.get<Row>('SELECT research_id, name, state FROM actions WHERE id = ?', id);
    if (!row) throw new Error(`unknown action ${id}`);
    if (row.state !== 'RUNNING') return; // already closed (e.g. closed by an inner handler)
    const hash = e.output === undefined ? null : outputHash(e.output);
    const seq = this.store.appendEvent(String(row.research_id), 'action.finished', { actionId: id, state: e.state, outputHash: hash, failureKind: e.failureKind ?? null }, String(row.name));
    this.store.run(`UPDATE actions SET state = ?, output_json = ?, output_hash = ?, reported_model = ?, tool_versions_json = COALESCE(?, tool_versions_json),
      resources_json = ?, evidence_level = ?, verification_status = ?, failure_kind = ?, failure = ?, finished_at = ?, end_seq = ? WHERE id = ?`,
      e.state, e.output === undefined ? null : clip(canonicalJson(e.output)), hash, e.reportedModel ?? null,
      e.toolVersions === undefined ? null : JSON.stringify(e.toolVersions), e.resources ? JSON.stringify(e.resources) : null,
      e.evidenceLevel ?? null, e.verificationStatus ?? null, e.failureKind ?? null, e.failure ? e.failure.slice(0, 4000) : null, nowIso(), seq, id);
  }

  list(researchId: string): Row[] { return this.store.all('SELECT * FROM actions WHERE research_id = ? ORDER BY start_seq', researchId); }

  /**
   * Audit: the event chain is intact, every action has its start (and, if closed, finish) event, and every stored
   * output hashes to the value recorded in the ledger. Returns a list of problems (empty = consistent).
   */
  verify(researchId: string): string[] {
    const problems: string[] = [];
    const broken = this.store.verifyEventChain(researchId);
    if (broken !== null) problems.push(`event chain broken at seq ${broken}`);
    const ev = new Map<string, { started?: number; finished?: { seq: number; outputHash: string | null; state: string } }>();
    for (const e of this.store.all<{ seq: number; type: string; payload_json: string }>("SELECT seq, type, payload_json FROM events WHERE research_id = ? AND type IN ('action.started','action.finished') ORDER BY seq", researchId)) {
      const p = JSON.parse(e.payload_json) as { actionId: string; outputHash?: string | null; state?: string };
      const cur = ev.get(p.actionId) ?? {};
      if (e.type === 'action.started') cur.started = e.seq; else cur.finished = { seq: e.seq, outputHash: p.outputHash ?? null, state: String(p.state) };
      ev.set(p.actionId, cur);
    }
    for (const a of this.list(researchId)) {
      const id = String(a.id); const l = ev.get(id);
      if (!l?.started || l.started !== a.start_seq) { problems.push(`${id}: start not in ledger`); continue; }
      if (a.state === 'RUNNING') { if (l.finished) problems.push(`${id}: ledger says finished, table says running`); continue; }
      if (!l.finished || l.finished.seq !== a.end_seq || l.finished.state !== a.state) { problems.push(`${id}: finish not in ledger`); continue; }
      const stored = a.output_json == null ? null : String(a.output_json);
      const h = stored === null ? null : stored.endsWith('…[truncated]') ? a.output_hash : sha256(stored);
      if (h !== l.finished.outputHash || a.output_hash !== l.finished.outputHash) problems.push(`${id}: output hash mismatch`);
    }
    for (const [id] of ev) if (!this.store.get('SELECT 1 FROM actions WHERE id = ?', id)) problems.push(`${id}: in ledger but missing from table`);
    return problems;
  }
}
