/**
 * Prior-work dossier: “how far have others got?” for a candidate problem, built deterministically from scholarly
 * databases (arXiv, OpenAlex, Semantic Scholar, zbMATH, OEIS), the open-problem index and the experience library.
 * It extracts claimed progress (proofs, partial cases, bounds, verified ranges), methods and reported obstacles from
 * titles/abstracts, and classifies the problem's status. Everything here is untrusted literature data with its source
 * attached: it is reused as leads and context, never as trusted theorems, and originality is never guaranteed.
 */
import type { LiteratureRecord } from '../types.ts';
import type { SearchReport } from '../literature/clients.ts';
import { searchAll, titleSimilarity } from '../literature/clients.ts';
import type { ExperienceLibrary } from '../experience/library.ts';
import type { MemoryStore } from '../memory/db.ts';
import { searchProblems, type IndexedProblem } from './problem-index.ts';

export type OpenStatus = 'CONFIRMED_OPEN' | 'APPARENTLY_OPEN' | 'PARTIALLY_SOLVED' | 'ALREADY_SOLVED' | 'UNKNOWN';
export interface ProgressItem { kind: 'solved' | 'partial' | 'bound' | 'computation' | 'method' | 'obstacle'; text: string; source: string; year: string | null; verifiedId: boolean }
export interface PriorWork {
  status: OpenStatus; statusReason: string; queries: string[]; databases: SearchReport['databases'];
  papers: Array<{ title: string; id: string; year: string | null; similarity: number; verified: boolean; signals: string[]; openSentences?: string[] }>;
  progress: ProgressItem[]; methods: string[]; obstacles: string[]; indexMatches: Array<Pick<IndexedProblem, 'id' | 'title' | 'status' | 'source' | 'references'>>;
  experience: Array<{ id: string; title: string; verification: string; origin: string }>; dossier: string; checkedAt: string;
}

const SOLVED = /\b(proof of|we prove that|we resolve|resolution of|we settle|settles|solution (of|to) the|disproof|disprove|counterexample to|is false|we answer .{0,30}question)\b/i;
const PARTIAL = /\b(special case|partial|for all n ?(?:≤|<=|<|up to)|holds for|we improve|improved bound|lower bound|upper bound|asymptotic|almost all|conditional(ly)? on|assuming)\b/i;
const VERIFIED_RANGE = /\b(verified|checked|computed) (up to|for all|for n ?(?:≤|<))/i;
const METHOD_TERMS = ['sieve', 'induction', 'probabilistic method', 'circle method', 'modular form', 'elliptic curve', 'linear programming', 'semidefinite', 'SAT solver', 'computer search', 'exhaustive search', 'Fourier', 'generating function', 'Lean', 'Coq', 'Isabelle', 'flag algebra', 'entropy', 'polynomial method', 'discharging', 'compactness', 'descent', 'Baker', 'p-adic', 'Chebotarev', 'Dirichlet', 'Erdős–Turán', 'Szemerédi', 'random graph', 'algebraic geometry', 'branch and bound', 'dynamic programming'];
const year = (r: LiteratureRecord) => r.publicationDate?.slice(0, 4) ?? null;
const sentences = (s: string) => s.replace(/\s+/g, ' ').split(/(?<=[.;])\s+(?=[A-Z])/).map((x) => x.trim()).filter((x) => x.length > 20 && x.length < 400);
const plain = (s: string) => s.replace(/\$[^$]*\$/g, ' ').replace(/\\[a-zA-Z]+/g, ' ').replace(/[{}^_]/g, ' ').replace(/\s+/g, ' ').trim();

export function queriesFor(c: { title: string; statement: string; alternativeNames?: string[]; source?: { title?: string } }): string[] {
  const words = plain(c.statement).split(' ').filter((w) => w.length > 3).slice(0, 14).join(' ');
  return [...new Set([plain(c.title), ...(c.alternativeNames ?? []).map(plain), words, c.source?.title ? plain(c.source.title) : '', /A\d{6}/.exec(`${c.title} ${c.statement}`)?.[0] ?? ''].filter((q) => q.length > 3))].slice(0, 5);
}

export async function priorWork(c: { title: string; statement: string; alternativeNames?: string[]; source?: { title?: string }; domain?: string; screeningQueries?: string[] }, deps: { store: MemoryStore; lib?: ExperienceLibrary; search?: typeof searchAll }): Promise<PriorWork> {
  const queries = [...new Set([...queriesFor(c), ...(c.screeningQueries ?? []).slice(0, 3)])];
  let report: SearchReport = { records: [], queries, databases: [] };
  try { report = await (deps.search ?? searchAll)(queries, { perSource: 6 }); } catch (e) { report.databases.push({ name: 'all', ok: false, count: 0, error: (e as Error).message }); }
  const key = plain(`${c.title} ${c.statement}`);
  const papers: PriorWork['papers'] = []; const progress: ProgressItem[] = []; const methods = new Set<string>(); const obstacles: string[] = [];
  for (const r of report.records) {
    const text = `${r.title}. ${r.abstract ?? ''}`;
    const sim = Math.max(titleSimilarity(r.title, c.title), titleSimilarity(r.title, key.slice(0, 200)));
    const signals: string[] = [];
    const src = r.doi ? `doi:${r.doi}` : r.arxivId ? `arXiv:${r.arxivId}` : r.paperId;
    if (sim >= 0.25 || queries.some((q) => q.length > 6 && text.toLowerCase().includes(q.toLowerCase()))) {
      for (const s of sentences(text)) {
        if (SOLVED.test(s)) { signals.push('solved'); progress.push({ kind: 'solved', text: s, source: src, year: year(r), verifiedId: r.verification === 'VERIFIED' }); }
        else if (VERIFIED_RANGE.test(s)) { signals.push('computation'); progress.push({ kind: 'computation', text: s, source: src, year: year(r), verifiedId: r.verification === 'VERIFIED' }); }
        else if (/\b(bound|at least|at most|≤|≥)\b/i.test(s) && PARTIAL.test(s)) { signals.push('bound'); progress.push({ kind: 'bound', text: s, source: src, year: year(r), verifiedId: r.verification === 'VERIFIED' }); }
        else if (PARTIAL.test(s)) { signals.push('partial'); progress.push({ kind: 'partial', text: s, source: src, year: year(r), verifiedId: r.verification === 'VERIFIED' }); }
        if (/\b(fails?|cannot|obstruction|barrier|does not (extend|work|apply)|no .{0,20} can)\b/i.test(s)) obstacles.push(`${s} [${src}]`);
      }
      for (const m of METHOD_TERMS) if (text.toLowerCase().includes(m.toLowerCase())) methods.add(m);
    }
    papers.push({ title: r.title, id: src, year: year(r), similarity: Number(sim.toFixed(2)), verified: r.verification === 'VERIFIED', signals: [...new Set(signals)],
      openSentences: sentences(r.abstract ?? '').filter((sentence) => /\b(?:remains? open|open (?:problem|question|conjecture)|(?:we|it is) conjectur(?:e|ed)|still unknown|unresolved|yet to be (?:proved|resolved))\b/i.test(sentence)).slice(0, 8) });
  }
  papers.sort((a, b) => b.similarity - a.similarity);
  const index = searchProblems(deps.store, { text: `${c.title} ${plain(c.statement)}`, limit: 5 }).filter((p) => titleSimilarity(p.title, c.title) >= 0.3 || titleSimilarity(plain(p.statement), key) >= 0.35);
  const experience = deps.lib ? deps.lib.retrieve({ text: `${c.title} ${plain(c.statement)}`, domain: c.domain, limit: 8, includeLeads: true }).filter((e) => !e.revokedAt).map((e) => ({ id: e.id, title: e.title, verification: e.verification, origin: e.origin })) : [];
  const ok = report.databases.filter((d) => d.ok).length;
  const strongSolved = papers.filter((p) => p.signals.includes('solved') && p.similarity >= 0.45);
  const strongPartial = papers.filter((p) => (p.signals.includes('partial') || p.signals.includes('bound') || p.signals.includes('computation')) && p.similarity >= 0.3);
  let status: OpenStatus; let statusReason: string;
  if (index.some((p) => p.status === 'SOLVED')) { status = 'ALREADY_SOLVED'; statusReason = `Recorded as solved in ${index.find((p) => p.status === 'SOLVED')!.source}.`; }
  else if (strongSolved.length) { status = 'ALREADY_SOLVED'; statusReason = `Literature reports a resolution: ${strongSolved.slice(0, 2).map((p) => `“${p.title}” (${p.id})`).join('; ')}. Check before working on it.`; }
  else if (strongPartial.length) { status = 'PARTIALLY_SOLVED'; statusReason = `Partial results exist: ${strongPartial.slice(0, 3).map((p) => p.id).join(', ')}.`; }
  else if (index.some((p) => p.status === 'OPEN')) { status = 'CONFIRMED_OPEN'; statusReason = `Listed as open by an identified source (${index.find((p) => p.status === 'OPEN')!.source}); no resolution found in a limited search of ${ok} database(s).`; }
  else if (ok) { status = 'APPARENTLY_OPEN'; statusReason = `No resolution found in a limited search of ${ok} database(s) (${queries.length} queries). This does not prove the problem is open.`; }
  else { status = 'UNKNOWN'; statusReason = 'The literature databases could not be searched.'; }
  const prog = [...progress].sort((a, b) => (b.year ?? '').localeCompare(a.year ?? '')).slice(0, 25);
  const dossier = [
    `PRIOR WORK ON: ${c.title}`, `Status (MathLab literature check, not a guarantee): ${status} — ${statusReason}`, '',
    'Progress reported by others (claims quoted from titles/abstracts; verify before relying on them):',
    ...(prog.length ? prog.map((p) => `- [${p.kind}${p.year ? `, ${p.year}` : ''}] ${p.text} (${p.source}${p.verifiedId ? ', identifier resolved' : ''})`) : ['- none found']),
    '', `Methods used in related work: ${[...methods].join(', ') || 'none identified'}`,
    'Obstacles reported:', ...(obstacles.length ? obstacles.slice(0, 8).map((o) => `- ${o}`) : ['- none found']),
    ...(index.length ? ['', 'Open-problem index entries:', ...index.map((p) => `- ${p.title} [${p.status} per ${p.source}]`)] : []),
    ...(experience.length ? ['', 'Related experience already in MathLab (reuse as leads; TRUSTED only if verified):', ...experience.map((e) => `- ${e.id} ${e.title} [${e.verification}${e.origin !== 'distilled' ? `, ${e.origin}` : ''}]`)] : []),
  ].join('\n');
  return { status, statusReason, queries, databases: report.databases, papers: papers.slice(0, 20), progress: prog, methods: [...methods], obstacles: obstacles.slice(0, 10), indexMatches: index.map((p) => ({ id: p.id, title: p.title, status: p.status, source: p.source, references: p.references })), experience, dossier, checkedAt: new Date().toISOString() };
}
