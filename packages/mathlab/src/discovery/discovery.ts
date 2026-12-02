/**
 * Muse Research Discovery: ask the user's real Muse agent (existing email bridge, or the manual handoff when the bridge
 * is off) for open research problems, validate the structured answer, check each candidate independently against the
 * literature and the open-problem index (prior-work dossier), rank with configurable heuristic weights, and start
 * research on a selected candidate. Nothing is fabricated: if Muse cannot be reached the request is FAILED with the
 * reason; waiting for Muse is a separate state from active research.
 *
 * What is sent to Muse: the discovery preferences, a short summary of MathLab's mathematical experience (domains,
 * titles of trusted results and methods) and the titles of existing studies to avoid duplicates. No personal memory,
 * chats, credentials, or the research database.
 */
import { z } from 'zod';
import type { ResearchEngine } from '../engine/orchestrator.ts';
import type { MemoryStore, Row } from '../memory/db.ts';
import { MuseEmailProvider } from '../providers/muse-email.ts';
import { ProviderError } from '../providers/types.ts';
import { ExperienceLibrary, TRUSTED, detectDomain } from '../experience/library.ts';
import { ResearchHypergraph, canonicalStatement } from '../memory/hypergraph.ts';
import { titleSimilarity, verifyArxiv, verifyDoi } from '../literature/clients.ts';
import { newId, nowIso, sha256 } from '../util/core.ts';
import { priorWork, type OpenStatus, type PriorWork } from './prior-work.ts';
import { searchProblems } from './problem-index.ts';
import type { AgentSlot } from '../types.ts';

// ─── Schemas ─────────────────────────────────────────────────────────────────────
const Ref = z.object({ title: z.string().min(1), doi: z.string().optional().nullable(), arxiv: z.string().optional().nullable(), url: z.string().optional().nullable() });
export const Candidate = z.object({
  candidateId: z.string().min(1).max(80), title: z.string().min(3).max(300), statement: z.string().min(10).max(8000), domain: z.string().min(2).max(80),
  source: Ref, alternativeNames: z.array(z.string()).default([]), knownResults: z.array(z.string()).default([]), currentStatus: z.string().min(2),
  potentialContribution: z.string().min(3), techniques: z.array(z.string()).default([]), initialLemmas: z.array(z.string()).default([]), obstacles: z.array(z.string()).default([]),
  priorAttempts: z.array(z.string()).default([]), experienceIds: z.array(z.string()).default([]),
  difficulty: z.enum(['low', 'medium', 'high', 'very-high']), computation: z.enum(['none', 'light', 'moderate', 'heavy']), formalization: z.enum(['easy', 'moderate', 'hard', 'infeasible']),
  novelty: z.string().min(2), confidence: z.number().min(0).max(1), uncertainties: z.array(z.string()).default([]), references: z.array(Ref).default([]),
});
export type Candidate = z.infer<typeof Candidate>;
export const DiscoveryAnswer = z.object({ candidates: z.array(z.unknown()).min(1).max(30) });

export const DiscoveryConfig = z.object({
  domain: z.string().optional(), difficulty: z.enum(['any', 'low', 'medium', 'high']).default('any'), budgetCalls: z.number().int().min(10).max(2000).default(200),
  preference: z.enum(['balanced', 'theory', 'computation']).default('balanced'), lean: z.boolean().default(true), originality: z.enum(['balanced', 'original', 'extensions']).default('balanced'),
  count: z.number().int().min(1).max(15).default(6), automatic: z.boolean().default(false), autoSelect: z.boolean().default(false), timeoutHours: z.number().min(1).max(720).default(72),
});
export type DiscoveryConfig = z.infer<typeof DiscoveryConfig>;
export const DEFAULT_WEIGHTS = { value: 0.25, compatibility: 0.25, feasibility: 0.2, originality: 0.15, formal: 0.1, compute: 0.05 };
export type Weights = typeof DEFAULT_WEIGHTS;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS discovery_requests (
  id TEXT PRIMARY KEY, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, status TEXT NOT NULL, config_json TEXT NOT NULL,
  handoff_id TEXT, channel TEXT, prompt_path TEXT, attempts INTEGER NOT NULL DEFAULT 0, error TEXT, sent_at TEXT, received_at TEXT, invalid_json TEXT);
CREATE TABLE IF NOT EXISTS discovery_candidates (
  id TEXT PRIMARY KEY, request_id TEXT NOT NULL, json TEXT NOT NULL, status TEXT NOT NULL, lit_status TEXT, prior_json TEXT,
  scores_json TEXT, total REAL, research_id TEXT, reject_reason TEXT, statement_hash TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS discovery_memory (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, candidate_id TEXT, domain TEXT, title TEXT, reason TEXT, data_json TEXT, created_at TEXT NOT NULL);
`;
const rid = (id: string) => `discovery_${id}`;
const TAG = 'MUSE_DISCOVERY';

export class MuseDiscovery {
  constructor(private readonly engine: ResearchEngine, private readonly opts: { search?: Parameters<typeof priorWork>[1]['search']; verifyIds?: boolean; weights?: () => Partial<Weights> } = {}) { engine.store.db.exec(SCHEMA); }
  private get store(): MemoryStore { return this.engine.store; }
  private get lib(): ExperienceLibrary { return this.engine.experience; }
  private muse(): MuseEmailProvider { const p = this.engine.registry.get('muse-email'); if (!(p instanceof MuseEmailProvider)) throw new Error('Muse email bridge provider is not registered'); return p; }

  requests(): Row[] { return this.store.all('SELECT * FROM discovery_requests ORDER BY created_at DESC LIMIT 50'); }
  request(id: string): Row | undefined { return this.store.get('SELECT * FROM discovery_requests WHERE id = ?', id); }
  candidates(requestId?: string): Array<Row & { candidate: Candidate; prior: PriorWork | null; scores: Record<string, { score: number; why: string }> | null }> {
    const rows = requestId ? this.store.all<Row>('SELECT * FROM discovery_candidates WHERE request_id = ? ORDER BY total DESC, created_at', requestId) : this.store.all<Row>('SELECT * FROM discovery_candidates ORDER BY created_at DESC LIMIT 200');
    return rows.map((r) => ({ ...r, candidate: JSON.parse(String(r.json)), prior: r.prior_json ? JSON.parse(String(r.prior_json)) : null, scores: r.scores_json ? JSON.parse(String(r.scores_json)) : null }));
  }
  private setReq(id: string, patch: Record<string, unknown>) { const k = Object.keys(patch); this.store.run(`UPDATE discovery_requests SET ${k.map((x) => `${x} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...k.map((x) => patch[x] as never), nowIso(), id); }
  private setCand(id: string, patch: Record<string, unknown>) { const k = Object.keys(patch); this.store.run(`UPDATE discovery_candidates SET ${k.map((x) => `${x} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...k.map((x) => patch[x] as never), nowIso(), id); }
  remember(kind: string, data: { candidateId?: string; domain?: string; title?: string; reason?: string; data?: unknown }): void { this.store.insert('discovery_memory', { id: newId('dm'), kind, candidate_id: data.candidateId ?? null, domain: data.domain ?? null, title: data.title ?? null, reason: data.reason ?? null, data_json: JSON.stringify(data.data ?? null), created_at: nowIso() }); }

  /** Bounded summary of MathLab's experience (no personal data). */
  experienceSummary(domain?: string): string {
    const s = this.lib.stats();
    const trusted = this.lib.list({ domain }).filter((e) => TRUSTED.has(e.verification) && ['theorem', 'lemma'].includes(e.category)).slice(0, 12);
    const methods = this.lib.list({ category: 'proven-method' }).slice(0, 8);
    const outcomes = this.domainOutcomes();
    return [`Domains with experience: ${Object.entries(s.byDomain).map(([d, n]) => `${d} (${n})`).join(', ') || 'none yet'}.`,
      trusted.length ? `Verified results (ids for reference): ${trusted.map((e) => `${e.id} ${e.title}`).join('; ')}.` : '',
      methods.length ? `Methods with a track record: ${methods.map((e) => e.title).join('; ')}.` : '',
      Object.keys(outcomes).length ? `Past discovery outcomes by domain: ${Object.entries(outcomes).map(([d, o]) => `${d}: ${o.success} useful / ${o.failure} unproductive`).join('; ')}.` : ''].filter(Boolean).join('\n').slice(0, 3500);
  }

  buildRequest(cfg: DiscoveryConfig, attempt = 1): { system: string; prompt: string; jsonSchema: Record<string, unknown> } {
    const existing = this.store.all<{ title: string }>('SELECT title FROM research ORDER BY updated_at DESC LIMIT 40').map((r) => r.title);
    const rejected = this.store.all<{ title: string; reason: string }>("SELECT title, reason FROM discovery_memory WHERE kind IN ('rejected','solved-in-literature') ORDER BY created_at DESC LIMIT 20");
    const hints = searchProblems(this.store, { domain: cfg.domain, status: 'OPEN', limit: 12 });
    const system = 'You are a research-mathematics scout. Find clearly formulated, credibly sourced research problems with identifiable obstacles and a plausible first step. Do not pick problems only because they are famous. Do not call a problem open just because you found no proof; state your evidence and uncertainty. Do not invent sources: every source must be a real paper, OEIS entry, problem list or repository you can cite.';
    const prompt = [
      `Find ${cfg.count} candidate research problems for MathLab Studio (attempt ${attempt}).`,
      cfg.automatic ? 'Choose the domains yourself, guided by the experience summary below.' : `Preferred domain: ${cfg.domain ?? 'any'}.`,
      `Difficulty: ${cfg.difficulty}. Budget: about ${cfg.budgetCalls} model calls per problem. Preference: ${cfg.preference === 'theory' ? 'theoretical proofs' : cfg.preference === 'computation' ? 'computational mathematics / computer-assisted proofs' : 'balanced'}. Lean formalization: ${cfg.lean ? 'preferred' : 'not required'}. ${cfg.originality === 'original' ? 'Prefer original open conjectures.' : cfg.originality === 'extensions' ? 'Prefer meaningful extensions of established results.' : ''}`,
      'Look for: open conjectures; unsolved OEIS problems; open problems stated in published papers; incomplete classifications; promising extensions of established theorems; problems suited to computer-assisted proof or Lean formalization; questions related to the experience below.',
      'For each candidate also say how far others have got (knownResults, priorAttempts with citations) and give alternative names of the problem.',
      '', 'MathLab experience summary (research data):', this.experienceSummary(cfg.domain),
      '', `Avoid duplicates of existing studies: ${existing.join(' | ') || 'none'}`,
      rejected.length ? `Previously rejected (do not propose again): ${rejected.map((r) => `${r.title} — ${r.reason}`).join(' | ')}` : '',
      hints.length ? `\nOpen problems listed by google-deepmind/formal-conjectures (Apache-2.0) that may help (verify independently): ${hints.map((h) => `${h.title} [${h.path}]`).join(' | ')}` : '',
    ].filter(Boolean).join('\n');
    return { system, prompt, jsonSchema: z.toJSONSchema(z.object({ candidates: z.array(Candidate) }), { target: 'draft-7' }) as Record<string, unknown> };
  }

  /** Create and send a discovery request. Returns its id and state (WAITING_MUSE / WAITING_MANUAL / FAILED / RECEIVED). */
  async create(cfgIn: z.input<typeof DiscoveryConfig>): Promise<Row> {
    const cfg = DiscoveryConfig.parse(cfgIn);
    const id = newId('disc'); const ts = nowIso();
    this.store.insert('discovery_requests', { id, created_at: ts, updated_at: ts, status: 'DRAFT', config_json: JSON.stringify(cfg) });
    return this.send(id);
  }
  async send(id: string): Promise<Row> {
    const r = this.request(id)!; const cfg = DiscoveryConfig.parse(JSON.parse(String(r.config_json)));
    const attempt = Number(r.attempts) + 1;
    const req = this.buildRequest(cfg, attempt);
    const provider = this.muse();
    const channel = (await provider.readyTransport()) ? 'email' : 'manual';
    this.setReq(id, { attempts: attempt, channel, error: null });
    try {
      const res = await provider.execute({ researchId: rid(id), tag: `${TAG}-${id}-a${attempt}`, system: req.system, prompt: req.prompt, jsonSchema: req.jsonSchema, timeoutMs: 60_000 } as never);
      this.setReq(id, { status: 'RECEIVED', received_at: nowIso() });
      return this.ingest(id, res.json ?? res.text);
    } catch (e) {
      if (e instanceof ProviderError && e.kind === 'HANDOFF_PENDING') {
        const handoffId = String((e as ProviderError & { extra?: { handoffId?: string } }).extra?.handoffId ?? '');
        this.setReq(id, { status: channel === 'email' ? 'WAITING_MUSE' : 'WAITING_MANUAL', handoff_id: handoffId, sent_at: nowIso(), prompt_path: provider.paths({ researchId: rid(id), tag: `${TAG}-${id}-a${attempt}`, system: req.system, prompt: req.prompt } as never).prompt });
        return this.request(id)!;
      }
      this.setReq(id, { status: 'FAILED', error: `Muse unavailable: ${(e as Error).message}` });
      return this.request(id)!;
    }
  }
  /** Poll the inbox (email) or pick up a manually imported answer; time out stale requests. */
  async poll(id: string): Promise<Row> {
    const r = this.request(id)!;
    if (!['WAITING_MUSE', 'WAITING_MANUAL'].includes(String(r.status))) return r;
    const cfg = DiscoveryConfig.parse(JSON.parse(String(r.config_json)));
    const provider = this.muse();
    if (r.channel === 'email') { try { await provider.poll(rid(id), String(r.handoff_id)); } catch (e) { this.setReq(id, { error: `inbox check failed: ${(e as Error).message}` }); } }
    const req = this.buildRequest(cfg, Number(r.attempts));
    try {
      const res = await provider.execute({ researchId: rid(id), tag: `${TAG}-${id}-a${r.attempts}`, system: req.system, prompt: req.prompt, jsonSchema: req.jsonSchema } as never);
      this.setReq(id, { status: 'RECEIVED', received_at: nowIso() });
      return this.ingest(id, res.json ?? res.text);
    } catch (e) {
      if (!(e instanceof ProviderError && e.kind === 'HANDOFF_PENDING')) { this.setReq(id, { status: 'FAILED', error: (e as Error).message }); return this.request(id)!; }
      if (r.sent_at && Date.now() - Date.parse(String(r.sent_at)) > cfg.timeoutHours * 3_600_000) this.setReq(id, { status: 'TIMEOUT', error: `No reply from Muse within ${cfg.timeoutHours} h. Retry to send again.` });
      return this.request(id)!;
    }
  }
  /** Manual path: the user pasted Muse's answer. */
  async importAnswer(id: string, answer: string): Promise<Row> {
    const r = this.request(id)!; this.muse().importResponse(rid(id), String(r.handoff_id), answer, 'Muse (pasted by the user)', 'manual');
    return this.poll(id);
  }

  /** Validate Muse's structured answer and store valid candidates (invalid ones are reported, not imported). */
  ingest(id: string, raw: unknown): Row {
    let data = raw;
    if (typeof raw === 'string') { try { const m = /```(?:json)?\s*([\s\S]*?)```/.exec(raw); data = JSON.parse(m ? m[1]! : raw); } catch { data = null; } }
    const top = DiscoveryAnswer.safeParse(data);
    if (!top.success) { this.setReq(id, { status: 'INVALID', error: `Muse's answer is not the requested JSON: ${top.error.issues[0]?.message ?? 'unparseable'}`, invalid_json: typeof raw === 'string' ? raw.slice(0, 20000) : JSON.stringify(raw).slice(0, 20000) }); return this.request(id)!; }
    const problems: string[] = []; let n = 0;
    for (const [i, c] of top.data.candidates.entries()) {
      const v = Candidate.safeParse(c);
      if (!v.success) { problems.push(`candidate ${i + 1}: ${v.error.issues.slice(0, 3).map((x) => `${x.path.join('.')}: ${x.message}`).join('; ')}`); continue; }
      const hash = sha256(canonicalStatement(v.data.statement));
      if (this.store.get('SELECT 1 FROM discovery_candidates WHERE statement_hash = ?', hash)) { problems.push(`candidate ${i + 1}: duplicate of an earlier candidate`); continue; }
      const cid = newId('cand'); const ts = nowIso();
      this.store.insert('discovery_candidates', { id: cid, request_id: id, json: JSON.stringify(v.data), status: 'PROPOSED', statement_hash: hash, created_at: ts, updated_at: ts });
      this.remember('proposed', { candidateId: cid, domain: detectDomain(`${v.data.domain} ${v.data.statement}`), title: v.data.title });
      n++;
    }
    this.setReq(id, { status: n ? 'IMPORTED' : 'INVALID', error: problems.length ? problems.join(' | ').slice(0, 4000) : null });
    return this.request(id)!;
  }

  /** Independent literature/novelty check + prior-work dossier, then ranking. */
  async verify(candidateId: string): Promise<Row> {
    const row = this.store.get<Row>('SELECT * FROM discovery_candidates WHERE id = ?', candidateId)!; const c = JSON.parse(String(row.json)) as Candidate;
    this.setCand(candidateId, { status: 'VERIFYING' });
    const domain = detectDomain(`${c.domain} ${c.title} ${c.statement}`);
    const pw = await priorWork({ ...c, domain }, { store: this.store, lib: this.lib, search: this.opts.search });
    // Cited sources must resolve (Muse is not trusted to cite correctly).
    const refs = [c.source, ...c.references];
    const checks: string[] = [];
    if (this.opts.verifyIds !== false) for (const r of refs.slice(0, 8)) {
      try {
        if (r.doi) { const v = await verifyDoi(r.doi, r.title); checks.push(`${r.doi}: ${v.exists ? (v.titleMatches === false ? 'exists, title differs' : 'resolved') : 'NOT FOUND'}`); }
        else if (r.arxiv) { const v = await verifyArxiv(r.arxiv, r.title); checks.push(`arXiv:${r.arxiv}: ${v.exists ? (v.titleMatches === false ? 'exists, title differs' : 'resolved') : 'NOT FOUND'}`); }
      } catch (e) { checks.push(`${r.doi ?? r.arxiv}: check failed (${(e as Error).message})`); }
    }
    const extension = /generaliz|extension|alternative proof|strengthen/i.test(`${c.potentialContribution} ${c.novelty}`);
    const scores = this.score(c, pw, domain, checks);
    const total = Object.entries(this.weights()).reduce((a, [k, w]) => a + w * (scores[k]?.score ?? 0), 0);
    let status = 'VERIFIED'; let reason: string | null = null;
    if (pw.status === 'ALREADY_SOLVED' && !extension) { status = 'REJECTED'; reason = `Already solved: ${pw.statusReason}`; this.remember('solved-in-literature', { candidateId, domain, title: c.title, reason: pw.statusReason }); }
    else if (!c.initialLemmas.length && !c.techniques.length) { status = 'REJECTED'; reason = 'No plausible initial research route was identified (no initial lemmas or techniques).'; this.remember('rejected', { candidateId, domain, title: c.title, reason }); }
    this.setCand(candidateId, { status, lit_status: pw.status, prior_json: JSON.stringify({ ...pw, sourceChecks: checks }), scores_json: JSON.stringify(scores), total: Number(total.toFixed(4)), reject_reason: reason });
    return this.store.get<Row>('SELECT * FROM discovery_candidates WHERE id = ?', candidateId)!;
  }
  async verifyAll(requestId: string): Promise<number> { let n = 0; for (const c of this.store.all<{ id: string }>("SELECT id FROM discovery_candidates WHERE request_id = ? AND status = 'PROPOSED'", requestId)) { await this.verify(c.id); n++; } return n; }

  weights(): Weights { const w = { ...DEFAULT_WEIGHTS, ...(this.opts.weights?.() ?? {}) }; const s = Object.values(w).reduce((a, b) => a + b, 0) || 1; return Object.fromEntries(Object.entries(w).map(([k, v]) => [k, v / s])) as Weights; }

  /** Heuristic scores in [0,1] with explanations (not probabilities of success). */
  score(c: Candidate, pw: PriorWork, domain: string, checks: string[]): Record<string, { score: number; why: string }> {
    const resolved = checks.filter((x) => /resolved/.test(x)).length; const missing = checks.filter((x) => /NOT FOUND/.test(x)).length;
    const hits = this.lib.retrieve({ text: `${c.title} ${c.statement}`, domain, limit: 10 }).filter((e) => !e.revokedAt);
    const trustedHits = hits.filter((e) => TRUSTED.has(e.verification));
    const outcome = this.domainOutcomes()[domain];
    const outcomeAdj = outcome ? (outcome.success - outcome.failure) / Math.max(4, outcome.success + outcome.failure) * 0.2 : 0;
    const clamp = (x: number) => Math.max(0, Math.min(1, x));
    const value = clamp(0.35 + 0.15 * Math.min(resolved, 2) - 0.25 * missing + (c.potentialContribution.length > 60 ? 0.15 : 0) + (c.knownResults.length ? 0.1 : 0) + (c.difficulty === 'very-high' ? -0.05 : 0.05));
    const compatibility = clamp(0.2 + 0.12 * trustedHits.length + 0.05 * (hits.length - trustedHits.length) + outcomeAdj);
    const feasibility = clamp(0.2 + 0.1 * Math.min(c.initialLemmas.length, 4) + 0.05 * Math.min(c.techniques.length, 3) + (c.obstacles.length ? 0.1 : 0) + ({ low: 0.2, medium: 0.1, high: 0, 'very-high': -0.15 }[c.difficulty]) + (pw.status === 'PARTIALLY_SOLVED' ? 0.1 : 0));
    const originality = { CONFIRMED_OPEN: 0.9, APPARENTLY_OPEN: 0.7, PARTIALLY_SOLVED: 0.55, UNKNOWN: 0.4, ALREADY_SOLVED: 0.1 }[pw.status as OpenStatus];
    const formal = { easy: 0.9, moderate: 0.65, hard: 0.35, infeasible: 0.05 }[c.formalization];
    const compute = { none: 1, light: 0.85, moderate: 0.55, heavy: 0.2 }[c.computation];
    return {
      value: { score: value, why: `${resolved} cited source(s) resolved${missing ? `, ${missing} not found` : ''}; ${c.knownResults.length} known result(s) listed; stated contribution: ${c.potentialContribution.slice(0, 120)}` },
      compatibility: { score: compatibility, why: `${trustedHits.length} trusted and ${hits.length - trustedHits.length} lead experience entr${hits.length === 1 ? 'y' : 'ies'} related (${hits.slice(0, 4).map((e) => e.id).join(', ') || 'none'})${outcome ? `; past ${domain} discoveries: ${outcome.success} useful / ${outcome.failure} unproductive` : ''}` },
      feasibility: { score: feasibility, why: `${c.initialLemmas.length} initial lemma(s), ${c.techniques.length} technique(s), ${c.obstacles.length} named obstacle(s); difficulty ${c.difficulty}${pw.status === 'PARTIALLY_SOLVED' ? '; partial results to build on' : ''}` },
      originality: { score: originality, why: `${pw.status}: ${pw.statusReason}` },
      formal: { score: formal, why: `formalization ${c.formalization} (Muse's estimate)` },
      compute: { score: compute, why: `computation ${c.computation} (Muse's estimate)` },
    };
  }

  reject(candidateId: string, reason: string): void {
    const row = this.store.get<Row>('SELECT json FROM discovery_candidates WHERE id = ?', candidateId); if (!row) throw new Error('unknown candidate');
    const c = JSON.parse(String(row.json)) as Candidate;
    this.setCand(candidateId, { status: 'REJECTED', reject_reason: reason }); this.remember('rejected', { candidateId, domain: detectDomain(`${c.domain} ${c.statement}`), title: c.title, reason });
  }
  investigate(candidateId: string, note: string): void { this.setCand(candidateId, { status: 'INVESTIGATE', reject_reason: note }); }

  /** Duplicate check against existing studies and (optionally) repository projects. */
  duplicateOf(c: Candidate, repoProjects: Array<{ id: string; title: string; conjecture: string; key: string }> = []): { kind: 'study' | 'repository'; id: string; title: string } | null {
    const hash = sha256(canonicalStatement(c.statement)); const oeis = /A\d{6}/.exec(`${c.title} ${c.statement}`)?.[0];
    for (const r of this.store.all<{ id: string; title: string; statement: string }>('SELECT id, title, statement FROM research')) {
      if (sha256(canonicalStatement(r.statement)) === hash || (oeis && `${r.title} ${r.statement}`.includes(oeis)) || titleSimilarity(r.title, c.title) >= 0.8) return { kind: 'study', id: r.id, title: r.title };
    }
    for (const p of repoProjects) if ((oeis && p.id === oeis) || titleSimilarity(p.title, c.title) >= 0.75 || titleSimilarity(p.conjecture, c.statement) >= 0.8) return { kind: 'repository', id: p.key, title: p.title };
    return null;
  }

  /** Freeze the statement, create the study, import references and prior work, seed the hypergraph, start. */
  async start(candidateId: string, o: { config?: Record<string, unknown>; slots: AgentSlot[]; autoStart?: boolean; budgetCalls?: number; force?: boolean; repoProjects?: Array<{ id: string; title: string; conjecture: string; key: string }> }): Promise<{ researchId?: string; duplicateOf?: ReturnType<MuseDiscovery['duplicateOf']> }> {
    const row = this.store.get<Row>('SELECT * FROM discovery_candidates WHERE id = ?', candidateId); if (!row) throw new Error('unknown candidate');
    if (row.research_id) return { researchId: String(row.research_id) };
    const c = JSON.parse(String(row.json)) as Candidate; const pw = row.prior_json ? JSON.parse(String(row.prior_json)) as PriorWork & { sourceChecks?: string[] } : null;
    if (!o.force) { const dup = this.duplicateOf(c, o.repoProjects); if (dup) return { duplicateOf: dup }; }
    const id = this.engine.create({ title: c.title, statement: c.statement, inputKind: 'conjecture' }, { ...(o.config ?? {}), slots: o.slots, mode: 'exploratory', budget: o.budgetCalls ? { maxModelCalls: o.budgetCalls } : undefined } as never);
    const domain = detectDomain(`${c.domain} ${c.title} ${c.statement}`);
    // References (VERIFIED only when the identifier resolved in its registry).
    const checks = pw?.sourceChecks ?? [];
    for (const r of [c.source, ...c.references]) {
      const resolved = checks.some((x) => (r.doi && x.startsWith(r.doi) && /resolved/.test(x)) || (r.arxiv && x.startsWith(`arXiv:${r.arxiv}`) && /resolved/.test(x)));
      this.store.insert('literature', { id: newId('lit'), research_id: id, title: r.title, doi: r.doi ?? null, arxiv_id: r.arxiv ?? null, source: 'muse-discovery', verification: resolved ? 'VERIFIED' : 'UNVERIFIED', access_status: 'METADATA_ONLY', json: JSON.stringify({ url: r.url ?? null, from: 'Muse candidate', candidate: candidateId }), created_at: nowIso() });
    }
    // Others' progress → reusable experience (leads with sources; never trusted without re-verification).
    if (pw) for (const p of pw.progress.filter((x) => ['solved', 'partial', 'bound', 'computation'].includes(x.kind)).slice(0, 12)) {
      this.lib.upsert({ key: `prior|${sha256(`${p.source}|${p.text}`).slice(0, 24)}`, title: `${c.title.slice(0, 60)}: ${p.kind} (${p.source})`, category: 'known-literature', domain, tags: ['prior-work', p.kind], sourceResearch: null, sourceTitle: p.source, statement: p.text, conditions: 'As stated in the cited source (quoted from its abstract).', method: pw.methods.join(', '), justification: `Reported by ${p.source}${p.year ? ` (${p.year})` : ''}; ${p.verifiedId ? 'identifier resolved in its registry' : 'identifier not resolved'}.`, limitations: 'Abstract-level claim: the exact statement and hypotheses must be read in the source before relying on it.', related: [], sources: [p.source], verification: 'UNVERIFIED', claimedVerification: 'SOURCE_BACKED', evidence: { source: p.source, retrievedAt: pw.checkedAt, candidate: candidateId }, leanTheorem: null, origin: 'imported', nodeId: null });
    }
    // Initial proof hypergraph: the main conjecture plus candidate lemmas as OPEN obligations.
    const g = new ResearchHypergraph(this.engine.store, id);
    for (const l of c.initialLemmas.slice(0, 8)) g.addNode({ kind: 'Lemma', label: l.slice(0, 40), statement: l, payload: { from: 'Muse candidate initial lemma (unverified)' } });
    const w = this.engine.working(id) as ReturnType<ResearchEngine['working']> & { priorWork?: unknown };
    if (pw) w.priorWork = { dossier: `${pw.dossier}\n\nMuse's summary of known results (unverified): ${c.knownResults.join('; ')}\nPrior attempts (unverified): ${c.priorAttempts.join('; ')}\nObstacles: ${c.obstacles.join('; ')}`, sources: pw.papers.slice(0, 5).map((p) => p.id) };
    w.nextActions = ['Literature review (prior work already gathered)', ...c.initialLemmas.slice(0, 3).map((l) => `Try lemma: ${l.slice(0, 80)}`), ...c.obstacles.slice(0, 2).map((x) => `Obstacle: ${x.slice(0, 80)}`)];
    this.engine.store.saveWorking(id, w);
    this.setCand(candidateId, { status: 'STARTED', research_id: id });
    this.remember('started', { candidateId, domain, title: c.title, data: { researchId: id, total: row.total } });
    this.engine.event(id, 'discovery.started', { candidate: candidateId, litStatus: row.lit_status, total: row.total });
    if (o.autoStart !== false) void this.engine.run(id).catch((e) => this.engine.event(id, 'run.error', { error: (e as Error).message }));
    return { researchId: id };
  }

  /** Auto Select (explicitly enabled): start the strongest eligible candidate of a request. */
  async autoSelect(requestId: string, o: { config?: Record<string, unknown>; slots: AgentSlot[]; minScore?: number; budgetCalls?: number }): Promise<{ started?: string; reason: string }> {
    const eligible = this.candidates(requestId).filter((c) => c.status === 'VERIFIED' && c.lit_status !== 'ALREADY_SOLVED' && Number(c.total) >= (o.minScore ?? 0.5));
    if (!eligible.length) return { reason: 'No verified candidate reached the minimum score; nothing was started.' };
    const best = eligible[0]!;
    const r = await this.start(String(best.id), { config: o.config, slots: o.slots, budgetCalls: o.budgetCalls });
    return r.researchId ? { started: r.researchId, reason: `Started “${best.candidate.title}” (score ${Number(best.total).toFixed(2)}).` } : { reason: `Best candidate duplicates ${r.duplicateOf?.title}; not started.` };
  }

  /** Observed outcomes of studies started from discovery, by domain (used to adjust future compatibility scores). */
  domainOutcomes(): Record<string, { success: number; failure: number; modelCalls: number }> {
    const out: Record<string, { success: number; failure: number; modelCalls: number }> = {};
    for (const r of this.store.all<Row>("SELECT c.json, r.state, w.json AS w FROM discovery_candidates c JOIN research r ON r.id = c.research_id LEFT JOIN working_memory w ON w.research_id = r.id WHERE c.research_id IS NOT NULL")) {
      const c = JSON.parse(String(r.json)) as Candidate; const d = detectDomain(`${c.domain} ${c.statement}`);
      const o = (out[d] ??= { success: 0, failure: 0, modelCalls: 0 });
      if (['COMPLETED', 'PARTIAL_RESULT', 'REFUTED'].includes(String(r.state))) o.success++; else if (['FAILED', 'STAGNATED', 'BUDGET_EXCEEDED'].includes(String(r.state))) o.failure++;
      try { o.modelCalls += Number(JSON.parse(String(r.w)).modelCalls ?? 0); } catch { /* no working memory */ }
    }
    return out;
  }
  memory(limit = 100): Row[] { return this.store.all('SELECT * FROM discovery_memory ORDER BY created_at DESC LIMIT ?', limit); }
}
