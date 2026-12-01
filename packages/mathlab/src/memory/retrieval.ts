/**
 * Hybrid retrieval (spec §11.9): FTS5 full text, exact id / math-symbol match, a local
 * lexical vector (hashed TF-IDF — NOT a neural embedding; labelled as such), proof-graph
 * neighbourhood and failure-route similarity. Everything is local; no data leaves the machine.
 */
import type { MemoryStore, Row } from './db.ts';
import { failureSignature } from './db.ts';

export interface Hit { id: string; table: string; title: string; text: string; status?: string; score: number; via: string[] }

const DIM = 512;
export function lexicalVector(text: string): Float32Array {
  const v = new Float32Array(DIM);
  const toks = text.toLowerCase().match(/[a-z0-9]+|[^\s\w]/g) ?? [];
  for (let i = 0; i < toks.length; i++) {
    for (const g of [toks[i], i + 1 < toks.length ? `${toks[i]}_${toks[i + 1]}` : null]) {
      if (!g) continue;
      let h = 2166136261;
      for (let j = 0; j < g.length; j++) h = Math.imul(h ^ g.charCodeAt(j), 16777619);
      v[(h >>> 0) % DIM] += 1;
    }
  }
  let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1;
  for (let i = 0; i < DIM; i++) v[i] /= n;
  return v;
}
export const cosine = (a: Float32Array, b: Float32Array): number => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

function ftsQuery(q: string): string {
  const terms = q.replace(/["*():^]/g, ' ').split(/\s+/).filter((t) => t.length > 1).slice(0, 12);
  return terms.length ? terms.map((t) => `"${t}"`).join(' OR ') : '""';
}

export class Retriever {
  constructor(private readonly store: MemoryStore) {}

  knowledge(query: string, opts: { researchId?: string; statuses?: string[]; limit?: number } = {}): Hit[] {
    const limit = opts.limit ?? 10;
    const statuses = opts.statuses ?? ['VERIFIED', 'SOURCE_BACKED'];
    const hits = new Map<string, Hit>();
    const scopeSql = `(k.scope = 'global' OR k.research_id = ?)`;
    // 1) exact id or exact symbol/phrase
    for (const r of this.store.all<Row>(`SELECT k.* FROM knowledge k WHERE ${scopeSql} AND (k.id = ? OR instr(k.content, ?) > 0) LIMIT ?`, opts.researchId ?? null, query, query, limit)) add(hits, r, 'knowledge', 3, 'exact');
    // 2) FTS5
    try {
      for (const r of this.store.all<Row>(`SELECT k.*, bm25(knowledge_fts) AS s FROM knowledge_fts JOIN knowledge k ON k.id = knowledge_fts.id WHERE knowledge_fts MATCH ? AND ${scopeSql} ORDER BY s LIMIT ?`, ftsQuery(query), opts.researchId ?? null, limit * 2)) add(hits, r, 'knowledge', 2 / (1 + Math.abs(Number(r.s))), 'fts5');
    } catch { /* malformed query → skip FTS */ }
    // 3) lexical vector over candidates in scope
    const qv = lexicalVector(query);
    for (const r of this.store.all<Row>(`SELECT k.* FROM knowledge k WHERE ${scopeSql} ORDER BY created_at DESC LIMIT 500`, opts.researchId ?? null)) {
      const s = cosine(qv, lexicalVector(`${r.title} ${r.content}`));
      if (s > 0.25) add(hits, r, 'knowledge', s, 'lexical-vector');
    }
    return [...hits.values()].filter((h) => statuses.includes(h.status ?? '')).sort((a, b) => b.score - a.score).slice(0, limit);
  }

  /** Failure routes similar to a proposed approach (signature Jaccard + FTS). */
  similarFailures(researchId: string, approach: string, limit = 8): Hit[] {
    const sig = new Set(failureSignature(approach).split(' ').filter(Boolean));
    const out: Hit[] = [];
    for (const r of this.store.all<Row>('SELECT * FROM failures WHERE research_id = ? ORDER BY created_at DESC LIMIT 400', researchId)) {
      const other = new Set(String(r.signature).split(' ').filter(Boolean));
      const inter = [...sig].filter((w) => other.has(w)).length;
      const jac = inter / (sig.size + other.size - inter || 1);
      if (jac > 0.2) out.push({ id: String(r.id), table: 'failures', title: String(r.kind), text: `${r.description} — failed because: ${r.reason}${r.retry_conditions ? ` (retry only if: ${r.retry_conditions})` : ''}`, status: String(r.verification_status), score: jac, via: ['failure-signature'] });
    }
    try {
      for (const r of this.store.all<Row>('SELECT f.*, bm25(failures_fts) AS s FROM failures_fts JOIN failures f ON f.id = failures_fts.id WHERE failures_fts MATCH ? AND f.research_id = ? ORDER BY s LIMIT ?', ftsQuery(approach), researchId, limit)) {
        if (!out.some((h) => h.id === r.id)) out.push({ id: String(r.id), table: 'failures', title: String(r.kind), text: `${r.description} — failed because: ${r.reason}`, status: String(r.verification_status), score: 0.3, via: ['fts5'] });
      }
    } catch { /* ignore */ }
    return out.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  allFailures(researchId: string, limit = 30): Hit[] {
    return this.store.all<Row>('SELECT * FROM failures WHERE research_id = ? ORDER BY created_at DESC LIMIT ?', researchId, limit)
      .map((r) => ({ id: String(r.id), table: 'failures', title: String(r.kind), text: `${r.description} — failed because: ${r.reason}${r.retry_conditions ? ` (retry only if: ${r.retry_conditions})` : ''}`, status: String(r.verification_status), score: 1, via: ['recent'] }));
  }

  literature(query: string, researchId: string | null, limit = 10): Hit[] {
    const out: Hit[] = [];
    try {
      for (const r of this.store.all<Row>('SELECT l.*, bm25(literature_fts) AS s FROM literature_fts JOIN literature l ON l.id = literature_fts.id WHERE literature_fts MATCH ? AND (l.research_id IS ? OR l.research_id IS NULL) ORDER BY s LIMIT ?', ftsQuery(query), researchId, limit)) {
        out.push({ id: String(r.id), table: 'literature', title: String(r.title), text: String(JSON.parse(String(r.json)).abstract ?? ''), status: String(r.verification), score: 1 / (1 + Math.abs(Number(r.s))), via: ['fts5'] });
      }
    } catch { /* ignore */ }
    return out;
  }

  /** FTS hits first, then the research's most recent records, so relevant sources are never silently absent. */
  literatureForContext(query: string, researchId: string, limit = 8): Hit[] {
    const out = this.literature(query, researchId, limit);
    if (out.length < limit) {
      for (const r of this.store.all<Row>('SELECT * FROM literature WHERE research_id = ? ORDER BY created_at DESC LIMIT ?', researchId, limit * 2)) {
        if (out.length >= limit) break;
        if (!out.some((h) => h.id === r.id)) out.push({ id: String(r.id), table: 'literature', title: String(r.title), text: String(JSON.parse(String(r.json)).abstract ?? ''), status: String(r.verification), score: 0.1, via: ['recent'] });
      }
    }
    return out;
  }

  /** Near-duplicate detection between candidate approaches (stagnation signal). */
  static similarity(a: string, b: string): number { return cosine(lexicalVector(a), lexicalVector(b)); }
}

function add(hits: Map<string, Hit>, r: Row, table: string, score: number, via: string): void {
  const id = String(r.id);
  const h = hits.get(id);
  if (h) { h.score += score; if (!h.via.includes(via)) h.via.push(via); return; }
  hits.set(id, { id, table, title: String(r.title), text: String(r.content), status: String(r.status), score, via: [via] });
}
