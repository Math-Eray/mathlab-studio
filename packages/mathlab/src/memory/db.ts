/**
 * MathLab memory store — one SQLite file (Node's built-in `node:sqlite`, FTS5 enabled).
 *
 * Layers (spec §11): working memory, episodic (append-only, hash-chained event log),
 * semantic knowledge, failure memory, proof graph, literature, procedural, cross-project.
 * The event log is protected by triggers: UPDATE/DELETE on `events` abort.
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { newId, nowIso, sha256, redact } from '../util/core.ts';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS research (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, statement TEXT NOT NULL, statement_hash TEXT NOT NULL,
  input_kind TEXT NOT NULL, config_json TEXT NOT NULL, state TEXT NOT NULL, resume_state TEXT,
  round INTEGER NOT NULL DEFAULT 0, workspace TEXT NOT NULL, status_note TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, research_id TEXT NOT NULL, ts TEXT NOT NULL,
  type TEXT NOT NULL, node TEXT, payload_json TEXT NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS events_r ON events(research_id, seq);
CREATE TRIGGER IF NOT EXISTS events_no_update BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
CREATE TABLE IF NOT EXISTS working_memory (research_id TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS checkpoints (
  id TEXT PRIMARY KEY, research_id TEXT NOT NULL, state TEXT NOT NULL, round INTEGER NOT NULL,
  working_json TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS node_runs (
  id TEXT PRIMARY KEY, research_id TEXT NOT NULL, node TEXT NOT NULL, idem_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL, attempt INTEGER NOT NULL DEFAULT 0, slot TEXT, provider TEXT, model TEXT, effort TEXT,
  session_id TEXT, input_hash TEXT, output_json TEXT, error_class TEXT, error TEXT, tokens INTEGER DEFAULT 0,
  cost_usd REAL DEFAULT 0, started_at TEXT, finished_at TEXT, duration_ms INTEGER);
CREATE INDEX IF NOT EXISTS node_runs_r ON node_runs(research_id, node);
CREATE TABLE IF NOT EXISTS branches (
  id TEXT PRIMARY KEY, research_id TEXT NOT NULL, parent_id TEXT, kind TEXT NOT NULL,
  statement TEXT NOT NULL, statement_hash TEXT NOT NULL, status TEXT NOT NULL, note TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS candidates (
  id TEXT PRIMARY KEY, research_id TEXT NOT NULL, branch_id TEXT NOT NULL, round INTEGER NOT NULL,
  slot TEXT NOT NULL, provider TEXT NOT NULL, model TEXT, model_version TEXT, effort TEXT,
  statement_hash TEXT NOT NULL, artifact_hash TEXT NOT NULL, parent_candidate TEXT, json TEXT NOT NULL,
  status TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY, research_id TEXT NOT NULL, kind TEXT NOT NULL, slot TEXT NOT NULL, provider TEXT NOT NULL,
  model TEXT, artifact_type TEXT NOT NULL, artifact_id TEXT NOT NULL, artifact_hash TEXT NOT NULL,
  verdict TEXT NOT NULL, json TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS reviews_immutable BEFORE UPDATE ON reviews BEGIN SELECT RAISE(ABORT, 'review records are immutable'); END;
CREATE TABLE IF NOT EXISTS issues (
  id TEXT PRIMARY KEY, review_id TEXT NOT NULL, research_id TEXT NOT NULL, severity TEXT NOT NULL,
  category TEXT NOT NULL, location TEXT NOT NULL, description TEXT NOT NULL, evidence TEXT, required_repair TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN', resolved_by TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS knowledge (
  id TEXT PRIMARY KEY, scope TEXT NOT NULL, research_id TEXT, kind TEXT NOT NULL, title TEXT NOT NULL,
  content TEXT NOT NULL, status TEXT NOT NULL, source TEXT NOT NULL, provenance_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1, supersedes TEXT, created_at TEXT NOT NULL);
CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(id UNINDEXED, title, content, tokenize='unicode61');
CREATE TABLE IF NOT EXISTS failures (
  id TEXT PRIMARY KEY, research_id TEXT NOT NULL, branch_id TEXT, kind TEXT NOT NULL, description TEXT NOT NULL,
  reason TEXT NOT NULL, verification_status TEXT NOT NULL, retry_conditions TEXT, signature TEXT NOT NULL,
  related_json TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL);
CREATE VIRTUAL TABLE IF NOT EXISTS failures_fts USING fts5(id UNINDEXED, description, reason, tokenize='unicode61');
CREATE TABLE IF NOT EXISTS proof_nodes (
  id TEXT PRIMARY KEY, research_id TEXT NOT NULL, branch_id TEXT, kind TEXT NOT NULL, label TEXT NOT NULL,
  statement TEXT NOT NULL, status TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS proof_edges (
  id TEXT PRIMARY KEY, research_id TEXT NOT NULL, src TEXT NOT NULL, dst TEXT NOT NULL, type TEXT NOT NULL,
  UNIQUE(src, dst, type));
CREATE TABLE IF NOT EXISTS literature (
  id TEXT PRIMARY KEY, research_id TEXT, title TEXT NOT NULL, doi TEXT, arxiv_id TEXT, source TEXT NOT NULL,
  verification TEXT NOT NULL, access_status TEXT NOT NULL, json TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE VIRTUAL TABLE IF NOT EXISTS literature_fts USING fts5(id UNINDEXED, title, body, tokenize='unicode61');
CREATE TABLE IF NOT EXISTS procedures (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, content TEXT NOT NULL, status TEXT NOT NULL,
  approved_by_user INTEGER NOT NULL DEFAULT 0, source_research TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS artifacts (
  id TEXT PRIMARY KEY, research_id TEXT NOT NULL, kind TEXT NOT NULL, path TEXT NOT NULL, sha256 TEXT NOT NULL,
  version INTEGER NOT NULL, immutable INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS usage (
  id TEXT PRIMARY KEY, research_id TEXT, provider TEXT NOT NULL, model TEXT, slot TEXT, tokens INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0, limit_status TEXT, billing TEXT NOT NULL, ts TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS counters (research_id TEXT NOT NULL, key TEXT NOT NULL, value REAL NOT NULL DEFAULT 0, PRIMARY KEY (research_id, key));
CREATE TABLE IF NOT EXISTS leases (research_id TEXT PRIMARY KEY, pid INTEGER NOT NULL, heartbeat_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS handoffs (
  id TEXT PRIMARY KEY, research_id TEXT NOT NULL, node TEXT NOT NULL, slot TEXT NOT NULL, provider TEXT NOT NULL,
  request_path TEXT NOT NULL, prompt TEXT NOT NULL, schema_json TEXT, status TEXT NOT NULL, response_json TEXT,
  reported_model TEXT, created_at TEXT NOT NULL, imported_at TEXT);
`;

export type Row = Record<string, unknown>;

export class MemoryStore {
  readonly db: DatabaseSync;
  constructor(readonly path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(SCHEMA);
    this.db.prepare('INSERT OR IGNORE INTO meta(k, v) VALUES (?, ?)').run('schema_version', '1');
  }
  close(): void { this.db.close(); }

  run(sql: string, ...params: unknown[]): void { this.db.prepare(sql).run(...(params as never[])); }
  get<T = Row>(sql: string, ...params: unknown[]): T | undefined { return this.db.prepare(sql).get(...(params as never[])) as T | undefined; }
  all<T = Row>(sql: string, ...params: unknown[]): T[] { return this.db.prepare(sql).all(...(params as never[])) as T[]; }
  tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); this.db.exec('COMMIT'); return r; } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  insert(table: string, row: Row): void {
    const keys = Object.keys(row);
    this.run(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...keys.map((k) => toSql(row[k])));
  }

  // ─── Episodic memory: append-only, hash-chained ───────────────────────────────
  appendEvent(researchId: string, type: string, payload: unknown, node?: string): number {
    const last = this.get<{ hash: string }>('SELECT hash FROM events WHERE research_id = ? ORDER BY seq DESC LIMIT 1', researchId);
    const prev = last?.hash ?? 'GENESIS';
    const ts = nowIso();
    const payloadJson = redact(JSON.stringify(payload ?? {}));
    const hash = sha256(`${prev}|${researchId}|${ts}|${type}|${node ?? ''}|${payloadJson}`);
    this.run('INSERT INTO events (research_id, ts, type, node, payload_json, prev_hash, hash) VALUES (?,?,?,?,?,?,?)', researchId, ts, type, node ?? null, payloadJson, prev, hash);
    return Number(this.get<{ s: number }>('SELECT last_insert_rowid() AS s')!.s);
  }
  events(researchId: string, afterSeq = 0, limit = 1000): Row[] {
    return this.all('SELECT * FROM events WHERE research_id = ? AND seq > ? ORDER BY seq LIMIT ?', researchId, afterSeq, limit);
  }
  /** Recompute the chain; returns the first broken seq or null. */
  verifyEventChain(researchId: string): number | null {
    let prev = 'GENESIS';
    for (const e of this.all<{ seq: number; ts: string; type: string; node: string | null; payload_json: string; prev_hash: string; hash: string }>('SELECT * FROM events WHERE research_id = ? ORDER BY seq', researchId)) {
      const h = sha256(`${prev}|${researchId}|${e.ts}|${e.type}|${e.node ?? ''}|${e.payload_json}`);
      if (e.prev_hash !== prev || e.hash !== h) return e.seq;
      prev = e.hash;
    }
    return null;
  }

  // ─── Working memory + checkpoints ─────────────────────────────────────────────
  saveWorking(researchId: string, working: unknown): void {
    this.run('INSERT INTO working_memory (research_id, json, updated_at) VALUES (?,?,?) ON CONFLICT(research_id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at', researchId, JSON.stringify(working), nowIso());
  }
  loadWorking<T>(researchId: string): T | undefined {
    const r = this.get<{ json: string }>('SELECT json FROM working_memory WHERE research_id = ?', researchId);
    return r ? (JSON.parse(r.json) as T) : undefined;
  }
  checkpoint(researchId: string, state: string, round: number, working: unknown): string {
    const id = newId('ckpt');
    this.insert('checkpoints', { id, research_id: researchId, state, round, working_json: JSON.stringify(working), created_at: nowIso() });
    return id;
  }

  // ─── Atomic counters (never clobbered by a stale working-memory snapshot) ──────
  incr(researchId: string, key: string, delta: number): number {
    this.run('INSERT INTO counters (research_id, key, value) VALUES (?,?,?) ON CONFLICT(research_id, key) DO UPDATE SET value = value + excluded.value', researchId, key, delta);
    return Number(this.get<{ v: number }>('SELECT value AS v FROM counters WHERE research_id = ? AND key = ?', researchId, key)!.v);
  }
  maxCounter(researchId: string, key: string, value: number): void {
    this.run('INSERT INTO counters (research_id, key, value) VALUES (?,?,?) ON CONFLICT(research_id, key) DO UPDATE SET value = max(value, excluded.value)', researchId, key, value);
  }
  counters(researchId: string): Record<string, number> {
    return Object.fromEntries(this.all<{ key: string; value: number }>('SELECT key, value FROM counters WHERE research_id = ?', researchId).map((r) => [r.key, Number(r.value)]));
  }

  // ─── Cross-process run lease ───────────────────────────────────────────────────
  acquireLease(researchId: string, pid: number, staleMs = 30_000): boolean {
    return this.tx(() => {
      const l = this.get<{ pid: number; heartbeat_at: number }>('SELECT pid, heartbeat_at FROM leases WHERE research_id = ?', researchId);
      if (l && l.pid !== pid && Date.now() - Number(l.heartbeat_at) < staleMs && pidAlive(Number(l.pid))) return false;
      this.run('INSERT INTO leases (research_id, pid, heartbeat_at) VALUES (?,?,?) ON CONFLICT(research_id) DO UPDATE SET pid = excluded.pid, heartbeat_at = excluded.heartbeat_at', researchId, pid, Date.now());
      return true;
    });
  }
  heartbeat(researchId: string, pid: number): void { this.run('UPDATE leases SET heartbeat_at = ? WHERE research_id = ? AND pid = ?', Date.now(), researchId, pid); }
  releaseLease(researchId: string, pid: number): void { this.run('DELETE FROM leases WHERE research_id = ? AND pid = ?', researchId, pid); }
  leaseHolder(researchId: string, staleMs = 30_000): number | null {
    const l = this.get<{ pid: number; heartbeat_at: number }>('SELECT pid, heartbeat_at FROM leases WHERE research_id = ?', researchId);
    return l && Date.now() - Number(l.heartbeat_at) < staleMs && pidAlive(Number(l.pid)) ? Number(l.pid) : null;
  }

  // ─── Semantic knowledge (status-tracked) ───────────────────────────────────────
  addKnowledge(k: { scope: 'project' | 'global'; researchId?: string; kind: string; title: string; content: string; status: string; source: string; provenance: unknown; supersedes?: string }): string {
    const id = newId('kn');
    this.tx(() => {
      const version = k.supersedes ? Number(this.get<{ v: number }>('SELECT version AS v FROM knowledge WHERE id = ?', k.supersedes)?.v ?? 0) + 1 : 1;
      this.insert('knowledge', { id, scope: k.scope, research_id: k.researchId ?? null, kind: k.kind, title: k.title, content: k.content, status: k.status, source: k.source, provenance_json: JSON.stringify(k.provenance), version, supersedes: k.supersedes ?? null, created_at: nowIso() });
      this.run('INSERT INTO knowledge_fts (id, title, content) VALUES (?,?,?)', id, k.title, k.content);
    });
    return id;
  }
  /**
   * Promote project knowledge to the global store. Only VERIFIED (kernel-checked) or
   * SOURCE_BACKED (verified citation) knowledge may be promoted — spec §11.8.
   */
  promoteToGlobal(knowledgeId: string): string {
    const k = this.get<Row>('SELECT * FROM knowledge WHERE id = ?', knowledgeId);
    if (!k) throw new Error(`unknown knowledge ${knowledgeId}`);
    if (k.status !== 'VERIFIED' && k.status !== 'SOURCE_BACKED') throw new Error(`refusing to promote ${k.status} knowledge to the global store`);
    return this.addKnowledge({ scope: 'global', kind: String(k.kind), title: String(k.title), content: String(k.content), status: String(k.status), source: String(k.source), provenance: { promotedFrom: knowledgeId, original: JSON.parse(String(k.provenance_json)) } });
  }

  // ─── Failure memory ───────────────────────────────────────────────────────────
  addFailure(f: { researchId: string; branchId?: string; kind: string; description: string; reason: string; verificationStatus: string; retryConditions?: string; related?: string[] }): string {
    const id = newId('fail');
    const signature = failureSignature(f.description);
    this.tx(() => {
      this.insert('failures', { id, research_id: f.researchId, branch_id: f.branchId ?? null, kind: f.kind, description: f.description, reason: f.reason, verification_status: f.verificationStatus, retry_conditions: f.retryConditions ?? null, signature, related_json: JSON.stringify(f.related ?? []), created_at: nowIso() });
      this.run('INSERT INTO failures_fts (id, description, reason) VALUES (?,?,?)', id, f.description, f.reason);
    });
    return id;
  }

  addLiterature(researchId: string | null, rec: { paperId: string; title: string; doi: string | null; arxivId: string | null; source: string; verification: string; accessStatus: string; abstract: string | null }, json: unknown): string {
    const dup = this.get<{ id: string }>(`SELECT id FROM literature WHERE (research_id IS ? ) AND ((doi IS NOT NULL AND lower(doi) = lower(?)) OR (arxiv_id IS NOT NULL AND arxiv_id = ?) OR lower(title) = lower(?))`, researchId, rec.doi, rec.arxivId, rec.title);
    if (dup) return dup.id;
    const id = newId('lit');
    this.tx(() => {
      this.insert('literature', { id, research_id: researchId, title: rec.title, doi: rec.doi, arxiv_id: rec.arxivId, source: rec.source, verification: rec.verification, access_status: rec.accessStatus, json: JSON.stringify(json), created_at: nowIso() });
      this.run('INSERT INTO literature_fts (id, title, body) VALUES (?,?,?)', id, rec.title, rec.abstract ?? '');
    });
    return id;
  }

  recordUsage(u: { researchId?: string; provider: string; model?: string; slot?: string; tokens: number; costUsd: number; limitStatus?: string; billing: string }): void {
    this.insert('usage', { id: newId('use'), research_id: u.researchId ?? null, provider: u.provider, model: u.model ?? null, slot: u.slot ?? null, tokens: u.tokens, cost_usd: u.costUsd, limit_status: u.limitStatus ?? null, billing: u.billing, ts: nowIso() });
  }
}

/** Order-insensitive signature of a failed approach: sorted significant words. Used to detect re-tries of equivalent failed routes. */
export function failureSignature(text: string): string {
  const stop = new Set(['the', 'a', 'an', 'of', 'to', 'and', 'or', 'by', 'for', 'is', 'that', 'we', 'on', 'in', 'with', 'use', 'using', 'via', 'then', 'this', 'it']);
  const words = [...new Set(text.toLowerCase().replace(/[^a-z0-9α-ω\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !stop.has(w)))].sort();
  return words.slice(0, 24).join(' ');
}

function pidAlive(pid: number): boolean { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; } }

function toSql(v: unknown): unknown {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v !== null && typeof v === 'object') return JSON.stringify(v);
  return v;
}
