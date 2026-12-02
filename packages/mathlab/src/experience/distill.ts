/**
 * Experience Distiller — turns records MathLab already keeps into reusable experience. Deterministic and cheap:
 * no model calls. It separates mathematical facts (status from hypergraph evidence), heuristics (method track
 * records, typical review errors) and unverified leads (open problems, failed routes), attaches conditions,
 * limitations and evidence, deduplicates by a stable key and versions changed entries.
 */
import type { MemoryStore, Row } from '../memory/db.ts';
import type { HgNode } from '../memory/hypergraph.ts';
import { ExperienceLibrary, detectDomain, levelToStatus, canonicalText, type ExperienceDraft, type ExpCategory } from './library.ts';
import { sha256 } from '../util/core.ts';

export interface DistillReport { researchId: string; created: string[]; versioned: string[]; unchanged: number; revokedFromHypergraph: string[] }

const STRATEGY_METHOD: Record<string, string> = {
  induction: 'induction', 'strong-induction': 'induction', contradiction: 'contradiction', contrapositive: 'contradiction', construction: 'construction',
  extremal: 'extremal', invariant: 'invariant', combinatorial: 'combinatorial', direct: 'direct', 'counterexample-search': 'exact-computation',
};

function researchInfo(store: MemoryStore, researchId: string): { title: string; statement: string; domain: string; domains: string[]; state: string } {
  const r = store.get<Row>('SELECT title, statement, state FROM research WHERE id = ?', researchId);
  const w = store.get<{ json: string }>('SELECT json FROM working_memory WHERE research_id = ?', researchId);
  const plan = w ? (JSON.parse(w.json).plan as { domains?: string[] } | undefined) : undefined;
  const domains = plan?.domains ?? [];
  const title = String(r?.title ?? researchId); const statement = String(r?.statement ?? '');
  return { title, statement, domains, domain: detectDomain(`${domains.join(' ')} ${title} ${statement}`), state: String(r?.state ?? '') };
}

export function distillResearch(store: MemoryStore, researchId: string, lib = new ExperienceLibrary(store)): DistillReport {
  const info = researchInfo(store, researchId);
  const rep: DistillReport = { researchId, created: [], versioned: [], unchanged: 0, revokedFromHypergraph: [] };
  const put = (d: ExperienceDraft) => { const r = lib.upsert(d, { verifiedNow: true }); if (r.action === 'created') rep.created.push(r.id); else if (r.action === 'versioned') rep.versioned.push(r.id); else rep.unchanged++; return r.id; };
  const base = { domain: info.domain, sourceResearch: researchId, sourceTitle: info.title, origin: 'distilled' as const, sources: [] as string[], related: [] as string[] };
  const tags = (...extra: string[]) => [...new Set([...info.domains.map((d) => d.toLowerCase()), ...extra].filter(Boolean))].slice(0, 8);
  const revoked = new Set(store.all<{ node_id: string }>('SELECT node_id FROM kb_revocations').map((r) => r.node_id));
  const nodes = store.all<HgNode>("SELECT * FROM hg_nodes WHERE research_id = ? AND status <> 'SUPERSEDED'", researchId);
  const nodeExp = new Map<string, string>();

  // 1) Mathematical facts: established statements. Status strictly from the recorded evidence level.
  for (const n of nodes) {
    if (!['Theorem', 'Lemma', 'Corollary', 'MathematicalStatement', 'Counterexample'].includes(n.kind)) continue;
    const key = `node|${n.kind}|${n.canon_hash}|${n.signature_hash}`;
    if (n.status === 'REFUTED' || revoked.has(n.id)) {
      const ex = lib.byKey(key);
      if (ex && !ex.revokedAt) { lib.revoke(ex.id, n.status === 'REFUTED' ? 'refuted in the research hypergraph' : 'revoked in the knowledge bank'); rep.revokedFromHypergraph.push(ex.id); }
      continue;
    }
    if (n.status === 'NEEDS_REVERIFICATION') { const ex = lib.byKey(key); if (ex) store.run('UPDATE experiences SET needs_review = 1 WHERE id = ?', ex.id); continue; }
    if (n.status !== 'ESTABLISHED') continue;
    const payload = JSON.parse(n.payload_json || '{}') as Record<string, unknown>;
    const partial = /special case|partial|for n ≤|for n <=|conditional|assuming|under the hypothesis/i.test(n.statement);
    const verification = partial && levelToStatus(n.level) === 'RIGOROUS_PROOF_REVIEWED' ? 'CONDITIONAL' : levelToStatus(n.level);
    const premises = store.all<{ premise_id: string }>("SELECT p.premise_id FROM hg_route_premises p JOIN hg_routes r ON r.id = p.route_id WHERE r.target = ? AND r.status = 'ESTABLISHED'", n.id).map((p) => p.premise_id);
    const category: ExpCategory = n.kind === 'Counterexample' ? 'counterexample' : n.kind === 'Lemma' ? 'lemma' : 'theorem';
    const id = put({
      ...base, key, category, nodeId: n.id, title: `${n.label}${n.kind === 'Counterexample' ? '' : ` (${n.kind.toLowerCase()})`}`, tags: tags(category),
      statement: n.statement, conditions: premises.length ? `Uses ${premises.length} premise(s) recorded in the research hypergraph; check they apply in the new setting.` : 'Applies exactly as stated; check every hypothesis and quantifier in the new setting.',
      method: String(payload.strategy ?? payload.method ?? ''), justification: `Established in "${info.title}" at evidence level ${n.level}${n.direct_ref ? ` (evidence ${n.direct_ref})` : ''}.`,
      limitations: partial ? 'Proved only for the stated special case or under the stated hypotheses; the general statement is not established.' : 'No generalisation beyond the exact statement is established.',
      verification, evidence: { researchId, nodeId: n.id, canonHash: n.canon_hash, signatureHash: n.signature_hash, level: n.level, ref: n.direct_ref, premises },
      leanTheorem: n.level === 'FORMAL' ? String(payload.theorem ?? 'mathlab_main') : null,
    });
    nodeExp.set(n.id, id);
  }
  // dependency links between experiences mirror hypergraph premises
  for (const [nid, eid] of nodeExp) {
    for (const p of store.all<{ premise_id: string }>("SELECT p.premise_id FROM hg_route_premises p JOIN hg_routes r ON r.id = p.route_id WHERE r.target = ? AND r.status = 'ESTABLISHED'", nid)) {
      const dep = nodeExp.get(p.premise_id); if (dep) lib.link(eid, dep, 'depends-on');
    }
  }

  // 2) Formal verification experience (Lean): what was formalised, toolchain, axioms.
  for (const n of nodes.filter((x) => x.kind === 'FormalProof' && x.status === 'ESTABLISHED')) {
    const p = JSON.parse(n.payload_json || '{}') as Record<string, unknown>;
    put({
      ...base, key: `lean|${n.canon_hash}`, category: 'lean-experience', nodeId: n.id, title: `Lean formalization: ${n.label}`, tags: tags('lean', 'formal-verification'),
      statement: n.statement, conditions: 'Lean 4 statement locked before proving; only trusted axioms allowed.', method: `Toolchain ${String(p.leanVersion ?? p.toolchain ?? 'pinned')}; axioms ${JSON.stringify(p.axioms ?? [])}.`,
      justification: 'Kernel-checked by Lean.', limitations: 'Proves the locked formal statement; its alignment with the natural-language statement was checked separately.',
      verification: 'FORMALLY_VERIFIED', evidence: { researchId, nodeId: n.id, fileHash: p.fileHash ?? null, projectDir: p.projectDir ?? null }, leanTheorem: 'mathlab_main',
    });
  }

  // 3) Method track records (cross-project): one entry per domain × strategy, a heuristic — never a fact.
  // Only strategies this research actually tried, with their record across all projects in the same domain.
  const hasOutcomes = !!store.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'strategy_outcomes'");
  const outcomes = !hasOutcomes ? [] : store.all<{ strategy: string; outcome: string; c: number }>('SELECT strategy, outcome, COUNT(*) AS c FROM strategy_outcomes WHERE domain = ? AND strategy IN (SELECT strategy FROM strategy_outcomes WHERE research_id = ?) GROUP BY strategy, outcome', info.domain, researchId);
  const byStrategy = new Map<string, Record<string, number>>();
  for (const o of outcomes) byStrategy.set(o.strategy, { ...(byStrategy.get(o.strategy) ?? {}), [o.outcome]: (byStrategy.get(o.strategy)?.[o.outcome] ?? 0) + Number(o.c) });
  for (const [strategy, c] of byStrategy) {
    const success = (c.success ?? 0) + (c.refuted ?? 0); const fail = c.fail ?? 0;
    const projects = store.all<{ research_id: string }>('SELECT DISTINCT research_id FROM strategy_outcomes WHERE domain = ? AND strategy = ?', info.domain, strategy).map((r) => r.research_id);
    put({
      ...base, sourceResearch: projects.length === 1 ? projects[0]! : researchId, key: `method|${info.domain}|${strategy}|${success > 0 ? 'works' : 'fails'}`,
      category: success > 0 ? 'proven-method' : 'failed-method', nodeId: null, title: `${strategy} in ${info.domain.replace('-', ' ')}`, tags: tags(STRATEGY_METHOD[strategy] ?? strategy, 'method'),
      statement: `${strategy}: ${success} successful and ${fail} failed attempt(s) across ${projects.length} project(s).`, conditions: 'A track record, not a guarantee: success depends on the statement\'s structure.',
      method: strategy, justification: 'Counted from recorded strategy outcomes (successes are routes that survived review or verification).', limitations: success ? 'Past success does not imply applicability to a new statement.' : 'Failure was recorded in the listed projects only.',
      verification: 'HEURISTIC', evidence: { outcomes: c, projects }, leanTheorem: null,
    });
  }

  // 4) Failed approaches and dead ends (failure memory).
  for (const f of store.all<Row>('SELECT * FROM failures WHERE research_id = ? ORDER BY created_at', researchId)) {
    const kind = String(f.kind);
    put({
      ...base, key: `fail|${info.domain}|${sha256(canonicalText(String(f.description))).slice(0, 24)}`, category: kind === 'counterexample' ? 'dead-end' : 'failed-method', nodeId: null,
      title: String(f.description).slice(0, 90), tags: tags('failed'), statement: String(f.description), conditions: String(f.retry_conditions ?? 'Retry only with a substantially different idea.'),
      method: '', justification: `Recorded failure: ${String(f.reason)}`, limitations: 'Observed in one research context.', verification: String(f.verification_status) === 'REFUTED' ? 'REFUTED' : 'HEURISTIC',
      evidence: { researchId, failureId: f.id }, leanTheorem: null,
    });
  }

  // 5) Typical review errors (patterns, de-identified from verdicts: no PASS/REJECT judgments are stored).
  for (const g of store.all<{ category: string; c: number; d: string }>("SELECT category, COUNT(*) AS c, MAX(description) AS d FROM issues WHERE research_id = ? AND severity IN ('CRITICAL','MAJOR') GROUP BY category", researchId)) {
    put({
      ...base, key: `review|${info.domain}|${g.category}`, category: 'review-error', nodeId: null, title: `Typical error: ${g.category.replace(/-/g, ' ')}`, tags: tags('review', g.category),
      statement: `Referees flagged ${g.c} serious "${g.category}" issue(s). Example: ${g.d.slice(0, 400)}`, conditions: 'Check for this before submitting a proof for review.', method: '',
      justification: 'Aggregated from recorded review issues.', limitations: 'An issue raised by a reviewer is not necessarily a real error.', verification: 'HEURISTIC', evidence: { researchId, count: g.c }, leanTheorem: null,
    });
  }

  // 6) Open problems / bottlenecks at a stop (frontier statements that remain open).
  if (['PARTIAL_RESULT', 'STAGNATED', 'BUDGET_EXCEEDED', 'PAUSED', 'COMPLETED'].includes(info.state)) {
    for (const n of nodes.filter((x) => x.status === 'OPEN' && ['Conjecture', 'Lemma', 'MathematicalStatement', 'ResearchProblem'].includes(x.kind)).slice(0, 12)) {
      put({
        ...base, key: `open|${n.canon_hash}|${n.signature_hash}`, category: 'open-problem', nodeId: n.id, title: `Open: ${n.label}`, tags: tags('open'), statement: n.statement,
        conditions: '', method: '', justification: `Still open when "${info.title}" stopped (${info.state}).`, limitations: 'Not established.', verification: 'UNVERIFIED',
        evidence: { researchId, nodeId: n.id, canonHash: n.canon_hash }, leanTheorem: null,
      });
    }
  }
  return rep;
}
