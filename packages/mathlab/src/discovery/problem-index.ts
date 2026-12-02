/**
 * Open-problem index for research discovery. Built from licensed public sources (e.g. google-deepmind/formal-conjectures,
 * Apache-2.0). A problem in the index is a QUESTION: it is never a theorem and never enters the trusted knowledge bank,
 * and any candidate answer or proof recorded by the source stays outside the experience library. The recorded status is
 * the source's own claim at its commit; MathLab re-checks openness against the literature before research starts.
 */
import type { MemoryStore, Row } from '../memory/db.ts';
import { nowIso } from '../util/core.ts';

export type IndexStatus = 'OPEN' | 'SOLVED' | 'PARTIAL' | 'UNKNOWN';
export interface IndexedProblem {
  id: string; source: string; sourceCommit: string; path: string; title: string; statement: string; formalStatement: string | null;
  domain: string; ams: string[]; status: IndexStatus; references: string[]; license: string; attribution: string;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS problem_index (
  id TEXT PRIMARY KEY, source TEXT NOT NULL, source_commit TEXT NOT NULL, path TEXT NOT NULL, title TEXT NOT NULL, statement TEXT NOT NULL,
  formal_statement TEXT, domain TEXT NOT NULL, ams_json TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL, refs_json TEXT NOT NULL DEFAULT '[]',
  license TEXT NOT NULL, attribution TEXT NOT NULL, imported_at TEXT NOT NULL, rechecked_at TEXT, recheck_status TEXT);
CREATE VIRTUAL TABLE IF NOT EXISTS problem_index_fts USING fts5(id UNINDEXED, title, statement, tokenize='unicode61');
`;
export function ensureProblemIndex(store: MemoryStore): void { store.db.exec(SCHEMA); }

export function upsertProblems(store: MemoryStore, items: IndexedProblem[]): { added: number; updated: number; unchanged: number } {
  ensureProblemIndex(store); const rep = { added: 0, updated: 0, unchanged: 0 };
  store.tx(() => {
    for (const p of items) {
      const cur = store.get<Row>('SELECT status, statement, domain FROM problem_index WHERE id = ?', p.id);
      if (cur && cur.status === p.status && cur.statement === p.statement && cur.domain === p.domain) { rep.unchanged++; continue; }
      store.run('DELETE FROM problem_index WHERE id = ?', p.id); store.run('DELETE FROM problem_index_fts WHERE id = ?', p.id);
      store.insert('problem_index', { id: p.id, source: p.source, source_commit: p.sourceCommit, path: p.path, title: p.title, statement: p.statement, formal_statement: p.formalStatement, domain: p.domain, ams_json: JSON.stringify(p.ams), status: p.status, refs_json: JSON.stringify(p.references), license: p.license, attribution: p.attribution, imported_at: nowIso() });
      store.run('INSERT INTO problem_index_fts (id, title, statement) VALUES (?,?,?)', p.id, p.title, p.statement);
      if (cur) rep.updated++; else rep.added++;
    }
  });
  return rep;
}

const toProblem = (r: Row): IndexedProblem => ({ id: String(r.id), source: String(r.source), sourceCommit: String(r.source_commit), path: String(r.path), title: String(r.title), statement: String(r.statement), formalStatement: (r.formal_statement as string) ?? null, domain: String(r.domain), ams: JSON.parse(String(r.ams_json)), status: r.status as IndexStatus, references: JSON.parse(String(r.refs_json)), license: String(r.license), attribution: String(r.attribution) });

export function searchProblems(store: MemoryStore, q: { text?: string; domain?: string; status?: IndexStatus; limit?: number }): IndexedProblem[] {
  ensureProblemIndex(store);
  const limit = q.limit ?? 20;
  const where = ['1=1']; const args: unknown[] = [];
  if (q.domain) { where.push('p.domain = ?'); args.push(q.domain); }
  if (q.status) { where.push('p.status = ?'); args.push(q.status); }
  const terms = (q.text ?? '').toLowerCase().match(/[a-z0-9]{3,}/g)?.slice(0, 12) ?? [];
  if (terms.length) {
    const fts = terms.map((t) => `"${t}"`).join(' OR ');
    return store.all<Row>(`SELECT p.* FROM problem_index_fts f JOIN problem_index p ON p.id = f.id WHERE problem_index_fts MATCH ? AND ${where.join(' AND ')} ORDER BY bm25(problem_index_fts) LIMIT ?`, fts, ...args, limit).map(toProblem);
  }
  return store.all<Row>(`SELECT p.* FROM problem_index p WHERE ${where.join(' AND ')} ORDER BY p.id LIMIT ?`, ...args, limit).map(toProblem);
}
export function problemStats(store: MemoryStore): { total: number; byStatus: Record<string, number>; byDomain: Record<string, number>; bySource: Record<string, number> } {
  ensureProblemIndex(store);
  const agg = (col: string) => Object.fromEntries(store.all<{ k: string; n: number }>(`SELECT ${col} AS k, COUNT(*) AS n FROM problem_index GROUP BY ${col}`).map((r) => [r.k, r.n]));
  return { total: Number(store.get<{ n: number }>('SELECT COUNT(*) AS n FROM problem_index')?.n ?? 0), byStatus: agg('status'), byDomain: agg('domain'), bySource: agg('source') };
}
export function markRechecked(store: MemoryStore, id: string, status: string): void { ensureProblemIndex(store); store.run('UPDATE problem_index SET rechecked_at = ?, recheck_status = ? WHERE id = ?', nowIso(), status, id); }
