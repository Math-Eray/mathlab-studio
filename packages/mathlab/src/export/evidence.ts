/**
 * Evidence labels (Directive §13) and the Research Evidence Ledger (Directive §17) — MathLab 2.0 Phase 4a.
 *
 * Labels are computed from the live research graph and records, so when evidence or a dependency is invalidated the
 * affected claims change label automatically. A claim can carry several labels; each label states what it means.
 *
 * The ledger traces every claim: original problem → statement (version, hash) → routes and lemmas → proof candidates →
 * reviews → verification (Lean certificate, computations) → conclusion, with the models, tool versions, budget usage
 * and strategy versions involved. Every referenced record is listed with a content hash, and the ledger has a root hash
 * over its canonical JSON. Hashes prove that the records were not changed — not that their content is correct.
 */
import type { ResearchEngine } from '../engine/orchestrator.ts';
import type { Row } from '../memory/db.ts';
import { rank } from '../memory/hypergraph.ts';
import { canonicalJson, nowIso, sha256 } from '../util/core.ts';
import { ENGINE_POLICY_VERSION } from '../engine/actions.ts';
import { WEIGHTS_VERSION } from '../engine/scheduler.ts';

export const EVIDENCE_LABELS = {
  FORMALLY_VERIFIED: 'The Lean 4 kernel accepted a proof of the locked formal statement with only the trusted axioms.',
  EXACTLY_COMPUTED: 'Established by an exact, sandboxed computation (complete for the stated finite claim or counterexample).',
  AI_REVIEWED: 'An AI referee in an isolated context found no remaining error. Not a proof; models can be wrong.',
  HUMAN_REVIEWED: 'A person approved the result in MathLab.',
  EMPIRICALLY_SUPPORTED: 'Computations agree on the tested cases only. Not a proof.',
  PARTIAL_RESULT: 'Only part of the statement (or a weaker statement) was established.',
  UNVERIFIED: 'No evidence beyond a model\'s claim.',
  REFUTED: 'A counterexample was confirmed by sandboxed computation.',
  KNOWN_RESULT: 'The novelty audit matched it to known literature.',
  STAGNATED: 'The research stopped without progress.',
} as const;
export type EvidenceLabel = keyof typeof EVIDENCE_LABELS;
export interface LabelledClaim { claimId: string; nodeId: string | null; label: string; statement: string; labels: Array<{ label: EvidenceLabel; meaning: string; qualifier?: string }> }

const lab = (label: EvidenceLabel, qualifier?: string) => ({ label, meaning: EVIDENCE_LABELS[label], ...(qualifier ? { qualifier } : {}) });

export function evidenceLabels(engine: ResearchEngine, id: string): { main: LabelledClaim; lemmas: LabelledClaim[] } {
  const r = engine.research(id); const w = engine.working(id); const rec = engine.graph(id); const refs = rec.refs(); const g = rec.g;
  const humanActions = engine.store.all<{ payload_json: string }>("SELECT payload_json FROM events WHERE research_id = ? AND type = 'human.action'", id).map((e) => JSON.parse(e.payload_json) as { type: string });
  const main = refs ? g.node(refs.main) : undefined;
  const labels: LabelledClaim['labels'] = [];
  if (r.state === 'REFUTED' || main?.status === 'REFUTED') labels.push(lab('REFUTED'));
  else {
    if (main && main.direct_level === 'FORMAL') labels.push(lab('FORMALLY_VERIFIED', humanActions.some((a) => a.type === 'confirm-statement') ? 'formal statement confirmed by a person' : 'formal ↔ natural-language alignment checked by an AI reviewer only'));
    else if (!refs && w.formal?.verified) labels.push(lab('FORMALLY_VERIFIED', 'pre-2.0 run: alignment checked by an AI reviewer only'));
    if (main && main.direct_level === 'COMPUTATIONAL') labels.push(lab('EXACTLY_COMPUTED'));
    const reviewed = main ? g.routes(main.id).some((x) => x.status === 'ESTABLISHED' && rank(x.step_level) >= rank('REVIEWED')) : engine.store.all("SELECT 1 FROM reviews WHERE research_id = ? AND kind = 'adversarial' AND verdict = 'PASS'", id).length > 0;
    if (reviewed) labels.push(lab('AI_REVIEWED', main && !rec.g.isEstablished(main.id) ? 'review passed but a dependency was invalidated since' : undefined));
    const experiments = main ? g.edges().filter((e) => e.dst === main.id && e.type === 'supports').length : 0;
    const okComputations = engine.store.all("SELECT 1 FROM actions WHERE research_id = ? AND name = 'SYMPY' AND state = 'SUCCEEDED'", id).length;
    if (experiments || okComputations) labels.push(lab('EMPIRICALLY_SUPPORTED', `${okComputations} successful sandboxed computation(s)`));
    if (r.state === 'PARTIAL_RESULT' || (w.selectedCandidate && JSON.parse(String(engine.store.get<Row>('SELECT json FROM candidates WHERE id = ?', w.selectedCandidate)?.json ?? '{}')).verdictOnStatement === 'PARTIAL')) labels.push(lab('PARTIAL_RESULT'));
  }
  if (humanActions.some((a) => a.type === 'approve')) labels.push(lab('HUMAN_REVIEWED'));
  if (w.novelty && (w.novelty.classes.includes('KNOWN') || /EDUCATIONAL|KNOWN/.test(w.novelty.reclassification))) labels.push(lab('KNOWN_RESULT'));
  if (r.state === 'STAGNATED') labels.push(lab('STAGNATED'));
  if (!labels.some((l) => ['FORMALLY_VERIFIED', 'EXACTLY_COMPUTED', 'AI_REVIEWED', 'HUMAN_REVIEWED', 'REFUTED'].includes(l.label))) labels.unshift(lab('UNVERIFIED'));

  const lemmas: LabelledClaim[] = g.nodes().filter((n) => n.kind === 'Lemma' && (n.status === 'ESTABLISHED' || n.status === 'REFUTED' || n.status === 'NEEDS_REVERIFICATION')).map((n) => ({
    claimId: `lemma:${n.id}`, nodeId: n.id, label: n.label, statement: n.statement,
    labels: n.status === 'REFUTED' ? [lab('REFUTED')]
      : n.status === 'NEEDS_REVERIFICATION' ? [lab('UNVERIFIED', 'a dependency changed; needs re-verification')]
      : [n.level === 'FORMAL' ? lab('FORMALLY_VERIFIED') : n.level === 'COMPUTATIONAL' ? lab('EXACTLY_COMPUTED') : n.level === 'SOURCE' ? lab('KNOWN_RESULT', 'cited source') : lab('AI_REVIEWED')],
  }));
  return { main: { claimId: 'main', nodeId: refs?.main ?? null, label: 'Main statement', statement: r.statement, labels }, lemmas };
}

export interface EvidenceLedger {
  format: 'mathlab-evidence-ledger/1'; researchId: string; generatedAt: string;
  problem: { title: string; statement: string; statementHash: string; frozenAt: string | null };
  strategy: Record<string, unknown>; budgetUsage: Record<string, number>;
  claims: Array<LabelledClaim & { statementVersion: number | null; statementHash: string; status: string | null; level: string | null; chain: { routes: unknown[]; candidates: string[]; reviews: string[]; verification: unknown[] }; dependencies: string[] }>;
  manuscript: { hash: string | null; claims: Array<{ id: string; mapsTo: string }> } | null;
  models: Array<{ provider: string | null; model: string | null; reportedModel: string | null; calls: number }>;
  toolchain: unknown[];
  records: Record<string, { type: string; hash: string }>;
  rootHash: string;
}

export function buildLedger(engine: ResearchEngine, id: string): EvidenceLedger {
  const r = engine.research(id); const w = engine.working(id); const cfg = engine.config(id); const rec = engine.graph(id); const g = rec.g;
  const records: EvidenceLedger['records'] = {};
  const addRecord = (key: string, type: string, content: unknown) => { records[key] = { type, hash: sha256(canonicalJson(content)) }; };
  const { main, lemmas } = evidenceLabels(engine, id);
  const claimOf = (c: LabelledClaim): EvidenceLedger['claims'][number] => {
    const n = c.nodeId ? g.node(c.nodeId) : undefined;
    const routes = n ? g.routes(n.id) : [];
    const candidates = [...new Set(routes.map((x) => JSON.parse(x.payload_json).candidate as string | undefined).filter((x): x is string => !!x))];
    const reviews = engine.store.all<Row>(`SELECT * FROM reviews WHERE research_id = ? AND artifact_id IN (${[...candidates, c.nodeId ?? '-'].map(() => '?').join(',')}) ORDER BY created_at`, id, ...candidates, c.nodeId ?? '-');
    for (const cid of candidates) { const row = engine.store.get<Row>('SELECT * FROM candidates WHERE id = ?', cid); if (row) addRecord(`candidate:${cid}`, 'candidate', { id: cid, artifactHash: row.artifact_hash, json: JSON.parse(String(row.json)) }); }
    for (const rv of reviews) addRecord(`review:${rv.id}`, 'review', { id: rv.id, kind: rv.kind, slot: rv.slot, provider: rv.provider, model: rv.model, verdict: rv.verdict, artifactHash: rv.artifact_hash, json: JSON.parse(String(rv.json)) });
    const verification = n ? g.edges().filter((e) => (e.dst === n.id && (e.type === 'formalizes' || e.type === 'disproves' || e.type === 'supports'))).map((e) => { const v = g.node(e.src)!; addRecord(`node:${v.id}`, v.kind, { id: v.id, statement: v.statement, level: v.level, payload: JSON.parse(v.payload_json) }); return { node: v.id, kind: v.kind, relation: e.type, level: v.level, ref: v.direct_ref }; }) : [];
    const deps = new Set<string>(); for (const x of routes) if (x.status === 'ESTABLISHED') for (const p of x.premises) deps.add(p);
    return {
      ...c, statementVersion: n?.version ?? null, statementHash: n ? n.canon_hash : r.statement_hash, status: n?.status ?? null, level: n?.level ?? null,
      chain: { routes: routes.map((x) => ({ route: x.id, status: x.status, stepLevel: x.step_level, stepRef: x.step_ref, premises: x.premises, candidate: JSON.parse(x.payload_json).candidate ?? null, failure: x.failure_json ? JSON.parse(x.failure_json).reason : null })), candidates, reviews: reviews.map((x) => String(x.id)), verification },
      dependencies: [...deps],
    };
  };
  const claims = [claimOf(main), ...lemmas.map(claimOf)];
  const acts = engine.actions.list(id);
  for (const a of acts) if (a.state !== 'RUNNING') records[`action:${a.id}`] = { type: `action:${a.kind}:${a.name}`, hash: String(a.output_hash ?? sha256(`${a.id}|${a.state}|${a.failure_kind ?? ''}`)) };
  const models = new Map<string, EvidenceLedger['models'][number]>();
  for (const a of acts.filter((x) => x.kind === 'model')) {
    const ex = JSON.parse(String(a.executor_json ?? '{}')) as { provider?: string };
    const key = `${ex.provider}|${a.model}|${a.reported_model}`;
    const m = models.get(key) ?? { provider: ex.provider ?? null, model: (a.model as string | null) ?? null, reportedModel: (a.reported_model as string | null) ?? null, calls: 0 };
    m.calls++; models.set(key, m);
  }
  const toolchain = [...new Set(acts.filter((a) => a.tool_versions_json).map((a) => String(a.tool_versions_json)))].map((x) => JSON.parse(x));
  const original = engine.store.get<Row>("SELECT ts FROM events WHERE research_id = ? AND type = 'state.transition' ORDER BY seq LIMIT 1", id);
  const ms = w.manuscript ? engine.store.get<Row>("SELECT output_json FROM node_runs WHERE research_id = ? AND node = 'MANUSCRIPT_GENERATION' AND status = 'SUCCEEDED' ORDER BY finished_at DESC LIMIT 1", id) : undefined;
  const msClaims = ms ? ((JSON.parse(String(ms.output_json ?? '{}')).value?.claims ?? []) as Array<{ id: string }>) : [];
  const body: Omit<EvidenceLedger, 'rootHash'> = {
    format: 'mathlab-evidence-ledger/1', researchId: id, generatedAt: nowIso(),
    problem: { title: r.title, statement: r.statement, statementHash: r.statement_hash, frozenAt: (original?.ts as string | undefined) ?? null },
    strategy: { engine: ENGINE_POLICY_VERSION, searchPolicy: cfg.searchPolicy, routingPolicy: cfg.routingPolicy, solverStrategy: cfg.solverStrategy, schedulerWeights: WEIGHTS_VERSION, finalReviewers: cfg.finalReviewers ?? 'triple', mode: cfg.mode },
    budgetUsage: engine.store.counters(id) as Record<string, number>,
    claims,
    manuscript: w.manuscript ? { hash: w.manuscript.hash, claims: msClaims.map((c) => ({ id: c.id, mapsTo: 'main' })) } : null,
    models: [...models.values()], toolchain, records,
  };
  return { ...body, rootHash: sha256(canonicalJson(body)) };
}

/** Recompute the root hash; with an engine, also re-hash every referenced record from the database. */
export function verifyLedger(ledger: EvidenceLedger, engine?: ResearchEngine): string[] {
  const problems: string[] = [];
  const { rootHash, ...body } = ledger;
  if (sha256(canonicalJson(body)) !== rootHash) problems.push('root hash does not match the ledger content');
  if (engine) {
    const fresh = buildLedger(engine, ledger.researchId).records;
    for (const [k, v] of Object.entries(ledger.records)) if (fresh[k] && fresh[k]!.hash !== v.hash) problems.push(`record ${k} changed since the ledger was written`);
    for (const k of Object.keys(ledger.records)) if (!fresh[k]) problems.push(`record ${k} is no longer present`);
  }
  return problems;
}
