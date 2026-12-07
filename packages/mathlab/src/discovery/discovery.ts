import { StatementTranslations, readStatementTranslations, writeStatementTranslations } from '../memory/statement-translations.ts';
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
  boundedRoute: z.object({
    firstResult: z.string().trim().min(12).max(800),
    proofSketch: z.string().trim().min(30).max(2000),
    acceptanceCheck: z.string().trim().min(12).max(800),
    maxCases: z.number().int().nonnegative(),
  }).optional(),
  translations: StatementTranslations.optional(),
  researchGap: z.object({
    locator: z.string().trim().min(3).max(300),
    knownBoundary: z.string().trim().min(20).max(1400),
    missingResult: z.string().trim().min(20).max(1400),
    whyNotImplied: z.string().trim().min(20).max(1400),
    initialCalls: z.number().int().min(1).max(2000),
    toolMinutes: z.number().int().min(0).max(120),
    openQuote: z.string().trim().min(25).max(400).optional(),
    screeningQueries: z.array(z.string().trim().min(8).max(180)).length(3).optional(),
    indexId: z.string().trim().min(1).max(200).optional(),
  }).optional(),
  novelty: z.string().min(2), confidence: z.number().min(0).max(1), uncertainties: z.array(z.string()).default([]), references: z.array(Ref).default([]),
});
export type Candidate = z.infer<typeof Candidate>;
export const DiscoveryAnswer = z.object({ candidates: z.array(z.unknown()).max(30) });

const ResearchDifficulty = z.enum(['single-gap', 'short-proof', 'several-lemmas', 'technical', 'advanced']);
const RESEARCH_SCOPE = {
  'single-gap': { lemmas: 1, cases: 100, calls: 6, toolMinutes: 2, description: 'one missing lemma or one small, genuinely new bound' },
  'short-proof': { lemmas: 2, cases: 1_000, calls: 10, toolMinutes: 5, description: 'a short proof chain for a restricted family or one parameter' },
  'several-lemmas': { lemmas: 4, cases: 10_000, calls: 16, toolMinutes: 15, description: 'several linked lemmas with an independently useful first result' },
  technical: { lemmas: 6, cases: 50_000, calls: 24, toolMinutes: 30, description: 'a technical argument reusing existing results or a bounded certificate' },
  advanced: { lemmas: 8, cases: 100_000, calls: 32, toolMinutes: 60, description: 'a challenging scoped extension with a separately verifiable first result' },
} as const;

export const DiscoveryConfig = z.object({
  domain: z.string().optional(), difficulty: z.union([ResearchDifficulty, z.enum(['any', 'low', 'medium', 'high'])]).default('any'), budgetCalls: z.number().int().min(10).max(2000).default(200),
  preference: z.enum(['balanced', 'theory', 'computation']).default('balanced'), lean: z.boolean().default(true), originality: z.enum(['balanced', 'original', 'extensions']).default('balanced'),
  count: z.number().int().min(1).max(15).default(6), automatic: z.boolean().default(false), autoSelect: z.boolean().default(false), timeoutHours: z.number().min(1).max(720).default(72),
});
export type DiscoveryConfig = z.infer<typeof DiscoveryConfig>;
function researchScope(config: DiscoveryConfig) {
  const tier = ResearchDifficulty.safeParse(config.difficulty);
  return tier.success ? RESEARCH_SCOPE[tier.data] : undefined;
}

function researchScopeBlock(candidate: Candidate, config: DiscoveryConfig): string | null {
  const scope = researchScope(config);
  if (!scope) return lowDifficultyBlock(candidate, config);
  const route = candidate.boundedRoute;
  const gap = candidate.researchGap;
  if (!candidate.translations?.zh) return 'Provide the Chinese translation of the proposed English statement.';
  if (!route || !gap) return 'An identified research gap and a concrete first proof attempt are required.';
  if (new Set((gap.screeningQueries ?? []).map((query) => query.toLowerCase().replace(/\s+/g, ' '))).size < 3) {
    return 'Provide three distinct search queries covering the exact claim, an equivalent formulation, and a stronger theorem.';
  }
  if (scope.lemmas <= 2 && ['high', 'very-high'].includes(candidate.difficulty)) return 'The declared proof difficulty exceeds this tier.';
  if (config.lean && (candidate.formalization === 'infeasible' || scope.lemmas === 1 && candidate.formalization !== 'easy')) return 'The proposed Lean route exceeds this tier.';
  if (candidate.initialLemmas.length > scope.lemmas) return `This tier permits at most ${scope.lemmas} new supporting lemmas.`;
  if ((scope.lemmas <= 2 && !['none', 'light'].includes(candidate.computation)) || candidate.computation === 'heavy') return 'The proposed computation exceeds this research tier.';
  if (route.maxCases > scope.cases || (candidate.computation === 'none' ? route.maxCases !== 0 : route.maxCases === 0)) {
    return `The declared computation must match the requested tier and cover at most ${scope.cases.toLocaleString('en-US')} cases.`;
  }
  if (gap.initialCalls > Math.min(scope.calls, config.budgetCalls) || gap.toolMinutes > scope.toolMinutes) return 'The first verifiable result exceeds the call or compute budget for this tier.';
  return null;
}

function lowDifficultyBlock(candidate: Candidate, config: DiscoveryConfig): string | null {
  if (config.difficulty !== 'low') return null;
  if (candidate.difficulty !== 'low') return 'Low difficulty requires a scoped, low-difficulty result.';
  if (candidate.computation !== 'none' && candidate.computation !== 'light') return 'Low difficulty requires no computation or a small bounded check.';
  if (config.lean && candidate.formalization !== 'easy') return 'Low difficulty with Lean enabled requires a short formalization route.';
  if (candidate.initialLemmas.length > 1) return 'Low difficulty accepts at most one new supporting lemma.';
  const route = candidate.boundedRoute;
  if (!route) return 'Low difficulty requires a first result, a concrete proof sketch, and a checkable acceptance criterion.';
  if (route.maxCases > 100 || (candidate.computation === 'none' ? route.maxCases !== 0 : route.maxCases === 0)) {
    return 'The declared computation must match the route and cover at most 100 cases.';
  }
  return null;
}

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
    return rows.map((r) => {
      const linked = r.research_id ? this.store.get<{ id: string; statement_hash: string }>('SELECT id, statement_hash FROM research WHERE id = ?', r.research_id) : undefined;
      const audit = linked ? this.engine.working(linked.id).novelty : undefined;
      const candidate = JSON.parse(String(r.json)) as Candidate;
      if (linked) candidate.translations = { ...candidate.translations, ...readStatementTranslations(this.store, linked.id, linked.statement_hash) };
      const known = !!audit?.classes.length && audit.classes.every((item) => /:(KNOWN|IMPLIED_BY_KNOWN_RESULT)$/.test(item));
      const prior = r.prior_json ? JSON.parse(String(r.prior_json)) as PriorWork : null;
      return { ...r, lit_status: known ? 'ALREADY_SOLVED' : r.lit_status, candidate,
        prior: known && prior ? { ...prior, status: 'ALREADY_SOLVED' as const, statusReason: 'The linked study’s later novelty audit classified the result as known or implied by a known theorem.' } : prior,
        scores: r.scores_json ? JSON.parse(String(r.scores_json)) : null };
    });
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
    const scope = researchScope(cfg);
    const existing = this.store.all<{ title: string }>('SELECT title FROM research ORDER BY updated_at DESC LIMIT 40').map((r) => r.title);
    const rejected = this.store.all<{ title: string; reason: string }>("SELECT title, reason FROM discovery_memory WHERE kind IN ('rejected','solved-in-literature') ORDER BY created_at DESC LIMIT 20");
    const hints = searchProblems(this.store, { domain: cfg.domain, status: 'OPEN', limit: 12 });
    const system = 'You are a research-mathematics scout. Find clearly formulated, credibly sourced research problems with identifiable obstacles and a plausible first step. Do not pick problems only because they are famous. Do not call a problem open just because you found no proof; state your evidence and uncertainty. Do not invent sources: every source must be a real paper, OEIS entry, problem list or repository you can cite.';
    const prompt = [
      `Find ${cfg.count} candidate research problems for MathLab Studio (attempt ${attempt}).`,
      cfg.automatic ? 'Choose the domains yourself, guided by the experience summary below.' : `Preferred domain: ${cfg.domain ?? 'any'}.`,
      `Difficulty: ${cfg.difficulty}. Budget: about ${cfg.budgetCalls} model calls per problem. Preference: ${cfg.preference === 'theory' ? 'theoretical proofs' : cfg.preference === 'computation' ? 'computational mathematics / computer-assisted proofs' : 'balanced'}. Lean formalization: ${cfg.lean ? 'preferred' : 'not required'}. ${cfg.originality === 'original' ? 'Prefer original open conjectures.' : cfg.originality === 'extensions' ? 'Prefer meaningful extensions of established results.' : ''}`,
      scope ? `Research tier: ${scope.description}. At most ${scope.lemmas} new supporting lemmas and ${scope.cases} total computational cases. Budget for the first result: at most ${Math.min(scope.calls, cfg.budgetCalls)} model calls and ${scope.toolMinutes} tool minutes. Report realistic estimates and return fewer candidates if necessary.` : '',
      scope ? 'Select only a precise conjecture, new bound, or nontrivial extension that closes a specific unresolved gap. Exclude textbook or contest exercises, direct consequences or specializations of known theorems, brute-force enumerations with no mathematical payoff, and famous open problems with no concrete route. Check stronger theorems and alternative formulations for implication, not just the title. Search for a proof or counterexample before proposing; never imply that no result exists just because a search found none.' : '',
      scope ? 'Use two screening passes before returning anything. First, search the exact claim, an equivalent formulation, and the strongest known theorem that might imply it. Record those three queries in researchGap.screeningQueries. Second, try to rule out the proposed novelty by applying the stronger theorem and testing a minimal counterexample, then show what survives. Quote one short sentence verbatim from the cited primary abstract explicitly stating the exact gap remains open in researchGap.openQuote, unless the indexed OPEN statement is an exact match. A related partial result without an explicit open statement is insufficient. If nothing survives, return { "candidates": [] }.' : '',
      scope ? 'Use English for title and statement. Also supply translations.zh with the Chinese title and statement. Preserve notation, assumptions, quantifiers, and bounds exactly in the translation.' : '',
      scope ? 'For every proposal fill researchGap: locator (theorem, section, page, or problem number in source), knownBoundary (what that source actually establishes), missingResult (the exact open mathematical claim), whyNotImplied (which assumption or bound prevents deriving this from known results), initialCalls, toolMinutes, and optionally indexId for the exact same open statement. Give source DOI or arXiv ID unless it is the exact indexed problem. Fill boundedRoute with the first independently checkable result, the actual approach and the acceptance check, plus 0 cases for analytic proofs or the total number of computational cases for the full conjecture.' : '',
      cfg.difficulty === 'low' ? 'Propose only narrow research results whose full stated scope has a concrete proof route. Prefer a single proposition from an elementary case split, direct induction, a short algebraic identity, or a one-parameter restriction of a cited result. At most one new supporting lemma. The small proposition itself is the paper target. Avoid classification programs, new infrastructure and multiple independent proof obligations. Fill boundedRoute with the first result, an actual derivation sketch, an executable or independently checkable acceptance criterion, and the total number of cases needed (0 for a purely analytic proof; at most 100 otherwise). Do not propose a global conjecture with a small experiment as its only route. Return fewer candidates if needed.' : scope ? '' : 'Look for: open conjectures; unsolved OEIS problems; open problems stated in published papers; incomplete classifications; promising extensions of established theorems; problems suited to computer-assisted proof or Lean formalization; questions related to the experience below.',
      'For each candidate also say how far others have got (knownResults, priorAttempts with citations) and give alternative names of the problem.',
      '', 'MathLab experience summary (research data):', this.experienceSummary(cfg.domain),
      '', `Avoid duplicates of existing studies: ${existing.join(' | ') || 'none'}`,
      rejected.length ? `Previously rejected (do not propose again): ${rejected.map((r) => `${r.title} — ${r.reason}`).join(' | ')}` : '',
      cfg.difficulty !== 'low' && hints.length ? `\nOpen problems listed by google-deepmind/formal-conjectures (Apache-2.0) that may help (verify independently): ${hints.map((h) => `${h.title} [${h.path}]`).join(' | ')}` : '',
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
    if (top.data.candidates.length === 0) {
      this.setReq(id, { status: 'IMPORTED', error: null });
      return this.request(id)!;
    }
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
    const config = DiscoveryConfig.parse(JSON.parse(String(this.request(String(row.request_id))!.config_json)));
    const difficultyBlock = researchScopeBlock(c, config);
    if (difficultyBlock) {
      this.reject(candidateId, difficultyBlock);
      return this.store.get<Row>('SELECT * FROM discovery_candidates WHERE id = ?', candidateId)!;
    }
    this.setCand(candidateId, { status: 'VERIFYING' });
    const domain = detectDomain(`${c.domain} ${c.title} ${c.statement}`);
    const pw = await priorWork({ ...c, domain, screeningQueries: c.researchGap?.screeningQueries }, { store: this.store, lib: this.lib, search: this.opts.search });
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
    let openEvidence: 'strict-index' | 'strict-primary-quote' | null = null;
    let literatureStatus = pw.status;
    if (pw.status === 'ALREADY_SOLVED' && (researchScope(config) || !extension)) { status = 'REJECTED'; reason = `Already solved: ${pw.statusReason}`; this.remember('solved-in-literature', { candidateId, domain, title: c.title, reason: pw.statusReason }); }
    else if (researchScope(config)) {
      const sourceId = c.source.doi ? `doi:${c.source.doi}` : c.source.arxiv ? `arXiv:${c.source.arxiv}` : null;
      const indexId = c.researchGap?.indexId;
      const indexed = indexId ? this.store.get<{ statement: string }>("SELECT statement FROM problem_index WHERE id = ? AND status = 'OPEN'", indexId) : undefined;
      const exactIndex = indexed && canonicalStatement(indexed.statement) === canonicalStatement(c.statement);
      const registryCheck = sourceId?.replace(/^doi:/, '');
      const citedSource = sourceId && (checks.includes(`${registryCheck}: resolved`)
        || pw.papers.some((paper) => paper.verified && paper.id.toLowerCase() === sourceId.toLowerCase() && titleSimilarity(paper.title, c.source.title) > 0.8));
      const normalizeQuote = (text: string) => text.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
      const openQuote = c.researchGap?.openQuote;
      const primaryOpenStatement = citedSource && openQuote && pw.papers.some((paper) =>
        paper.id.toLowerCase() === sourceId?.toLowerCase() && paper.similarity >= 0.3
        && paper.openSentences?.some((sentence) => normalizeQuote(sentence) === normalizeQuote(openQuote)));
      if (!pw.databases.some((database) => database.ok) || !(exactIndex || primaryOpenStatement)) {
        status = 'INVESTIGATE';
        reason = 'Require an exact indexed open statement or a verifiable quotation from the primary abstract explicitly identifying the open question.';
      } else {
        openEvidence = exactIndex ? 'strict-index' : 'strict-primary-quote';
        if (pw.status === 'APPARENTLY_OPEN') literatureStatus = 'CONFIRMED_OPEN';
      }
    }
    else if (!c.initialLemmas.length && !c.techniques.length) { status = 'REJECTED'; reason = 'No plausible initial research route was identified (no initial lemmas or techniques).'; this.remember('rejected', { candidateId, domain, title: c.title, reason }); }
    this.setCand(candidateId, { status, lit_status: literatureStatus, prior_json: JSON.stringify({ ...pw, status: literatureStatus, sourceChecks: checks, openEvidence }), scores_json: JSON.stringify(scores), total: Number(total.toFixed(4)), reject_reason: reason });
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
    const c = JSON.parse(String(row.json)) as Candidate; const pw = row.prior_json ? JSON.parse(String(row.prior_json)) as PriorWork & { sourceChecks?: string[]; openEvidence?: string } : null;
    const requestConfig = DiscoveryConfig.parse(JSON.parse(String(this.request(String(row.request_id))!.config_json)));
    const difficultyBlock = researchScopeBlock(c, requestConfig);
    if (difficultyBlock) throw new Error(difficultyBlock);
    if (!o.force && researchScope(requestConfig) && (row.status !== 'VERIFIED' || !['strict-index', 'strict-primary-quote'].includes(pw?.openEvidence ?? '') || row.lit_status === 'ALREADY_SOLVED')) throw new Error('This candidate must pass open-problem and feasibility screening before starting.');
    if (o.force && row.lit_status === 'ALREADY_SOLVED') throw new Error('This candidate is already solved in the literature.');
    if (!o.force) { const dup = this.duplicateOf(c, o.repoProjects); if (dup) return { duplicateOf: dup }; }
    const budget = o.config?.budget as Record<string, unknown> | undefined;
    const id = this.engine.create({ title: c.title, statement: c.statement, inputKind: 'conjecture' }, {
      searchPolicy: 'best-first', ...o.config, slots: o.slots, mode: 'exploratory',
      budget: { ...budget, maxModelCalls: o.budgetCalls ?? requestConfig.budgetCalls },
    });
    if (c.translations) writeStatementTranslations(this.store, id, this.engine.research(id).statement_hash,
      { zh: c.translations.zh, en: { title: c.title, statement: c.statement } });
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
    if (c.boundedRoute) {
      const route = c.boundedRoute;
      if (c.researchGap) w.firstResearchTarget = { target: route.firstResult, criterion: route.acceptanceCheck };
      w.priorWork = {
        dossier: [`Proposed first result: ${route.firstResult}
Proof sketch (unverified): ${route.proofSketch}
Acceptance check: ${route.acceptanceCheck}
Declared total computational cases: ${route.maxCases}`, w.priorWork?.dossier].filter(Boolean).join('\n\n'),
        sources: w.priorWork?.sources ?? [],
      };
    }
    if (c.researchGap && w.priorWork) {
      const gap = c.researchGap;
      w.priorWork.dossier = `Cited boundary: ${gap.knownBoundary} (${c.source.title}, ${gap.locator})\nOpen gap claimed by Muse: ${gap.missingResult}\nWhy existing results may not imply it: ${gap.whyNotImplied}\n\n${w.priorWork.dossier}`;
    }
    if (row.lit_status === 'PARTIALLY_SOLVED' || c.researchGap || c.knownResults.length > 0) {
      const wG = w as typeof w & { guidance?: Array<{ id: string; text: string; at: string }> };
      const known = c.researchGap?.knownBoundary || c.knownResults.slice(0, 3).join('; ') || 'the cited external literature results';
      const missing = c.researchGap?.missingResult || c.boundedRoute?.firstResult || 'the remaining open gap';
      const note = `External literature workflow: (1) Briefly verify the cited prior result's exact statement, hypotheses, domain, and consistency (run a small sanity check if helpful). (2) Once confirmed sound, cite and use it directly as a known building block — do NOT waste rounds re-proving published results from scratch. Known boundary: ${known}. Focus directly on closing the remaining open gap: ${missing}.`;
      wG.guidance = [...(wG.guidance ?? []), { id: newId('gd'), text: note.slice(0, 4000), at: nowIso() }].slice(-12);
    }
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
    const config = DiscoveryConfig.parse(JSON.parse(String(this.request(requestId)!.config_json)));
    const eligible = this.candidates(requestId).filter((c) => !researchScopeBlock(c.candidate, config) && (!researchScope(config) || ['strict-index', 'strict-primary-quote'].includes((c.prior as (PriorWork & { openEvidence?: string }) | null)?.openEvidence ?? '')) && c.status === 'VERIFIED' && c.lit_status !== 'ALREADY_SOLVED' && Number(c.total) >= (o.minScore ?? 0.5));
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
