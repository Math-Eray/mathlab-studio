/**
 * Mathematical Research Memory Bootstrap v1 — a seed experience library from licensed public sources.
 *
 * Deterministic: no model calls, no paid APIs. Sources are read from local clones at recorded commits as untrusted
 * data (never executed). Licensing is audited per source and per material: a repository licence is not assumed to
 * cover the papers, datasets or third-party material inside it. Every record keeps its source, commit, path, file
 * SHA-256, authors and licence.
 *
 * Verification: everything enters the experience library through the regular import interface (`mergeEntries`) and is
 * UNVERIFIED unless re-verified here. The only re-verification done automatically is a Lean kernel check of Mathlib
 * declarations against MathLab's own pinned Mathlib (`#check` + `#print axioms`, standard axioms only): those keep
 * FORMALLY_VERIFIED. Finite computations are not generalised; external AI review is not proof.
 *
 * Open problems (formal-conjectures) go into the separate problem index, never into the theorem library.
 * Benchmark isolation: items overlapping MathLab's evaluation problems or benchmark sets are quarantined, and the
 * `clean-eval` memory profile excludes all seed knowledge.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import type { MemoryStore } from '../../memory/db.ts';
import { MemoryStore as Store } from '../../memory/db.ts';
import { ExperienceLibrary, TRUSTED, detectDomain, type Experience, type ExpCategory, type ExpStatus } from '../library.ts';
import { mergeEntries, writeMemoryMarkdown } from '../markdown.ts';
import { exportMemoryBundle } from '../bundle.ts';
import { upsertProblems, type IndexedProblem } from '../../discovery/problem-index.ts';
import { MATHLIB, mathlibDir, mathlibStatus } from '../../tools/mathlib.ts';
import { mathlabHome, runProcess } from '../../util/system.ts';
import { nowIso, sha256 } from '../../util/core.ts';

export interface SeedSource { id: string; repo: string; dir: () => string; kind: string }
export const SEED_SOURCES: SeedSource[] = [
  { id: 'kbr-math-research', repo: 'kbr-/math-research', dir: () => srcDir('kbr-_math-research'), kind: 'research record + claim registry' },
  { id: 'math-rsi', repo: 'lisresearchgroup/math-rsi', dir: () => srcDir('lisresearchgroup_math-rsi'), kind: 'research cases + domain plugins' },
  { id: 'continual-graph-memory', repo: 'uclanlp/continual-graph-memory', dir: () => srcDir('uclanlp_continual-graph-memory'), kind: 'agent framework + experiment records' },
  { id: 'leandojo', repo: 'lean-dojo/LeanDojo', dir: () => srcDir('lean-dojo_LeanDojo'), kind: 'Lean tooling' },
  { id: 'leandojo-v2', repo: 'lean-dojo/LeanDojo-v2', dir: () => srcDir('lean-dojo_LeanDojo-v2'), kind: 'Lean tooling' },
  { id: 'mathlib4', repo: 'leanprover-community/mathlib4', dir: () => join(mathlibDir(), '.lake', 'packages', 'mathlib'), kind: 'formal mathematics library' },
  { id: 'research-math-agent', repo: 'sjtuytc/ResearchMathAgent', dir: () => srcDir('sjtuytc_ResearchMathAgent'), kind: 'agent framework' },
  { id: 'formal-conjectures', repo: 'google-deepmind/formal-conjectures', dir: () => srcDir('google-deepmind_formal-conjectures'), kind: 'formalised problem statements' },
  { id: 'danus', repo: 'nonibytes/danus', dir: () => srcDir('nonibytes_danus'), kind: 'agent framework' },
];
export const seedRoot = (): string => join(mathlabHome(), 'seed');
const srcDir = (d: string) => join(process.env.MATHLAB_SEED_SOURCES ?? join(mathlabHome(), 'seed-sources'), d);

export interface LicenseAudit { source: string; repo: string; url: string; commit: string; files: number; licenseFiles: string[]; spdx: string[]; notices: string[]; dataTypes: string; decision: 'import' | 'partial' | 'reject'; terms: string; attribution: string }
export interface SeedRecord { raw: Partial<Experience>; source: string; path: string; fileSha256: string; lean?: { module: string; name: string } }
export interface Rejection { source: string; item: string; reason: string; count?: number }

const read = (p: string) => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };
function walk(d: string, root = d, out: string[] = [], depth = 0): string[] {
  if (!existsSync(d) || depth > 10) return out;
  for (const e of readdirSync(d, { withFileTypes: true })) { if (['.git', '.lake', 'node_modules'].includes(e.name)) continue; const p = join(d, e.name); if (e.isDirectory()) walk(p, root, out, depth + 1); else out.push(relative(root, p)); }
  return out;
}
async function gitCommit(dir: string): Promise<string> { const r = await runProcess('git', ['-C', dir, 'rev-parse', 'HEAD'], { timeoutMs: 20_000 }); return r.code === 0 ? r.stdout.trim() : 'unknown'; }
const fileHash = (p: string) => (existsSync(p) ? sha256(readFileSync(p)) : '');

// ─── Phase 1: source audit ───────────────────────────────────────────────────────
export async function auditSource(s: SeedSource): Promise<LicenseAudit> {
  const dir = s.dir();
  const url = `https://github.com/${s.repo}`;
  if (!existsSync(dir)) return { source: s.id, repo: s.repo, url, commit: 'not cloned', files: 0, licenseFiles: [], spdx: [], notices: [], dataTypes: s.kind, decision: 'reject', terms: 'source not available locally', attribution: '' };
  const commit = s.id === 'mathlib4' ? MATHLIB.rev : await gitCommit(dir);
  const top = readdirSync(dir);
  const licenseFiles = top.filter((f) => /^(licen[sc]e|copying|notice|third_party_notices|attribution|licenses|authors)/i.test(f));
  const text = licenseFiles.map((f) => (statSync(join(dir, f)).isDirectory() ? readdirSync(join(dir, f)).map((x) => read(join(dir, f, x))).join('\n') : read(join(dir, f)))).join('\n');
  const spdx = [...new Set([/Apache License[\s\S]{0,40}Version 2\.0/i.test(text) && 'Apache-2.0', /MIT License|Permission is hereby granted, free of charge/i.test(text) && 'MIT', /Creative Commons Attribution 4\.0|CC BY 4\.0|CC-BY-4\.0/i.test(text) && 'CC-BY-4.0'].filter(Boolean) as string[])];
  const files = walk(dir).length;
  const notices = licenseFiles.filter((f) => /notice|third|attribution/i.test(f));
  const per: Record<string, Pick<LicenseAudit, 'decision' | 'terms' | 'attribution'>> = {
    'kbr-math-research': { decision: 'partial', terms: 'MIT for software; CC BY 4.0 for original research writing and claim metadata (attribution required, changes indicated). Third-party papers keep their own rights and are NOT imported.', attribution: 'Kamil Braun, “Noemesis: A Framework for Autonomous Mathematical Research” (kbr-/math-research)' },
    'math-rsi': { decision: 'partial', terms: 'MIT (repository LICENSE). Only case summaries and domain-skill descriptions are summarised; third-party tables, papers and datasets referenced by the cases are not imported.', attribution: 'SII MathRSI Team (lisresearchgroup/math-rsi), MIT' },
    'continual-graph-memory': { decision: 'partial', terms: 'Apache-2.0. Benchmark problems (IMO-ProofBench, FirstProofBench, Erdős runs) and manuscripts are excluded; only documented verification/evaluation lessons are summarised.', attribution: 'Authors of “Continual Graph Memory for Mathematical Research Agents” (uclanlp/continual-graph-memory), Apache-2.0' },
    leandojo: { decision: 'partial', terms: 'MIT. Software only; benchmark datasets (Zenodo) are separate and not imported. Only documented evaluation lessons are summarised.', attribution: 'LeanDojo Team (lean-dojo/LeanDojo), MIT' },
    'leandojo-v2': { decision: 'partial', terms: 'MIT. Software only; no mathematical results.', attribution: 'LeanDojo (lean-dojo/LeanDojo-v2), MIT' },
    mathlib4: { decision: 'import', terms: 'Apache-2.0. Declarations, statements and docstrings at the pinned commit, with attribution; re-verified with MathLab’s own Lean/Mathlib.', attribution: 'The Mathlib Community (leanprover-community/mathlib4), Apache-2.0' },
    'research-math-agent': { decision: 'reject', terms: 'No LICENSE file in the repository (the README shows an MIT badge whose link target does not exist). Without a licence grant, no content is imported; its listed datasets have their own licences and are not in the repository.', attribution: 'sjtuytc/ResearchMathAgent' },
    'formal-conjectures': { decision: 'import', terms: 'Apache-2.0. Problem statements go to the separate open-problem index (questions, not theorems); proofs/answers recorded there are not imported as trusted results.', attribution: 'Google DeepMind and the Formal Conjectures authors (google-deepmind/formal-conjectures), Apache-2.0' },
    danus: { decision: 'partial', terms: 'Apache-2.0. The example fact graph is hand-authored sample data (not verified) and is rejected; only documented verification lessons are summarised.', attribution: 'Danus authors (nonibytes/danus), Apache-2.0' },
  };
  const p = per[s.id]!;
  const effective = !spdx.length && p.decision !== 'reject' ? { ...p, decision: 'reject' as const, terms: `No licence text found; nothing imported. (${p.terms})` } : p;
  return { source: s.id, repo: s.repo, url, commit, files, licenseFiles, spdx, notices, dataTypes: s.kind, ...effective };
}

// ─── Phase 2: extraction ─────────────────────────────────────────────────────────
const MATHLIB_MODULES: Array<{ m: string; domain: string; tags: string[] }> = [
  ...['ArithmeticFunction/Misc', 'ArithmeticFunction/Moebius', 'ArithmeticFunction/Defs'].map((m) => ({ m: `NumberTheory/${m}`, domain: 'number-theory', tags: ['multiplicative-arithmetic-functions'] })),
  ...['Divisors', 'Wilson', 'LucasLehmer', 'LegendreSymbol/QuadraticReciprocity', 'Bertrand', 'LucasPrimality', 'PrimesCongruentOne', 'SumPrimeReciprocals', 'Multiplicity', 'Harmonic/Int', 'Padics/PadicVal/Basic', 'FrobeniusNumber'].map((m) => ({ m: `NumberTheory/${m}`, domain: 'number-theory', tags: ['elementary-number-theory'] })),
  ...['SumTwoSquares', 'SumFourSquares', 'FLT/Four', 'FLT/Three', 'Pell', 'PythagoreanTriples'].map((m) => ({ m: `NumberTheory/${m}`, domain: 'number-theory', tags: ['diophantine-equations'] })),
  { m: 'Data/Nat/Totient', domain: 'number-theory', tags: ['multiplicative-arithmetic-functions'] }, { m: 'Data/Nat/Factorization/Basic', domain: 'number-theory', tags: ['factorization'] }, { m: 'Data/Nat/Choose/Central', domain: 'combinatorics', tags: ['binomial'] },
  ...['Pigeonhole', 'Hall/Basic', 'SetFamily/LYM', 'Additive/CauchyDavenport', 'Schnirelmann', 'Additive/ErdosGinzburgZiv', 'SetFamily/HarrisKleitman'].map((m) => ({ m: `Combinatorics/${m}`, domain: 'combinatorics', tags: ['extremal-combinatorics'] })),
  ...['SimpleGraph/DegreeSum', 'SimpleGraph/Matching', 'SimpleGraph/Hamiltonian'].map((m) => ({ m: `Combinatorics/${m}`, domain: 'graph-theory', tags: ['graph-theory'] })),
  { m: 'GroupTheory/Sylow', domain: 'algebra', tags: ['group-theory'] }, { m: 'FieldTheory/Finite/Basic', domain: 'algebra', tags: ['finite-fields'] }, { m: 'RingTheory/Polynomial/Cyclotomic/Basic', domain: 'algebra', tags: ['cyclotomic-polynomials'] },
];

/** Docstring theorems of a Lean file with their fully qualified names. */
export function leanDocTheorems(src: string): Array<{ name: string; doc: string; line: number }> {
  const out: Array<{ name: string; doc: string; line: number }> = [];
  const lines = src.split('\n'); const ns: Array<{ kind: 'ns' | 'sec'; name: string }> = [];
  let pendingDoc: string | null = null; let docBuf: string[] | null = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (docBuf) { docBuf.push(l); if (l.includes('-/')) { pendingDoc = docBuf.join('\n').replace(/^\s*\/--\s*/, '').replace(/-\/\s*$/, '').trim(); docBuf = null; } continue; }
    if (/^\s*\/--/.test(l)) { if (l.includes('-/') && l.indexOf('-/') > l.indexOf('/--')) pendingDoc = l.replace(/^\s*\/--\s*/, '').replace(/-\/\s*$/, '').trim(); else docBuf = [l]; continue; }
    let m: RegExpExecArray | null;
    if ((m = /^namespace\s+(\S+)/.exec(l))) { for (const part of m[1]!.split('.')) ns.push({ kind: 'ns', name: part }); pendingDoc = null; continue; }
    if ((m = /^(?:noncomputable\s+)?section(?:\s+(\S+))?\s*$/.exec(l))) { ns.push({ kind: 'sec', name: m[1] ?? '' }); pendingDoc = null; continue; }
    if ((m = /^end(?:\s+(\S+))?\s*$/.exec(l))) { const parts = m[1] ? m[1].split('.') : ['']; for (let k = 0; k < parts.length; k++) ns.pop(); pendingDoc = null; continue; }
    if ((m = /^(?:@\[[^\]]*\]\s*)?(protected\s+|private\s+|nonrec\s+)*(theorem|lemma)\s+([^\s(:{[]+)/.exec(l))) {
      if (pendingDoc && !/private/.test(m[1] ?? '')) {
        const raw = m[3]!;
        const name = raw.startsWith('_root_.') ? raw.slice(7) : [...ns.filter((x) => x.kind === 'ns').map((x) => x.name), raw].join('.');
        out.push({ name, doc: pendingDoc.replace(/\s+/g, ' '), line: i + 1 });
      }
      pendingDoc = null; continue;
    }
    if (l.trim() && !/^\s*@\[/.test(l) && !/^\s*--/.test(l)) pendingDoc = /^(theorem|lemma)/.test(l.trim()) ? pendingDoc : null;
  }
  return out;
}

function mathlibRecords(dir: string, commit: string): SeedRecord[] {
  const out: SeedRecord[] = [];
  for (const { m, domain, tags } of MATHLIB_MODULES) {
    const path = `Mathlib/${m}.lean`; const full = join(dir, path); if (!existsSync(full)) continue;
    const src = read(full); const h = sha256(src); const module = `Mathlib.${m.replace(/\//g, '.')}`;
    for (const t of leanDocTheorems(src)) {
      const title = t.doc.replace(/`/g, '').split(/(?<=\.)\s/)[0]!.slice(0, 140);
      out.push({ source: 'mathlib4', path, fileSha256: h, lean: { module, name: t.name }, raw: {
        key: `seed|mathlib|${t.name}`, title: `${title} (${t.name.split('.').pop()})`, category: 'theorem' as ExpCategory, domain, tags: [...tags, 'mathlib', 'formal-theorem-proving'],
        sourceResearch: null, sourceTitle: `Mathlib ${MATHLIB.tag} — ${module}`, statement: t.doc, conditions: 'Exactly the hypotheses of the Lean statement (explicit, implicit and typeclass arguments).',
        method: `Reuse in Lean with \`exact ${t.name} …\` / \`apply ${t.name}\` (import ${module}).`, justification: 'Formal proof in Mathlib; re-checked against MathLab’s pinned Mathlib (kernel check + axiom audit).',
        limitations: 'The docstring is an informal summary; the Lean statement recorded in the evidence is authoritative.', related: [], sources: [`https://github.com/leanprover-community/mathlib4/blob/${commit}/${path}#L${t.line}`],
        verification: 'FORMALLY_VERIFIED' as ExpStatus, evidence: { source: 'leanprover-community/mathlib4', commit, path, line: t.line, fileSha256: h, license: 'Apache-2.0', attribution: 'The Mathlib Community' }, leanTheorem: t.name,
      } });
    }
  }
  return out;
}

/** Re-verify Mathlib declarations with MathLab's Lean/Mathlib: elaborated statement + axioms. Cached by file hash. */
export async function verifyLeanBatch(records: SeedRecord[], opts: { cache: Record<string, unknown>; parallel?: number; log?: (s: string) => void } ): Promise<{ checked: number; ok: number; failed: Array<{ name: string; reason: string }> }> {
  const st = mathlibStatus(); const failed: Array<{ name: string; reason: string }> = [];
  if (!st.ready) { for (const r of records) failed.push({ name: r.lean!.name, reason: `Mathlib not ready: ${st.problems.join('; ')}` }); return { checked: 0, ok: 0, failed }; }
  const byModule = new Map<string, SeedRecord[]>();
  for (const r of records) if (r.lean) byModule.set(r.lean.module, [...(byModule.get(r.lean.module) ?? []), r]);
  const work = join(st.dir, '.seed-check'); mkdirSync(work, { recursive: true });
  const lake = join(homedir(), '.elan', 'bin', 'lake');
  let ok = 0; let checked = 0;
  const jobs = [...byModule.entries()];
  const runOne = async ([module, recs]: [string, SeedRecord[]]) => {
    const cacheKey = `${MATHLIB.rev}|${module}|${recs[0]!.fileSha256}`;
    let results = opts.cache[cacheKey] as Record<string, { type?: string; axioms?: string[]; error?: string }> | undefined;
    if (!results) {
      const file = join(work, `${module.replace(/\./g, '_')}.lean`);
      const lines = [`import ${module}`]; const at: Record<number, { name: string; what: 'check' | 'axioms' }> = {};
      for (const r of recs) { lines.push(`#check @${r.lean!.name}`); at[lines.length] = { name: r.lean!.name, what: 'check' }; lines.push(`#print axioms ${r.lean!.name}`); at[lines.length] = { name: r.lean!.name, what: 'axioms' }; }
      writeFileSync(file, lines.join('\n'));
      const p = await runProcess(lake, ['env', 'lean', '--json', relative(st.dir, file)], { cwd: st.dir, timeoutMs: 20 * 60_000 });
      results = {};
      for (const line of p.stdout.split('\n')) {
        if (!line.startsWith('{')) continue;
        let msg: { pos: { line: number }; severity: string; data: string }; try { msg = JSON.parse(line); } catch { continue; }
        const a = at[msg.pos.line]; if (!a) continue;
        const cur = (results[a.name] ??= {});
        if (msg.severity === 'error') cur.error = msg.data.slice(0, 300);
        else if (a.what === 'check') cur.type = msg.data;
        else { const m = /depends on axioms: \[([^\]]*)\]/.exec(msg.data); cur.axioms = m ? m[1]!.split(',').map((x) => x.trim()).filter(Boolean) : /does not depend on any axioms/.test(msg.data) ? [] : cur.axioms; }
      }
      if (p.code !== 0 && !Object.keys(results).length) for (const r of recs) results[r.lean!.name] = { error: `lean exited ${p.code}: ${(p.stderr || p.stdout).slice(-200)}` };
      opts.cache[cacheKey] = results;
      opts.log?.(`  lean ${module}: ${recs.length} declarations`);
    }
    for (const r of recs) {
      checked++;
      const res = results[r.lean!.name] ?? { error: 'no output for this declaration' };
      const std = ['propext', 'Classical.choice', 'Quot.sound'];
      const goodAxioms = res.axioms && res.axioms.every((x) => std.includes(x));
      if (res.type && goodAxioms && !res.error && !res.axioms!.includes('sorryAx')) {
        ok++;
        r.raw.statement = `${res.type}\n\n${String(r.raw.statement)}`;
        r.raw.evidence = { ...(r.raw.evidence ?? {}), localLean: { mathlibRev: MATHLIB.rev, toolchain: MATHLIB.toolchain, statement: res.type, axioms: res.axioms } };
      } else {
        failed.push({ name: r.lean!.name, reason: res.error ?? (res.axioms ? `non-standard axioms: ${res.axioms.join(', ')}` : 'no axiom report') });
        r.raw.verification = 'UNVERIFIED';
      }
    }
  };
  const par = opts.parallel ?? 3; let i = 0;
  await Promise.all(Array.from({ length: par }, async () => { while (i < jobs.length) await runOne(jobs[i++]!); }));
  rmSync(work, { recursive: true, force: true });
  return { checked, ok, failed };
}

const AMS_DOMAIN = (ams: string[]): string => { const c = ams[0] ?? ''; return /^11/.test(c) ? 'number-theory' : /^05C/.test(c) ? 'graph-theory' : /^05/.test(c) ? 'combinatorics' : /^03/.test(c) ? 'logic' : /^(1[2-9]|20)/.test(c) ? 'algebra' : /^(2[6-9]|3\d|4\d)/.test(c) ? 'analysis' : /^5[1-8]/.test(c) ? 'geometry' : /^60/.test(c) ? 'probability' : /^68/.test(c) ? 'formal-methods' : 'general'; };
/** formal-conjectures → open-problem index (questions only). */
export function formalConjectureProblems(dir: string, commit: string): { problems: IndexedProblem[]; skipped: Record<string, number> } {
  const problems: IndexedProblem[] = []; const skipped: Record<string, number> = {};
  for (const f of walk(join(dir, 'FormalConjectures')).filter((x) => x.endsWith('.lean') && !/^(Util|ForMathlib)\//.test(x))) {
    const path = `FormalConjectures/${f}`; const src = read(join(dir, path));
    const modTitle = /\/-!\s*#\s*([^\n]+)/.exec(src)?.[1]?.trim() ?? f.replace(/\.lean$/, '').replace(/\//g, ' / ');
    const refs = [...src.matchAll(/\[([^\]]{2,40})\]\s*([^\n]{5,200})/g)].slice(0, 6).map((m) => `${m[1]}: ${m[2]!.trim()}`);
    const re = /(?:\/--([\s\S]*?)-\/\s*)?@\[category\s+(research\s+open|research\s+solved|test|API|textbook)[^\]]*?(?:AMS\s+([\d\s]+))?\]\s*\n\s*theorem\s+([^\s(:{[]+)([\s\S]*?):=/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) {
      const cat = m[2]!.replace(/\s+/g, ' ');
      if (!cat.startsWith('research')) { skipped[cat] = (skipped[cat] ?? 0) + 1; continue; }
      const ams = (m[3] ?? '').trim().split(/\s+/).filter(Boolean).map((x) => x.padStart(2, '0'));
      const doc = (m[1] ?? '').replace(/\s+/g, ' ').trim();
      const formal = `theorem ${m[4]}${m[5]!.replace(/\s+/g, ' ').trim()}`.slice(0, 2000);
      problems.push({ id: `fc:${f.replace(/\.lean$/, '')}:${m[4]}`, source: 'google-deepmind/formal-conjectures', sourceCommit: commit, path, title: `${modTitle} — ${m[4]}`.slice(0, 300), statement: doc || formal, formalStatement: formal, domain: AMS_DOMAIN(ams), ams, status: cat === 'research open' ? 'OPEN' : 'SOLVED', references: refs, license: 'Apache-2.0', attribution: 'Google DeepMind and the Formal Conjectures authors' });
    }
  }
  return { problems, skipped };
}

function kbrRecords(dir: string, commit: string, rejections: Rejection[]): SeedRecord[] {
  const path = 'research/claims/index.json'; const full = join(dir, path); if (!existsSync(full)) return [];
  const h = fileHash(full);
  const d = JSON.parse(read(full)) as { claims: Array<{ id: string; summary: string; assessment: string; record: string; mathematical_status: string; formalization: { status: string; scope?: string; artifacts?: Array<{ declarations?: string[]; references?: string[] }> }; topics?: string[]; significance?: { category: string; rationale?: string; novelty?: string } }> };
  const out: SeedRecord[] = []; const tally = new Map<string, number>();
  const reject = (reason: string) => tally.set(reason, (tally.get(reason) ?? 0) + 1);
  for (const c of d.claims) {
    const sig = c.significance?.category ?? 'unknown';
    if (c.mathematical_status === 'retracted') { reject('retracted by the source'); continue; }
    if (c.mathematical_status === 'context' || sig === 'context') { reject('context item, not a result'); continue; }
    if (sig === 'route_specific') { reject('route-specific step of one proof attempt (not transferable)'); continue; }
    const formal = c.formalization?.status === 'complete';
    const claimed: ExpStatus = c.mathematical_status === 'established' && formal ? 'FORMALLY_VERIFIED' : c.mathematical_status === 'finite_check' ? 'EXACT_COMPUTATION' : c.mathematical_status === 'conditional' ? 'CONDITIONAL' : c.mathematical_status === 'conjecture' ? 'UNVERIFIED' : 'RIGOROUS_PROOF_REVIEWED';
    const category: ExpCategory = c.mathematical_status === 'conjecture' ? 'open-problem' : c.mathematical_status === 'refutation' ? 'counterexample' : sig === 'negative_result' ? ((c.topics ?? []).includes('method-obstructions') ? 'failed-method' : 'dead-end') : c.mathematical_status === 'finite_check' ? 'computation-technique' : sig === 'general_tool' ? 'lemma' : 'theorem';
    const decls = (c.formalization?.artifacts ?? []).flatMap((a) => a.declarations ?? []);
    out.push({ source: 'kbr-math-research', path, fileSha256: h, raw: {
      key: `seed|kbr|${c.id}`, title: c.summary.slice(0, 180), category, domain: 'logic', tags: [...(c.topics ?? []), 'proof-complexity', sig],
      sourceResearch: null, sourceTitle: 'Noemesis research record (Kamil Braun), CC BY 4.0', statement: `${c.summary}.${c.assessment ? ` Recorded assessment: ${c.assessment}` : ''}`,
      conditions: c.formalization?.scope?.slice(0, 600) ?? 'See the cited notebook entry for the exact hypotheses.', method: c.significance?.rationale?.slice(0, 500) ?? '',
      justification: `Source status: ${c.mathematical_status}${formal ? `; Lean formalization recorded as complete upstream (${decls.slice(0, 3).join(', ')})` : ''}. Not re-verified here: upstream pins Lean v4.34.0-rc2 and a different Mathlib.`,
      limitations: 'Summary and assessment as recorded by the source (adapted/abridged). The notebook entry is authoritative; AI review recorded there is not peer review.', related: [], sources: [c.record.match(/\((https?:[^)]+)\)/)?.[1] ?? `https://github.com/kbr-/math-research/blob/${commit}/${path}`],
      verification: claimed, evidence: { source: 'kbr-/math-research', commit, path, claimId: c.id, fileSha256: h, license: 'CC-BY-4.0', attribution: 'Kamil Braun, Noemesis', upstreamLean: decls }, leanTheorem: decls[0] ?? null,
    } });
  }
  for (const [reason, count] of tally) rejections.push({ source: 'kbr-math-research', item: 'claims', reason, count });
  return out;
}

function mathRsiRecords(dir: string, commit: string): SeedRecord[] {
  const out: SeedRecord[] = [];
  const casesPath = 'case-studies/README.md'; const cases = read(join(dir, casesPath)); const ch = sha256(cases);
  for (const sec of cases.split(/\n## /).slice(1)) {
    const title = sec.split('\n')[0]!.trim(); const body = sec.split('\n').slice(1).join('\n').trim();
    const para = body.split(/\n\s*\n/).filter((p) => !/^\[|^#|^\|/.test(p.trim())).slice(0, 2).join(' ').replace(/\s+/g, ' ').slice(0, 1500);
    if (!para) continue;
    const claimed: ExpStatus = /end-to-end Lean|Lean proofs?/i.test(body) ? 'FORMALLY_VERIFIED' : /computer-assisted|checked|certificate|DRAT/i.test(body) ? 'EXACT_COMPUTATION' : 'RIGOROUS_PROOF_REVIEWED';
    out.push({ source: 'math-rsi', path: casesPath, fileSha256: ch, raw: {
      key: `seed|mathrsi|case|${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, title: `MathRSI case: ${title}`, category: 'theorem', domain: detectDomain(`${title} ${para}`), tags: ['math-rsi', 'computer-assisted', 'case-study'],
      sourceResearch: null, sourceTitle: 'MathRSI case studies (SII MathRSI Team), MIT', statement: para, conditions: 'Each per-parameter result has its own verification scope; see the case page.', method: 'See the case’s domain plugin and checkers.',
      justification: 'Reported by the source with its own verification table (Lean, computation, same-model review).', limitations: 'Several results are reviewed only within the same model family and await independent refereeing (stated by the source). Finite checks do not generalise.', related: [], sources: [`https://github.com/lisresearchgroup/math-rsi/blob/${commit}/${casesPath}`],
      verification: claimed, evidence: { source: 'lisresearchgroup/math-rsi', commit, path: casesPath, fileSha256: ch, license: 'MIT', attribution: 'SII MathRSI Team' }, leanTheorem: null,
    } });
  }
  for (const f of walk(join(dir, 'plugins')).filter((x) => x.endsWith('SKILL.md'))) {
    const path = `plugins/${f}`; const t = read(join(dir, path)); const h = sha256(t);
    const name = /^name:\s*(.+)$/m.exec(t)?.[1]?.trim(); const desc = /^description:\s*(.+)$/m.exec(t)?.[1]?.trim();
    if (!name || !desc) continue;
    const headings = [...t.matchAll(/^##\s+(.+)$/gm)].map((m) => m[1]!.trim()).slice(0, 10);
    out.push({ source: 'math-rsi', path, fileSha256: h, raw: {
      key: `seed|mathrsi|skill|${name}`, title: `Method (${name}): ${desc.slice(0, 100)}`, category: /certificate/i.test(name) ? 'computation-technique' : /obstruction/i.test(name) ? 'search-reduction' : 'proven-method', domain: detectDomain(`${name} ${desc} ${headings.join(' ')}`), tags: ['math-rsi', 'domain-method', f.split('/')[0]!],
      sourceResearch: null, sourceTitle: 'MathRSI domain plugin (SII MathRSI Team), MIT', statement: desc, conditions: 'Applies to the problem family the plugin targets.', method: headings.join(' · '), justification: 'Method description from the source’s domain plugin; effectiveness reported in its case studies.',
      limitations: 'A method description, not a theorem. Its track record is the source’s own.', related: [], sources: [`https://github.com/lisresearchgroup/math-rsi/blob/${commit}/${path}`],
      verification: 'HEURISTIC', evidence: { source: 'lisresearchgroup/math-rsi', commit, path, fileSha256: h, license: 'MIT', attribution: 'SII MathRSI Team' }, leanTheorem: null,
    } });
  }
  return out;
}

const LESSON = /prior-answer leak|leak(age)?|contaminat|blinded|not a substitute for|not a complete reproduction|cold-start verifier|sole authority|novel_premises|held[- ]out|data split|re-?run with|false (accept|positive)|retract/i;
function lessonRecords(src: string, repo: string, dir: string, commit: string, files: string[], license: string, attribution: string): SeedRecord[] {
  const out: SeedRecord[] = [];
  for (const path of files) {
    const t = read(join(dir, path)); if (!t) continue; const h = sha256(t);
    for (const para of t.split(/\n\s*\n/)) {
      const p = para.replace(/\s+/g, ' ').trim();
      if (p.length < 80 || p.length > 1400 || !LESSON.test(p) || /^[#|`]/.test(p) || /^- \*\*/.test(p)) continue;
      out.push({ source: src, path, fileSha256: h, raw: {
        key: `seed|${src}|lesson|${sha256(p).slice(0, 16)}`, title: `Verification lesson (${repo.split('/')[1]}): ${p.slice(0, 90)}`, category: 'review-error', domain: 'formal-methods', tags: ['evaluation', 'verification-lesson', src],
        sourceResearch: null, sourceTitle: `${attribution}`, statement: p.slice(0, 900), conditions: 'Applies to evaluating or verifying research agents and their results.', method: '', justification: `Documented by ${repo} (${path}).`,
        limitations: 'Process experience reported by the source, not a mathematical result.', related: [], sources: [`https://github.com/${repo}/blob/${commit}/${path}`],
        verification: 'HEURISTIC', evidence: { source: repo, commit, path, fileSha256: h, license, attribution }, leanTheorem: null,
      } });
    }
  }
  return out.slice(0, 8);
}

// ─── Phase 6: contamination ───────────────────────────────────────────────────────
interface EvalProblem { id: string; text: string; name?: string }
export function evalProblems(evalDir: string): EvalProblem[] {
  const out: EvalProblem[] = [];
  try { for (const p of (JSON.parse(read(join(evalDir, 'problems.json'))) as { problems: Array<{ id: string; statement: string }> }).problems) out.push({ id: p.id, text: p.statement }); } catch { /* missing */ }
  try { for (const p of JSON.parse(read(join(evalDir, 'datasets', 'minif2f-lean4.json'))) as Array<{ id: string; statement: string; source?: { name?: string } }>) out.push({ id: p.id, text: p.statement.replace(/^[\s\S]*?theorem/, 'theorem'), name: p.source?.name }); } catch { /* missing */ }
  return out;
}
const toks = (s: string) => new Set(s.toLowerCase().replace(/\\[a-z]+/g, ' ').match(/[a-z0-9]{3,}/g) ?? []);
const BENCH = /mini-?f2f|imo[- ]?proofbench|firstproofbench|proofnet|putnambench|\baime\b|\bamc ?1[02]\b|leandojo benchmark/i;
export function contamination(items: Array<{ key: string; text: string }>, probs: EvalProblem[]): Map<string, string> {
  const hits = new Map<string, string>();
  const pt = probs.map((p) => ({ ...p, t: toks(p.text) }));
  for (const it of items) {
    if (BENCH.test(it.text)) { hits.set(it.key, `mentions a benchmark (${BENCH.exec(it.text)![0]})`); continue; }
    const a = toks(it.text); if (a.size < 4) continue;
    for (const p of pt) {
      if (p.name && it.text.includes(p.name)) { hits.set(it.key, `names evaluation problem ${p.id}`); break; }
      let inter = 0; for (const x of a) if (p.t.has(x)) inter++;
      const j = inter / (a.size + p.t.size - inter);
      if (j >= 0.5 && inter >= 5) { hits.set(it.key, `overlaps evaluation problem ${p.id} (Jaccard ${j.toFixed(2)})`); break; }
    }
  }
  return hits;
}

// ─── Orchestration ───────────────────────────────────────────────────────────────
export interface SeedReport {
  version: 'seed-v1'; startedAt: string; finishedAt: string; audits: LicenseAudit[];
  extracted: Record<string, number>; duplicates: number; imported: number; versioned: number; unchanged: number; verifiedTheorems: number; unverifiedLeads: number;
  rejected: Rejection[]; quarantined: Array<{ key: string; source: string; reason: string }>; leanFailures: Array<{ name: string; reason: string }>;
  problems: { added: number; updated: number; unchanged: number; total: number; byStatus: Record<string, number>; skipped: Record<string, number> };
  byDomain: Record<string, number>; byStatus: Record<string, number>; files: string[]; zip: string | null;
}

export async function runSeedBootstrap(store: MemoryStore, opts: { out?: string; lean?: boolean; parallel?: number; log?: (s: string) => void; evalDir?: string; zip?: boolean; memoryDir?: string } = {}): Promise<SeedReport> {
  const log = opts.log ?? (() => undefined);
  const out = opts.out ?? join(seedRoot(), 'v1'); mkdirSync(out, { recursive: true });
  mkdirSync(seedRoot(), { recursive: true });
  const statePath = join(seedRoot(), 'state.json');
  const state = existsSync(statePath) ? JSON.parse(read(statePath)) as { leanChecks: Record<string, unknown> } : { leanChecks: {} };
  const startedAt = nowIso();
  const audits: LicenseAudit[] = []; for (const s of SEED_SOURCES) audits.push(await auditSource(s));
  const allowed = (id: string) => audits.find((a) => a.source === id)?.decision !== 'reject';
  const commit = (id: string) => audits.find((a) => a.source === id)!.commit;
  const rejections: Rejection[] = audits.filter((a) => a.decision === 'reject').map((a) => ({ source: a.source, item: 'entire repository', reason: a.terms }));
  const records: SeedRecord[] = [];
  const add = (id: string, f: () => SeedRecord[]) => { if (!allowed(id)) return; const r = f(); log(`${id}: ${r.length} records`); records.push(...r); };
  const src = (id: string) => SEED_SOURCES.find((s) => s.id === id)!.dir();
  add('mathlib4', () => mathlibRecords(src('mathlib4'), commit('mathlib4')));
  add('kbr-math-research', () => kbrRecords(src('kbr-math-research'), commit('kbr-math-research'), rejections));
  add('math-rsi', () => mathRsiRecords(src('math-rsi'), commit('math-rsi')));
  add('continual-graph-memory', () => lessonRecords('continual-graph-memory', 'uclanlp/continual-graph-memory', src('continual-graph-memory'), commit('continual-graph-memory'), ['experiments/README.md', 'docs/security-and-trust.md', 'docs/concepts.md', 'docs/release-notes.md'], 'Apache-2.0', 'Continual Graph Memory authors, Apache-2.0'));
  add('danus', () => lessonRecords('danus', 'nonibytes/danus', src('danus'), commit('danus'), ['docs/security-and-trust.md', 'docs/concepts.md', 'README.md'], 'Apache-2.0', 'Danus authors, Apache-2.0'));
  add('leandojo', () => lessonRecords('leandojo', 'lean-dojo/LeanDojo', src('leandojo'), commit('leandojo'), ['README.md', ...walk(join(src('leandojo'), 'docs')).filter((f) => /\.(md|rst)$/.test(f)).map((f) => `docs/${f}`)], 'MIT', 'LeanDojo Team, MIT'));
  add('leandojo-v2', () => lessonRecords('leandojo-v2', 'lean-dojo/LeanDojo-v2', src('leandojo-v2'), commit('leandojo-v2'), ['README.md'], 'MIT', 'LeanDojo, MIT'));
  if (allowed('continual-graph-memory')) rejections.push({ source: 'continual-graph-memory', item: 'problems/ (IMO-ProofBench, FirstProofBench, Erdős, ADE) and experiment answers', reason: 'benchmark problems, answers and proof traces — excluded for benchmark isolation' }, { source: 'continual-graph-memory', item: '13 manuscripts (PDF/Markdown)', reason: 'not parsed: no verified extraction path; would need independent review' });
  if (allowed('danus')) rejections.push({ source: 'danus', item: 'examples/project/fact_graph (2 facts)', reason: 'hand-authored illustrative sample, explicitly not verifier-accepted; also overlaps MathLab eval problem intro-01 (sum of the first n integers)' });
  if (allowed('leandojo')) rejections.push({ source: 'leandojo', item: 'LeanDojo Benchmark / Benchmark 4 (Zenodo)', reason: 'evaluation datasets — not downloaded, excluded for benchmark isolation' });
  rejections.push({ source: 'kbr-math-research', item: 'research/references (third-party papers and extracted text)', reason: 'third-party material keeps its own rights; not imported' });

  // Deduplicate within the run (e.g. the same skill copied into several plugins): keep the first occurrence.
  const seen = new Set<string>(); let duplicates = 0;
  const unique: SeedRecord[] = [];
  for (const r of records) { if (seen.has(r.raw.key!)) { duplicates++; continue; } seen.add(r.raw.key!); unique.push(r); }
  records.length = 0; records.push(...unique);
  if (duplicates) rejections.push({ source: 'dedup', item: 'duplicate records within this run', reason: 'same source key seen more than once (kept the first)', count: duplicates });
  // Phase 3: verification (Mathlib re-check).
  let leanRes = { checked: 0, ok: 0, failed: [] as Array<{ name: string; reason: string }> };
  const leanRecs = records.filter((r) => r.lean);
  if (opts.lean !== false && leanRecs.length) { log(`verifying ${leanRecs.length} Mathlib declarations with Lean ${MATHLIB.toolchain} / Mathlib ${MATHLIB.tag}…`); leanRes = await verifyLeanBatch(leanRecs, { cache: state.leanChecks, parallel: opts.parallel, log }); writeFileSync(statePath, JSON.stringify(state)); }
  else for (const r of leanRecs) { r.raw.verification = 'UNVERIFIED'; leanRes.failed.push({ name: r.lean!.name, reason: 'Lean verification skipped' }); }
  const locallyVerified = new Set(leanRecs.filter((r) => (r.raw.evidence as { localLean?: unknown } | undefined)?.localLean).map((r) => r.raw.key!));

  // Phase 6: contamination quarantine.
  const quarantine = contamination(records.map((r) => ({ key: r.raw.key!, text: `${r.raw.title} ${r.raw.statement}` })), evalProblems(opts.evalDir ?? join(dirname(dirname(dirname(dirname(new URL(import.meta.url).pathname)))), 'eval')));
  const quarantined = records.filter((r) => quarantine.has(r.raw.key!)).map((r) => ({ key: r.raw.key!, source: r.source, reason: quarantine.get(r.raw.key!)! }));
  const clean = records.filter((r) => !quarantine.has(r.raw.key!));

  // Phase 4: import through the regular interface, in batches (idempotent keys → incremental, resumable).
  const lib = new ExperienceLibrary(store);
  const totals = { imported: 0, versioned: 0, unchanged: 0 };
  for (let i = 0; i < clean.length; i += 250) {
    const rep = mergeEntries(store, clean.slice(i, i + 250).map((r) => ({ ...r.raw, evidence: { ...(r.raw.evidence ?? {}), seed: 'v1' } })), lib, { origin: 'seed', locallyVerified });
    totals.imported += rep.imported.length; totals.versioned += rep.versioned.length; totals.unchanged += rep.unchanged;
    for (const c of rep.conflicts) rejections.push({ source: 'import', item: c.id, reason: c.reason });
    log(`imported batch ${i / 250 + 1}: +${rep.imported.length} new, ${rep.versioned.length} versioned, ${rep.unchanged} unchanged`);
  }
  // Phase 5: problem index.
  let problems: SeedReport['problems'] = { added: 0, updated: 0, unchanged: 0, total: 0, byStatus: {}, skipped: {} };
  let indexed: IndexedProblem[] = [];
  if (allowed('formal-conjectures')) {
    const fc = formalConjectureProblems(src('formal-conjectures'), commit('formal-conjectures'));
    indexed = fc.problems;
    const r = upsertProblems(store, fc.problems);
    problems = { ...r, total: fc.problems.length, byStatus: fc.problems.reduce<Record<string, number>>((a, p) => ({ ...a, [p.status]: (a[p.status] ?? 0) + 1 }), {}), skipped: fc.skipped };
    log(`formal-conjectures: ${fc.problems.length} indexed problems (${JSON.stringify(problems.byStatus)})`);
  }
  rejections.push({ source: 'research-math-agent', item: 'open-problem index', reason: 'no licence grant and no problem data in the repository; nothing indexed from it' });

  const seedEntries = lib.list({ includeRevoked: true }).filter((e) => e.origin === 'seed');
  const byDomain = seedEntries.reduce<Record<string, number>>((a, e) => ({ ...a, [e.domain]: (a[e.domain] ?? 0) + 1 }), {});
  const byStatus = seedEntries.reduce<Record<string, number>>((a, e) => ({ ...a, [e.verification]: (a[e.verification] ?? 0) + 1 }), {});
  const report: SeedReport = {
    version: 'seed-v1', startedAt, finishedAt: nowIso(), audits, extracted: records.reduce<Record<string, number>>((a, r) => ({ ...a, [r.source]: (a[r.source] ?? 0) + 1 }), {}), duplicates,
    ...totals, verifiedTheorems: seedEntries.filter((e) => TRUSTED.has(e.verification)).length, unverifiedLeads: seedEntries.filter((e) => !TRUSTED.has(e.verification)).length,
    rejected: rejections, quarantined, leanFailures: leanRes.failed, problems, byDomain, byStatus, files: [], zip: null,
  };
  report.files = writeSeedReports(report, out, records.length);
  if (opts.memoryDir) writeMemoryMarkdown(store, opts.memoryDir, lib);
  if (opts.zip !== false) report.zip = await buildSeedZip(clean, locallyVerified, report, out, indexed);
  writeFileSync(join(out, 'seed-report.json'), JSON.stringify(report, null, 2));
  return report;
}

/** A seed-only store (no user research) exported as mathlab-research-memory-seed-v1.zip with the reports inside. */
async function buildSeedZip(clean: SeedRecord[], locallyVerified: Set<string>, report: SeedReport, out: string, problems: IndexedProblem[] = []): Promise<string> {
  const tmp = join(out, '.seed-store'); rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
  const s = new Store(join(tmp, 'seed.db'));
  try {
    const lib = new ExperienceLibrary(s);
    for (let i = 0; i < clean.length; i += 250) mergeEntries(s, clean.slice(i, i + 250).map((r) => ({ ...r.raw, evidence: { ...(r.raw.evidence ?? {}), seed: 'v1' } })), lib, { origin: 'seed', locallyVerified });
    const zip = join(out, 'mathlab-research-memory-seed-v1.zip');
    const extra: Record<string, string> = {};
    for (const f of report.files) extra[`reports/${f}`] = read(join(out, f));
    if (problems.length) extra['problem-index.json'] = JSON.stringify({ format: 'mathlab-problem-index/v1', problems });
    await exportMemoryBundle(s, zip, { extraFiles: extra });
    return zip;
  } finally { s.db.close(); rmSync(tmp, { recursive: true, force: true }); }
}

function writeSeedReports(r: SeedReport, out: string, extracted: number): string[] {
  const t = (rows: string[][]) => rows.map((x) => `| ${x.join(' | ')} |`).join('\n');
  const rejCount = r.rejected.reduce((a, x) => a + (x.count ?? 1), 0);
  const files: Record<string, string> = {
    'MEMORY_SOURCE_INDEX.md': ['# Memory source index (seed v1)', '', `Generated ${r.finishedAt}. Every imported record keeps its source repository, commit, path, file SHA-256, licence and attribution in its evidence.`, '', '| Source | Commit | Files | Licence | Decision | Kind |', '|---|---|---|---|---|---|', t(r.audits.map((a) => [`[${a.repo}](${a.url})`, `\`${a.commit.slice(0, 12)}\``, String(a.files), a.spdx.join(', ') || 'none found', a.decision, a.dataTypes])), '', '## Attribution', '', ...r.audits.filter((a) => a.decision !== 'reject').map((a) => `- **${a.repo}** — ${a.attribution}`), '', 'External results are the work of their authors; MathLab does not claim them as original.', ''].join('\n'),
    'LICENSE_AUDIT.md': ['# Licence audit (seed v1)', '', 'A repository licence is not assumed to cover the papers, datasets or third-party material inside it.', '', ...r.audits.map((a) => [`## ${a.repo}`, '', `- Commit: \`${a.commit}\``, `- Licence files: ${a.licenseFiles.join(', ') || 'none'}`, `- Detected: ${a.spdx.join(', ') || 'none'}`, `- Third-party notices: ${a.notices.join(', ') || 'none'}`, `- Decision: **${a.decision}** — ${a.terms}`, `- Attribution: ${a.attribution}`, ''].join('\n'))].join('\n'),
    'IMPORT_REPORT.md': ['# Import report (seed v1)', '', `- Sources audited (actually read): ${r.audits.filter((a) => a.commit !== 'not cloned').length} of ${r.audits.length}`, `- Records extracted: ${extracted} (${Object.entries(r.extracted).map(([k, v]) => `${k} ${v}`).join(', ')})`, `- Duplicates removed within the run: ${r.duplicates}`, `- Imported (new): ${r.imported}; new versions: ${r.versioned}; unchanged (deduplicated on re-run): ${r.unchanged}`, `- Quarantined for benchmark isolation: ${r.quarantined.length}`, `- Rejected: ${rejCount} item(s) in ${r.rejected.length} group(s)`, `- Formally verified theorems (re-checked here): ${r.verifiedTheorems}`, `- Unverified research leads: ${r.unverifiedLeads}`, `- Open-problem index: ${r.problems.total} problems (${Object.entries(r.problems.byStatus).map(([k, v]) => `${k} ${v}`).join(', ')}); skipped categories ${JSON.stringify(r.problems.skipped)}`, '', '## By domain', '', '| Domain | Entries |', '|---|---|', t(Object.entries(r.byDomain).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, String(v)])), '', '## By status', '', '| Status | Entries |', '|---|---|', t(Object.entries(r.byStatus).map(([k, v]) => [k, String(v)])), '', '## Rejections', '', '| Source | Item | Count | Reason |', '|---|---|---|---|', t(r.rejected.map((x) => [x.source, x.item, String(x.count ?? 1), x.reason])), ''].join('\n'),
    'VERIFICATION_REPORT.md': ['# Verification report (seed v1)', '', `Lean ${MATHLIB.toolchain}, Mathlib ${MATHLIB.tag} (\`${MATHLIB.rev}\`). Each Mathlib declaration was elaborated with \`#check\` and audited with \`#print axioms\`; only declarations depending on the standard axioms (propext, Classical.choice, Quot.sound) and no \`sorryAx\` keep FORMALLY_VERIFIED.`, '', `- Formally verified here: ${r.verifiedTheorems}`, `- Lean checks that did not pass: ${r.leanFailures.length}`, '- Everything else (kbr-/math-research claims, MathRSI cases, method descriptions, lessons) is imported as UNVERIFIED with its claimed status recorded; upstream Lean claims were not re-verified because they pin other Lean/Mathlib versions. Finite computations are not generalised; AI review recorded by a source is not proof.', '', '## Lean checks that did not pass', '', ...(r.leanFailures.length ? r.leanFailures.slice(0, 200).map((f) => `- \`${f.name}\`: ${f.reason}`) : ['- none']), ''].join('\n'),
    'DATA_CONTAMINATION_REPORT.md': ['# Data contamination report (seed v1)', '', 'MathLab evaluation sets: `eval/problems.json` (dev/validation) and `eval/datasets/minif2f-lean4.json`. Seed items were compared against both (token-set Jaccard ≥ 0.5 with ≥ 5 shared tokens, or a named evaluation problem) and against benchmark names (miniF2F, IMO-ProofBench, FirstProofBench, ProofNet, PutnamBench, AIME, AMC, LeanDojo Benchmark).', '', `- Quarantined (not imported): ${r.quarantined.length}`, ...r.quarantined.slice(0, 100).map((q) => `  - ${q.key} (${q.source}): ${q.reason}`), '', '## Excluded at source', '', ...r.rejected.filter((x) => /benchmark|eval/i.test(x.reason)).map((x) => `- ${x.source}: ${x.item} — ${x.reason}`), '', '## Clean evaluation profile', '', 'Benchmark runs use the `clean-eval` memory profile: they see only experience MathLab distilled from its own studies, never seed or other imported knowledge. Mathlib itself is the source of LeanDojo Benchmark 4; seed Mathlib entries are therefore treated as benchmark-adjacent and are invisible to evaluation runs.', ''].join('\n'),
  };
  for (const [f, c] of Object.entries(files)) writeFileSync(join(out, f), c);
  const manifest = { format: 'mathlab-research-memory-seed', version: 'v1', generatedAt: r.finishedAt, mathlib: { tag: MATHLIB.tag, rev: MATHLIB.rev, toolchain: MATHLIB.toolchain }, sources: r.audits.map((a) => ({ repo: a.repo, commit: a.commit, licence: a.spdx, decision: a.decision })), counts: { imported: r.imported, verified: r.verifiedTheorems, leads: r.unverifiedLeads, quarantined: r.quarantined.length, problems: r.problems.total }, files: Object.fromEntries(Object.entries(files).map(([f, c]) => [f, sha256(c)])) };
  writeFileSync(join(out, 'MANIFEST.json'), JSON.stringify(manifest, null, 2));
  return [...Object.keys(files), 'MANIFEST.json'];
}
