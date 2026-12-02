/**
 * Persistent Mathematical Experience Library.
 *
 * One source of truth: the `experiences` table in the MathLab SQLite store. Markdown (markdown.ts) is a
 * regenerable, human-readable projection of it with stable ids, hashes and versions — never a second fact base.
 *
 * Experience is DISTILLED deterministically from records MathLab already keeps (no extra model calls):
 * the Research Hypergraph (established / refuted statements, formal proofs, counterexamples), strategy outcomes,
 * failure memory and review issues. Verification status is always derived from recorded evidence:
 *   hypergraph FORMAL → FORMALLY_VERIFIED, COMPUTATIONAL → EXACT_COMPUTATION, SOURCE → SOURCE_BACKED,
 *   REVIEWED → RIGOROUS_PROOF_REVIEWED (reviewed, NOT machine-checked or peer-reviewed), anything else → UNVERIFIED.
 * Trusted knowledge follows the existing promotion policy (MemoryStore.promoteToGlobal): only FORMALLY_VERIFIED,
 * EXACT_COMPUTATION and SOURCE_BACKED. Everything else is a research lead, never a known result.
 */
import type { MemoryStore, Row } from '../memory/db.ts';
import { ResearchHypergraph, type HgNode, HG_SCHEMA } from '../memory/hypergraph.ts';
import { KnowledgeBanks } from '../memory/knowledge-banks.ts';
import { canonicalJson, nowIso, sha256 } from '../util/core.ts';

export const EXP_STATUSES = ['FORMALLY_VERIFIED', 'EXACT_COMPUTATION', 'RIGOROUS_PROOF_REVIEWED', 'SOURCE_BACKED', 'CONDITIONAL', 'HEURISTIC', 'UNVERIFIED', 'REFUTED'] as const;
export type ExpStatus = (typeof EXP_STATUSES)[number];
/** Existing trusted-knowledge policy: formal, exact computation or source-backed. */
export const TRUSTED: ReadonlySet<ExpStatus> = new Set(['FORMALLY_VERIFIED', 'EXACT_COMPUTATION', 'SOURCE_BACKED']);

export const EXP_CATEGORIES = ['theorem', 'lemma', 'proven-method', 'failed-method', 'counterexample', 'computation-technique', 'search-algorithm', 'search-reduction', 'reduction', 'dead-end', 'lean-experience', 'review-error', 'known-literature', 'open-problem', 'transferable'] as const;
export type ExpCategory = (typeof EXP_CATEGORIES)[number];

export const DOMAINS: Record<string, { code: string; title: string; match: RegExp }> = {
  'number-theory': { code: 'NT', title: 'Number Theory', match: /number theor|prime|divis|arithmetic function|diophant|modular|sigma|σ|totient|oeis|egyptian|unit fraction|erd[őo]s.straus|quadratic form|congruen|zeckendorf|integer sequence/i },
  logic: { code: 'LO', title: 'Logic & Proof Complexity', match: /proof complexity|resolution|nullstellensatz|polynomial calculus|frege|proof system|pigeonhole principle|sat solver|cnf|drat/i },
  'graph-theory': { code: 'GT', title: 'Graph Theory', match: /graph|hypercube|hamilton|degree.diameter|coloring|colouring|matching|vertex|vertices|edge/i },
  combinatorics: { code: 'CO', title: 'Combinatorics', match: /combinat|count|permut|partition|ramsey|hypergraph|design|code[s ]|coding theory|signotope|extremal|happy ending|property b/i },
  analysis: { code: 'AN', title: 'Analysis', match: /analy|limit|series|integral|continu|real|complex|calculus|continued fraction|asymptotic/i },
  algebra: { code: 'AL', title: 'Algebra', match: /algebra|group|ring|field|matrix|linear|polynom|ideal|module/i },
  geometry: { code: 'GE', title: 'Geometry', match: /geometr|topolog|triang|euclid|manifold|convex/i },
  probability: { code: 'PR', title: 'Probability', match: /probab|random|stochast|expect|measure/i },
  'formal-methods': { code: 'FM', title: 'Formal Theorem Proving', match: /\blean\b|mathlib|tactic|formaliz|formalis/i },
  general: { code: 'GN', title: 'General', match: /$^/ },
};
const STOP = new Set('the and for with that this from into onto over under than then whether every each some any all has have had are was were been being which who whom whose what when where why how not but nor also only such its their there these those our your his her its one two three open subproblem research project original problem prove show shows proof proved true false holds hold given let suppose assume statement conjecture result results case cases solution solutions solve exists exist integer integers number numbers positive natural real complex function functions set sets let mathrm mathbb cdot implies iff frac left right text quad pmod mod equiv leq geq neq sum prod ldots dots'.split(' '));
/** Content terms of a query: words and LaTeX command names (\sigma → sigma), minus generic words; at most 16. */
export function queryTerms(text: string): string[] {
  const words = text.toLowerCase().replace(/\\([a-z]+)/g, ' $1 ').replace(/[^a-z0-9\u00c0-\u024f]+/g, ' ').split(' ').filter((t) => t.length > 2 && !STOP.has(t) && !/^\d+$/.test(t));
  return [...new Set(words)].slice(0, 16);
}

/** Terms that are mathematical in the query: LaTeX command names, words inside $…$, OEIS ids. */
export function mathTerms(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/\\([a-zA-Z]{3,})/g)) if (!STOP.has(m[1]!.toLowerCase())) out.add(m[1]!.toLowerCase());
  for (const m of text.matchAll(/\$([^$]+)\$/g)) for (const w of queryTerms(m[1]!)) out.add(w);
  for (const m of text.matchAll(/\bA\d{6}\b/g)) out.add(m[0].toLowerCase());
  return out;
}

export function detectDomain(text: string): string {
  for (const [k, d] of Object.entries(DOMAINS)) if (k !== 'general' && d.match.test(text)) return k;
  return 'general';
}

export interface Experience {
  id: string; key: string; version: number; title: string; category: ExpCategory; domain: string; tags: string[];
  sourceResearch: string | null; sourceTitle: string | null; statement: string; conditions: string; method: string; justification: string;
  limitations: string; related: string[]; sources: string[]; verification: ExpStatus; claimedVerification: ExpStatus | null;
  evidence: Record<string, unknown>; leanTheorem: string | null; createdAt: string; lastVerifiedAt: string | null; supersedes: string | null;
  revokedAt: string | null; revokeReason: string | null; needsReview: boolean; contentHash: string; origin: 'distilled' | 'imported' | 'manual' | 'seed'; nodeId: string | null;
}
export type ExperienceDraft = Omit<Experience, 'id' | 'version' | 'createdAt' | 'lastVerifiedAt' | 'supersedes' | 'revokedAt' | 'revokeReason' | 'needsReview' | 'contentHash' | 'claimedVerification'> & { claimedVerification?: ExpStatus | null };

const SCHEMA = `
CREATE TABLE IF NOT EXISTS experiences (
  id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE, version INTEGER NOT NULL, title TEXT NOT NULL, category TEXT NOT NULL, domain TEXT NOT NULL,
  tags_json TEXT NOT NULL, source_research TEXT, source_title TEXT, statement TEXT NOT NULL, conditions TEXT NOT NULL, method TEXT NOT NULL,
  justification TEXT NOT NULL, limitations TEXT NOT NULL, related_json TEXT NOT NULL, sources_json TEXT NOT NULL, verification TEXT NOT NULL,
  claimed_verification TEXT, evidence_json TEXT NOT NULL, lean_theorem TEXT, created_at TEXT NOT NULL, last_verified_at TEXT, supersedes TEXT,
  revoked_at TEXT, revoke_reason TEXT, needs_review INTEGER NOT NULL DEFAULT 0, content_hash TEXT NOT NULL, origin TEXT NOT NULL, node_id TEXT);
CREATE INDEX IF NOT EXISTS experiences_domain ON experiences(domain, category);
CREATE INDEX IF NOT EXISTS experiences_node ON experiences(node_id);
CREATE TABLE IF NOT EXISTS experience_versions (id TEXT NOT NULL, version INTEGER NOT NULL, json TEXT NOT NULL, archived_at TEXT NOT NULL, PRIMARY KEY (id, version));
CREATE TABLE IF NOT EXISTS experience_uses (exp_id TEXT NOT NULL, research_id TEXT NOT NULL, purpose TEXT NOT NULL, used_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS experience_links (src TEXT NOT NULL, dst TEXT NOT NULL, type TEXT NOT NULL, PRIMARY KEY (src, dst, type));
CREATE VIRTUAL TABLE IF NOT EXISTS experiences_fts USING fts5(id UNINDEXED, title, body, tags, tokenize='unicode61');
`;

const levelToStatus = (level: string | null | undefined): ExpStatus =>
  level === 'FORMAL' ? 'FORMALLY_VERIFIED' : level === 'COMPUTATIONAL' ? 'EXACT_COMPUTATION' : level === 'SOURCE' || level === 'GIVEN' ? 'SOURCE_BACKED' : level === 'REVIEWED' ? 'RIGOROUS_PROOF_REVIEWED' : 'UNVERIFIED';
const canon = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();

export function contentHash(d: Partial<Experience>): string {
  return sha256(canonicalJson({ title: d.title, category: d.category, domain: d.domain, tags: d.tags, statement: d.statement, conditions: d.conditions, method: d.method, justification: d.justification, limitations: d.limitations, related: d.related, sources: d.sources, verification: d.verification, evidence: d.evidence, leanTheorem: d.leanTheorem }));
}

export class ExperienceLibrary {
  constructor(readonly store: MemoryStore) { store.db.exec(HG_SCHEMA); store.db.exec(SCHEMA); }

  // ─── Rows ────────────────────────────────────────────────────────────────────
  private fromRow(r: Row): Experience {
    return {
      id: String(r.id), key: String(r.key), version: Number(r.version), title: String(r.title), category: r.category as ExpCategory, domain: String(r.domain),
      tags: JSON.parse(String(r.tags_json)), sourceResearch: (r.source_research as string) ?? null, sourceTitle: (r.source_title as string) ?? null,
      statement: String(r.statement), conditions: String(r.conditions), method: String(r.method), justification: String(r.justification), limitations: String(r.limitations),
      related: JSON.parse(String(r.related_json)), sources: JSON.parse(String(r.sources_json)), verification: r.verification as ExpStatus,
      claimedVerification: (r.claimed_verification as ExpStatus) ?? null, evidence: JSON.parse(String(r.evidence_json)), leanTheorem: (r.lean_theorem as string) ?? null,
      createdAt: String(r.created_at), lastVerifiedAt: (r.last_verified_at as string) ?? null, supersedes: (r.supersedes as string) ?? null,
      revokedAt: (r.revoked_at as string) ?? null, revokeReason: (r.revoke_reason as string) ?? null, needsReview: !!r.needs_review, contentHash: String(r.content_hash),
      origin: r.origin as Experience['origin'], nodeId: (r.node_id as string) ?? null,
    };
  }
  get(id: string): Experience | undefined { const r = this.store.get<Row>('SELECT * FROM experiences WHERE id = ?', id); return r ? this.fromRow(r) : undefined; }
  byKey(key: string): Experience | undefined { const r = this.store.get<Row>('SELECT * FROM experiences WHERE key = ?', key); return r ? this.fromRow(r) : undefined; }
  list(f: { category?: string; domain?: string; verification?: string; includeRevoked?: boolean; research?: string } = {}): Experience[] {
    const w: string[] = []; const p: unknown[] = [];
    if (f.category) { w.push('category = ?'); p.push(f.category); }
    if (f.domain) { w.push('domain = ?'); p.push(f.domain); }
    if (f.verification) { w.push('verification = ?'); p.push(f.verification); }
    if (f.research) { w.push('source_research = ?'); p.push(f.research); }
    if (!f.includeRevoked) w.push('revoked_at IS NULL');
    return this.store.all<Row>(`SELECT * FROM experiences ${w.length ? `WHERE ${w.join(' AND ')}` : ''} ORDER BY domain, id`, ...p).map((r) => this.fromRow(r));
  }
  versions(id: string): Experience[] { return this.store.all<{ json: string }>('SELECT json FROM experience_versions WHERE id = ? ORDER BY version', id).map((r) => JSON.parse(r.json)); }
  uses(id: string): Row[] { return this.store.all('SELECT research_id, purpose, used_at FROM experience_uses WHERE exp_id = ? ORDER BY used_at DESC', id); }

  private nextId(domain: string): string {
    const code = DOMAINS[domain]?.code ?? 'GN';
    const max = this.store.all<{ id: string }>("SELECT id FROM experiences WHERE id LIKE ?", `EXP-${code}-%`).reduce((m, r) => Math.max(m, Number(r.id.split('-')[2]) || 0), 0);
    return `EXP-${code}-${String(max + 1).padStart(4, '0')}`;
  }

  /** Insert a new entry, or a new version when the content changed; touching unchanged entries only refreshes last_verified_at. */
  upsert(d: ExperienceDraft, opts: { verifiedNow?: boolean } = {}): { id: string; action: 'created' | 'versioned' | 'unchanged' } {
    const key = d.key;
    const hash = contentHash(d);
    const ts = nowIso();
    const cur = this.byKey(key);
    if (cur && cur.contentHash === hash && !cur.revokedAt) {
      if (opts.verifiedNow) this.store.run('UPDATE experiences SET last_verified_at = ? WHERE id = ?', ts, cur.id);
      return { id: cur.id, action: 'unchanged' };
    }
    const body = [d.statement, d.method, d.conditions, d.justification, d.limitations].join('\n');
    return this.store.tx(() => {
      if (!cur) {
        const id = this.nextId(d.domain);
        this.store.insert('experiences', this.toRow({ ...d, id, version: 1, createdAt: ts, lastVerifiedAt: TRUSTED.has(d.verification) ? ts : null, supersedes: null, revokedAt: null, revokeReason: null, needsReview: false, contentHash: hash, claimedVerification: d.claimedVerification ?? null }));
        this.store.run('INSERT INTO experiences_fts (id, title, body, tags) VALUES (?,?,?,?)', id, d.title, body, d.tags.join(' '));
        return { id, action: 'created' as const };
      }
      this.store.run('INSERT OR REPLACE INTO experience_versions (id, version, json, archived_at) VALUES (?,?,?,?)', cur.id, cur.version, JSON.stringify(cur), ts);
      const next: Experience = { ...cur, ...d, id: cur.id, version: cur.version + 1, createdAt: cur.createdAt, lastVerifiedAt: TRUSTED.has(d.verification) ? ts : cur.lastVerifiedAt, supersedes: `${cur.id}@v${cur.version}`, revokedAt: cur.revokedAt, revokeReason: cur.revokeReason, needsReview: false, contentHash: hash, claimedVerification: d.claimedVerification ?? null };
      // A revoked entry never silently becomes trusted again: only an explicit unrevoke does that.
      if (cur.revokedAt) next.verification = 'REFUTED';
      this.store.run('DELETE FROM experiences WHERE id = ?', cur.id);
      this.store.insert('experiences', this.toRow(next));
      this.store.run('DELETE FROM experiences_fts WHERE id = ?', cur.id);
      this.store.run('INSERT INTO experiences_fts (id, title, body, tags) VALUES (?,?,?,?)', cur.id, next.title, body, next.tags.join(' '));
      return { id: cur.id, action: 'versioned' as const };
    });
  }
  private toRow(e: Experience): Row {
    return {
      id: e.id, key: e.key, version: e.version, title: e.title, category: e.category, domain: e.domain, tags_json: JSON.stringify(e.tags), source_research: e.sourceResearch,
      source_title: e.sourceTitle, statement: e.statement, conditions: e.conditions, method: e.method, justification: e.justification, limitations: e.limitations,
      related_json: JSON.stringify(e.related), sources_json: JSON.stringify(e.sources), verification: e.verification, claimed_verification: e.claimedVerification,
      evidence_json: JSON.stringify(e.evidence), lean_theorem: e.leanTheorem, created_at: e.createdAt, last_verified_at: e.lastVerifiedAt, supersedes: e.supersedes,
      revoked_at: e.revokedAt, revoke_reason: e.revokeReason, needs_review: e.needsReview ? 1 : 0, content_hash: e.contentHash, origin: e.origin, node_id: e.nodeId,
    };
  }
  link(src: string, dst: string, type: 'depends-on' | 'generalizes' | 'related'): void { this.store.run('INSERT OR IGNORE INTO experience_links (src, dst, type) VALUES (?,?,?)', src, dst, type); }
  recordUse(expId: string, researchId: string, purpose: string): void { this.store.insert('experience_uses', { exp_id: expId, research_id: researchId, purpose, used_at: nowIso() }); }

  // ─── Revocation ──────────────────────────────────────────────────────────────
  /**
   * A result turned out to be wrong: revoke trust, keep history, flag dependents, propagate through the hypergraph
   * (existing invalidation: dependents lose establishment and become NEEDS_REVERIFICATION) and the knowledge banks.
   */
  revoke(id: string, reason: string, opts: { counterexample?: { statement: string; level: 'COMPUTATIONAL' | 'FORMAL'; ref?: string } } = {}): { flagged: string[]; hypergraphChanged: string[] } {
    if (!reason.trim()) throw new Error('a revocation needs a reason');
    const e = this.get(id); if (!e) throw new Error(`unknown experience ${id}`);
    const ts = nowIso();
    let changed: string[] = [];
    this.store.tx(() => {
      this.store.run('INSERT OR REPLACE INTO experience_versions (id, version, json, archived_at) VALUES (?,?,?,?)', e.id, e.version, JSON.stringify(e), ts);
      this.store.run("UPDATE experiences SET revoked_at = ?, revoke_reason = ?, verification = 'REFUTED', version = version + 1, supersedes = ? WHERE id = ?", ts, reason, `${e.id}@v${e.version}`, e.id);
    });
    if (e.nodeId && this.store.get('SELECT 1 FROM hg_nodes WHERE id = ?', e.nodeId)) {
      new KnowledgeBanks(this.store).revoke(e.nodeId, reason);
      const node = this.store.get<HgNode>('SELECT * FROM hg_nodes WHERE id = ?', e.nodeId)!;
      const g = new ResearchHypergraph(this.store, node.research_id);
      if (opts.counterexample) changed = g.refute(e.nodeId, opts.counterexample).changed;
      else if (node.status !== 'REFUTED' && node.status !== 'SUPERSEDED') {
        this.store.run("UPDATE hg_nodes SET direct_level = 'NONE', direct_ref = NULL, updated_at = ? WHERE id = ?", ts, e.nodeId);
        changed = g.recompute([e.nodeId]);
      }
    }
    // Experiences that depend on it (links, same hypergraph lineage, related ids, or nodes the hypergraph just invalidated).
    const deps = new Set<string>(this.store.all<{ src: string }>('SELECT src FROM experience_links WHERE dst = ?', id).map((r) => r.src));
    for (const x of this.list({ includeRevoked: false })) if (x.id !== id && (x.related.includes(id) || (x.nodeId && changed.includes(x.nodeId)))) deps.add(x.id);
    for (const d of deps) this.store.run('UPDATE experiences SET needs_review = 1 WHERE id = ?', d);
    return { flagged: [...deps], hypergraphChanged: changed };
  }

  // ─── Retrieval (bounded, provenance-carrying) ────────────────────────────────
  /** Rank by mathematical applicability first (domain, signature/statement identity, trust), text similarity second. */
  retrieve(q: { text: string; domain?: string; tags?: string[]; canonHashes?: string[]; limit?: number; includeLeads?: boolean; profile?: 'default' | 'clean-eval' }): Array<Experience & { score: number; why: string[] }> {
    const limit = q.limit ?? 8;
    const scored = new Map<string, { e: Experience; score: number; why: string[] }>();
    const add = (e: Experience, s: number, why: string) => { const cur = scored.get(e.id) ?? { e, score: 0, why: [] }; cur.score += s; cur.why.push(why); scored.set(e.id, cur); };
    const terms = queryTerms(q.text);
    if (terms.length) {
      try {
        // A text match must share enough distinct content terms with the query (one shared generic word is not relevance).
        const need = terms.length >= 6 ? 3 : terms.length >= 3 ? 2 : 1;
        // …except a rare mathematical term (a LaTeX command name, a word inside $…$, an OEIS id), which is relevant alone.
        const math = mathTerms(q.text);
        const total = Number(this.store.get<{ n: number }>('SELECT COUNT(*) AS n FROM experiences')?.n ?? 0) || 1;
        const rare = new Set([...math].filter((t) => { try { const df = Number(this.store.get<{ n: number }>('SELECT COUNT(*) AS n FROM experiences_fts WHERE experiences_fts MATCH ?', `"${t}"`)?.n ?? 0); return df > 0 && (df <= 3 || df / total < 0.05); } catch { return false; } }));
        for (const r of this.store.all<Row & { s: number }>('SELECT e.*, bm25(experiences_fts) AS s FROM experiences_fts JOIN experiences e ON e.id = experiences_fts.id WHERE experiences_fts MATCH ? AND e.revoked_at IS NULL LIMIT 120', terms.map((t) => `"${t}"`).join(' OR '))) {
          const hay = `${r.title} ${r.statement} ${r.tags_json}`.toLowerCase().replace(/\\([a-z]+)/g, ' $1 ');
          const shared = terms.filter((t) => new RegExp(`(^|[^a-z0-9])${t}([^a-z0-9]|$)`).test(hay)).length;
          const sharedRare = terms.some((t) => rare.has(t) && new RegExp(`(^|[^a-z0-9])${t}([^a-z0-9]|$)`).test(hay));
          if (shared >= need || sharedRare) add(this.fromRow(r), (shared / terms.length) * (1 / (1 + Math.abs(Number(r.s))) + 0.5), `text (${shared} terms)`);
        }
      } catch { /* malformed query */ }
    }
    for (const e of this.list()) {
      if (q.tags?.some((t) => e.tags.includes(t))) add(e, 1, 'tag');
      if (q.canonHashes?.length && e.evidence.canonHash && q.canonHashes.includes(String(e.evidence.canonHash))) add(e, 4, 'same statement');
      const idHit = /EXP-[A-Z]{2}-\d{4}/.exec(q.text); if (idHit && idHit[0] === e.id) add(e, 5, 'id');
    }
    // Same domain strengthens an existing match; it never makes an unrelated entry relevant on its own.
    if (q.domain) for (const x of scored.values()) if (x.e.domain === q.domain) { x.score *= 1.5; x.why.push('domain'); }
    const trustBoost = (s: ExpStatus) => (TRUSTED.has(s) ? 1.6 : s === 'RIGOROUS_PROOF_REVIEWED' ? 1.2 : s === 'REFUTED' ? 0 : 1);
    // clean-eval: evaluation runs see only MathLab's own distilled/manual experience, never externally imported knowledge.
    const allowed = (e: Experience) => q.profile !== 'clean-eval' || e.origin === 'distilled' || e.origin === 'manual';
    return [...scored.values()]
      .filter((x) => !x.e.revokedAt && allowed(x.e) && (q.includeLeads ?? true ? true : TRUSTED.has(x.e.verification)))
      .map((x) => ({ ...x.e, score: x.score * trustBoost(x.e.verification) * (x.e.needsReview ? 0.5 : 1), why: x.why }))
      .filter((x) => x.score > 0.2)
      .sort((a, b) => b.score - a.score).slice(0, limit);
  }

  stats(): { total: number; trusted: number; leads: number; revoked: number; byCategory: Record<string, number>; byDomain: Record<string, number> } {
    const all = this.list({ includeRevoked: true });
    const tally = (f: (e: Experience) => string) => all.filter((e) => !e.revokedAt).reduce<Record<string, number>>((m, e) => ({ ...m, [f(e)]: (m[f(e)] ?? 0) + 1 }), {});
    return { total: all.filter((e) => !e.revokedAt).length, trusted: all.filter((e) => !e.revokedAt && TRUSTED.has(e.verification)).length, leads: all.filter((e) => !e.revokedAt && !TRUSTED.has(e.verification)).length, revoked: all.filter((e) => e.revokedAt).length, byCategory: tally((e) => e.category), byDomain: tally((e) => e.domain) };
  }
}

export { levelToStatus, canon as canonicalText };
