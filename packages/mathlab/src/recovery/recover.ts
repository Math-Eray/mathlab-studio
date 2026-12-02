/**
 * Research Recovery Engine.
 *
 * A. Exact checkpoint recovery: the project carries a MathLab study that exists in this MathLab (continue it exactly),
 *    or a MathLab memory bundle (restore it; imported evidence is downgraded until re-verified here).
 * B. External reconstruction: build a NEW MathLab state from the repository's artifacts (README status tables, Lean,
 *    papers, scripts, certificates, docs). It is never presented as the continuation of an earlier session.
 *
 * Imported claims are never trusted because the repository says "proved": a Lean claim becomes FORMAL evidence only
 * after the declaration is rebuilt here with its axioms checked; until then it is an unverified imported claim. Every
 * artifact is recorded with its repository path, commit and SHA-256. Repository text is untrusted data.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ResearchEngine } from '../engine/orchestrator.ts';
import type { MemoryStore, Row } from '../memory/db.ts';
import { ResearchHypergraph } from '../memory/hypergraph.ts';
import { ExperienceLibrary } from '../experience/library.ts';
import { importMemoryBundle } from '../experience/bundle.ts';
import { newId, nowIso, sha256 } from '../util/core.ts';
import { runSandboxed } from '../tools/sandbox.ts';
import { ensureRecoveryTables, fileDeclares, type DiscoveredProject, type ProjectClaim } from './discover.ts';
import type { AgentSlot } from '../types.ts';

export type ClaimEvidence = 'LEAN_REBUILT' | 'LEAN_FOUND_NOT_REBUILT' | 'LEAN_HAS_SORRY' | 'LEAN_MISSING' | 'LEAN_AXIOM' | 'NOT_REPRODUCED' | 'PAPER_ONLY' | 'LITERATURE' | 'CONDITIONAL' | 'UNSUPPORTED';
export interface AssessedClaim extends ProjectClaim { evidence: ClaimEvidence; detail: string; trusted: boolean; leanDecls: Array<{ name: string; file: string; hasSorry: boolean; signature: string }> }
export interface Artifact { path: string; sha256: string; commit: string; kind: 'readme' | 'lean' | 'paper' | 'script' | 'certificate' | 'doc' | 'other'; bytes: number }
export interface PlanOption { id: string; kind: 'subproblem' | 'overall' | 'improve-theorem' | 'generalize' | 'lean-completion' | 'certificates' | 'related-open'; title: string; statement: string; rationale: string; score: number }
export interface RecoveryResult {
  format: 'mathlab-recovery/v1'; projectKey: string; projectId: string; title: string; mode: DiscoveredProject['recovery']['mode']; modeDetail: string;
  repo: string; branch: string; commit: string; recoveredAt: string; statement: string; domain: string; status: string;
  definitions: Array<{ name: string; file: string; line: string }>; assumptions: string[];
  verified: AssessedClaim[]; unverified: AssessedClaim[]; conditional: AssessedClaim[]; open: AssessedClaim[];
  failed: Array<{ title: string; excerpt: string; path: string }>; counterexamples: Array<{ text: string; path: string }>;
  dependencies: Array<{ from: string; to: string }>; algorithms: Array<{ path: string; summary: string }>; bounds: string[];
  certificates: Array<{ path: string; sha256: string; check: string }>; lean: { files: string[]; customAxioms: string[]; sorryCount: number; rebuilt: boolean; rebuildDetail: string };
  manuscripts: string[]; references: string[]; bottlenecks: string[]; unrecoverable: string[]; artifacts: Artifact[]; plan: PlanOption[]; recommended: string | null;
}

const kindOf = (f: string): Artifact['kind'] => (/README\.md$/i.test(f) ? 'readme' : f.endsWith('.lean') ? 'lean' : /\.(pdf|tex|bib)$/i.test(f) ? 'paper' : /\.(py|c|cpp|rs|sage|gp|jl|m|sh)$/i.test(f) ? 'script' : /\.(json|cert|drat|drup|lrat)$/i.test(f) ? 'certificate' : /\.md$/i.test(f) ? 'doc' : 'other');
const readText = (p: string, max = 2_000_000) => { try { const b = readFileSync(p); return b.length > max ? '' : b.toString('utf8'); } catch { return ''; } };

/** The declaration block of `name` in a Lean source: signature and whether its body uses sorry/admit. */
export function leanDecl(src: string, name: string): { signature: string; hasSorry: boolean } | null {
  const last = name.split('.').pop()!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`^(?:@\\[[^\\]]*\\]\\s*)?(?:private\\s+|protected\\s+|noncomputable\\s+)*(theorem|lemma|def|abbrev)\\s+(?:[\\w.]*\\.)?${last}\\b`, 'm').exec(src);
  if (!m) return null;
  const rest = src.slice(m.index);
  const next = rest.slice(1).search(/\n(?:@\[[^\]]*\]\s*)?(?:private\s+|protected\s+|noncomputable\s+)*(?:theorem|lemma|def|abbrev|structure|inductive|instance|namespace|end|section)\b/);
  const block = next >= 0 ? rest.slice(0, next + 1) : rest;
  const sigEnd = block.indexOf(':=');
  const body = block.replace(/--.*$/gm, '').replace(/\/-[\s\S]*?-\//g, '');
  return { signature: (sigEnd >= 0 ? block.slice(0, sigEnd) : block.split('\n')[0]!).replace(/\s+/g, ' ').trim().slice(0, 600), hasSorry: /\b(sorry|admit)\b/.test(body) };
}

export async function recoverProject(p: DiscoveredProject, dir: string, opts: { store?: MemoryStore; rebuild?: (files: string[], decls: string[]) => Promise<{ ok: boolean; detail: string; axioms: Record<string, string[]> }>; trustedAxioms?: string[] } = {}): Promise<RecoveryResult> {
  const trustedAxioms = new Set(opts.trustedAxioms ?? ['propext', 'Classical.choice', 'Quot.sound']);
  const paths = [...new Set(['README.md', ...p.leanFiles, ...p.papers, ...p.scripts, ...p.certificates, ...p.docs])].filter((f) => existsSync(join(dir, f)));
  const artifacts: Artifact[] = paths.map((f) => { const b = readFileSync(join(dir, f)); return { path: f, sha256: sha256(b), commit: p.commit, kind: kindOf(f), bytes: b.length }; });
  const leanSrc = new Map(p.leanFiles.map((f) => [f, readText(join(dir, f))]));
  const customAxioms = [...leanSrc].flatMap(([f, s]) => [...s.matchAll(/^\s*axiom\s+([\w.']+)/gm)].map((m) => `${m[1]} (${f})`));
  const sorryCount = [...leanSrc.values()].reduce((a, s) => a + (s.replace(/--.*$/gm, '').match(/\bsorry\b/g) ?? []).length, 0);

  // Optional rebuild (explicit user action; sandboxed by the caller).
  const declNames = [...new Set([...p.results, ...p.open].flatMap((c) => c.theorems))];
  let rebuilt = false; let rebuildDetail = 'Not rebuilt: rebuilding needs the repository\'s own pinned Lean toolchain and Mathlib (a separate download). Use “Rebuild Lean” to run it in the sandbox.';
  let axioms: Record<string, string[]> = {};
  if (opts.rebuild && p.leanFiles.length) {
    try { const r = await opts.rebuild(p.leanFiles, declNames); rebuilt = r.ok; rebuildDetail = r.detail; axioms = r.axioms; } catch (e) { rebuildDetail = `Rebuild failed: ${(e as Error).message}`; }
  }

  const assess = (c: ProjectClaim): AssessedClaim => {
    const decls = c.theorems.flatMap((t) => { for (const [f, s] of leanSrc) { const d = leanDecl(s, t); if (d) return [{ name: t, file: f, ...d }]; } return []; });
    const missing = c.theorems.filter((t) => !decls.some((d) => d.name === t));
    const base = { ...c, leanDecls: decls };
    if (c.claimed === 'open') return { ...base, evidence: decls.some((d) => d.hasSorry) ? 'LEAN_HAS_SORRY' : 'UNSUPPORTED', detail: 'Recorded as open.', trusted: false };
    if (c.claimed === 'conditional') return { ...base, evidence: 'CONDITIONAL', detail: 'Conditional on hypotheses the repository has not proved.', trusted: false };
    if (c.claimed === 'lean') {
      if (!decls.length) return { ...base, evidence: 'LEAN_MISSING', detail: c.theorems.length ? `Cited declaration(s) not found in the project's Lean files: ${missing.join(', ')}.` : 'Marked “Lean” but no declaration name is cited, so it cannot be checked.', trusted: false };
      if (decls.some((d) => d.hasSorry)) return { ...base, evidence: 'LEAN_HAS_SORRY', detail: `sorry/admit in ${decls.filter((d) => d.hasSorry).map((d) => d.name).join(', ')}.`, trusted: false };
      const bad = decls.flatMap((d) => (axioms[d.name] ?? []).filter((a) => !trustedAxioms.has(a)));
      if (rebuilt && decls.every((d) => axioms[d.name]) && !bad.length && !missing.length) return { ...base, evidence: 'LEAN_REBUILT', detail: `Rebuilt here; axioms: ${[...new Set(decls.flatMap((d) => axioms[d.name]!))].join(', ') || 'none'}.`, trusted: true };
      if (bad.length) return { ...base, evidence: 'LEAN_AXIOM', detail: `Depends on non-standard axioms: ${[...new Set(bad)].join(', ')}.`, trusted: false };
      return { ...base, evidence: 'LEAN_FOUND_NOT_REBUILT', detail: `Declaration(s) present without sorry${missing.length ? ` (missing: ${missing.join(', ')})` : ''}; not rebuilt here, so this remains an imported claim.`, trusted: false };
    }
    if (c.claimed === 'computation') return { ...base, evidence: 'NOT_REPRODUCED', detail: 'Finite computation recorded by the repository; not reproduced here (scripts run only on request, in the sandbox).', trusted: false };
    if (c.claimed === 'literature') return { ...base, evidence: 'LITERATURE', detail: 'Literature audit or citation; sources to be verified.', trusted: false };
    if (c.claimed === 'paper' || c.claimed === 'partial') return { ...base, evidence: 'PAPER_ONLY', detail: 'Written proof only; needs review before it can be trusted.', trusted: false };
    return { ...base, evidence: 'UNSUPPORTED', detail: 'No status evidence recorded.', trusted: false };
  };
  const assessed = [...p.results, ...p.open].map(assess);
  const verified = assessed.filter((c) => c.trusted);
  const conditional = assessed.filter((c) => c.claimed === 'conditional');
  const open = assessed.filter((c) => c.claimed === 'open');
  const unverified = assessed.filter((c) => !c.trusted && c.claimed !== 'conditional' && c.claimed !== 'open');

  // Docs: failed approaches, counterexamples, references.
  const failed: RecoveryResult['failed'] = []; const counterexamples: RecoveryResult['counterexamples'] = []; const refs = new Set<string>();
  const textSources: Array<[string, string]> = [['README.md', p.readmeSection], ...p.docs.map((d) => [d, readText(join(dir, d))] as [string, string])];
  for (const [path, text] of textSources) {
    for (const m of text.matchAll(/^#{2,5}\s+(.*(?:fail|dead.?end|does not work|doesn't work|obstruction|barrier|limitation|why .* fails|no-go|不可行|失败|障碍).*)$/gim)) {
      const after = text.slice(m.index! + m[0].length).trim().split(/\n\s*\n/)[0] ?? '';
      failed.push({ title: m[1]!.trim().slice(0, 200), excerpt: after.replace(/\s+/g, ' ').slice(0, 400), path });
    }
    for (const line of text.split('\n')) if (/counter-?examples? (to|for|found|at|is|of)\b|disprov|refut/i.test(line) && !/\bno counter-?example|any counter-?example|counter-?example search|counter-?example core/i.test(line) && line.trim().length > 20) counterexamples.push({ text: line.replace(/\s+/g, ' ').trim().slice(0, 300), path });
    for (const m of text.matchAll(/\b(10\.\d{4,9}\/[^\s)\]>;,]+)/g)) refs.add(`doi:${m[1]!.replace(/[.)]+$/, '')}`);
    for (const m of text.matchAll(/arXiv[:\s]*(\d{4}\.\d{4,5})(v\d+)?/gi)) refs.add(`arXiv:${m[1]}`);
  }
  const definitions = [...leanSrc].flatMap(([f, s]) => [...s.matchAll(/^(?:noncomputable\s+)?def\s+([\w.']+)([^\n]*)/gm)].slice(0, 40).map((m) => ({ name: m[1]!, file: f, line: `def ${m[1]}${m[2]}`.slice(0, 200) })));
  const assumptions = [...new Set([...conditional.map((c) => c.statement), ...[...p.readmeSection.matchAll(/(?:assum|hypothes|condition)[^.\n]{0,200}/gi)].map((m) => m[0].trim())])].slice(0, 20);
  const dependencies: RecoveryResult['dependencies'] = [];
  for (const c of assessed) for (const d of c.leanDecls) for (const [f, s] of leanSrc) { const body = leanDecl(s, d.name); if (!body || f !== d.file) continue; for (const other of declNames) if (other !== d.name && new RegExp(`\\b${other.split('.').pop()!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(s.slice(s.indexOf(body.signature.slice(0, 40))).split(/\n(?=theorem|lemma)/)[0] ?? '')) dependencies.push({ from: d.name, to: other }); }
  const algorithms = p.scripts.map((s) => { const t = readText(join(dir, s), 400_000); const doc = /^(?:#|\/\/|\/\*+|""")\s*(.{10,200})/m.exec(t)?.[1] ?? ''; return { path: s, summary: doc.replace(/\*\/$/, '').trim() }; });
  const bounds = assessed.filter((c) => /\bbound|≤|≥|\\le|\\ge|10\^|\\times 10/.test(c.statement) && c.claimed === 'computation').map((c) => c.statement.slice(0, 300));
  const certificates = p.certificates.map((f) => { const b = readFileSync(join(dir, f)); let check = 'present; contents not independently re-checked'; try { const j = JSON.parse(b.toString('utf8')) as { files?: Record<string, string> }; if (j.files) { const bad = Object.entries(j.files).filter(([k, h]) => !existsSync(join(dir, k)) || sha256(readFileSync(join(dir, k))) !== h); check = bad.length ? `HASH MISMATCH: ${bad.map(([k]) => k).join(', ')}` : `hashes of ${Object.keys(j.files).length} referenced file(s) match`; } } catch { /* not JSON */ } return { path: f, sha256: sha256(b), check }; });
  const bottlenecks = [...open.map((o) => o.statement), ...assessed.filter((c) => c.evidence === 'LEAN_HAS_SORRY').map((c) => `Remove sorry: ${c.leanDecls.filter((d) => d.hasSorry).map((d) => d.name).join(', ')}`)];
  const unrecoverable = [
    'Model conversations, intermediate attempts and proof-search history of earlier sessions (not stored in the repository).',
    ...(rebuilt ? [] : ['Machine re-verification of the Lean proofs (not rebuilt here).']),
    ...(p.scripts.length ? ['Re-execution of the computational scripts (not run automatically).'] : []),
    ...(p.papers.some((f) => f.endsWith('.pdf')) ? ['Mathematical content that exists only inside PDF files (PDFs are listed, not parsed).'] : []),
    ...(failed.length ? [] : ['Failed approaches: none are written down in the project files.']),
  ];

  // Plan options (deterministic). Solved projects get generalisation / improvement instead of re-solving.
  const lib = opts.store ? new ExperienceLibrary(opts.store) : null;
  const affinity = (s: string) => (lib ? lib.retrieve({ text: s, limit: 5 }).filter((e) => !e.revokedAt).reduce((a, e) => a + (e.verification === 'FORMALLY_VERIFIED' || e.verification === 'EXACT_COMPUTATION' ? 1 : 0.4), 0) : 0);
  const plan: PlanOption[] = [];
  const isFull = (s: string) => /\bfull\b|main conjecture|^\W*conjecture\W*$/i.test(s);
  for (const o of open.filter((o) => !isFull(o.statement))) {
    const related = verified.length + unverified.filter((u) => sharedWords(u.statement, o.statement) >= 2).length;
    plan.push({ id: `sub-${plan.length + 1}`, kind: 'subproblem', title: mathSafeSlice(o.statement.replace(/\*\*/g, ''), 220), statement: o.statement, rationale: `Recorded open problem${o.heading ? ` under “${o.heading}”` : ''}. ${related} related recorded result(s); experience affinity ${affinity(o.statement).toFixed(1)}.`, score: 1 + 0.5 * related + affinity(o.statement) - o.statement.length / 400 });
  }
  if (p.status === 'PROVED') {
    for (const v of [...verified, ...unverified].filter((c) => c.claimed === 'lean' || c.claimed === 'paper').slice(0, 3)) plan.push({ id: `gen-${plan.length + 1}`, kind: 'generalize', title: `Generalize: ${mathSafeSlice(v.statement.replace(/\*\*/g, ''), 200)}`, statement: v.statement, rationale: 'The main conjecture is recorded as proved; a generalization avoids redoing completed work.', score: 1 + affinity(v.statement) });
    plan.push({ id: 'improve', kind: 'improve-theorem', title: 'Simplify or strengthen the main proof', statement: p.conjecture, rationale: 'Proof improvement for a solved problem.', score: 0.8 });
  } else if (p.conjecture) plan.push({ id: 'overall', kind: 'overall', title: 'Continue the overall conjecture', statement: p.conjecture, rationale: 'The original conjecture is still open.', score: 0.5 + affinity(p.conjecture) });
  if (sorryCount || unverified.some((u) => u.evidence === 'PAPER_ONLY')) plan.push({ id: 'lean', kind: 'lean-completion', title: 'Complete the Lean formalization', statement: `Formalize in Lean 4: ${unverified.filter((u) => u.evidence === 'PAPER_ONLY').map((u) => u.statement).slice(0, 3).join('; ') || bottlenecks.find((b) => b.startsWith('Remove sorry')) || p.conjecture}`, rationale: `${sorryCount} sorry in the project's Lean files; ${unverified.filter((u) => u.evidence === 'PAPER_ONLY').length} paper-only result(s).`, score: 0.6 });
  if (assessed.some((c) => c.claimed === 'computation')) plan.push({ id: 'cert', kind: 'certificates', title: 'Strengthen the computational certificates', statement: `Re-derive with checkable certificates: ${assessed.filter((c) => c.claimed === 'computation').map((c) => c.statement).slice(0, 2).join('; ')}`, rationale: 'Finite computations are recorded but not reproduced; independent certificates make them reusable.', score: 0.4 });
  plan.sort((a, b) => b.score - a.score);

  return {
    format: 'mathlab-recovery/v1', projectKey: p.key, projectId: p.id, title: p.title, mode: p.recovery.mode, modeDetail: p.recovery.detail, repo: p.repo, branch: p.branch, commit: p.commit, recoveredAt: nowIso(),
    statement: p.conjecture, domain: p.domain, status: p.status, definitions, assumptions, verified, unverified, conditional, open, failed: failed.slice(0, 40), counterexamples: counterexamples.slice(0, 30), dependencies,
    algorithms, bounds, certificates, lean: { files: p.leanFiles, customAxioms, sorryCount, rebuilt, rebuildDetail }, manuscripts: p.papers, references: [...refs].slice(0, 60), bottlenecks, unrecoverable, artifacts, plan, recommended: plan[0]?.id ?? null,
  };
}
/** Cut text without leaving an unclosed $…$ formula. */
export function mathSafeSlice(s: string, n: number): string { if (s.length <= n) return s; let t = s.slice(0, n); if (((t.match(/(?<!\\)\$/g) ?? []).length) % 2) t = t.slice(0, t.lastIndexOf('$')); return `${t.trimEnd()}…`; }
const sharedWords = (a: string, b: string) => { const w = (s: string) => new Set(s.toLowerCase().match(/[a-z]{5,}/g) ?? []); const A = w(a); return [...w(b)].filter((x) => A.has(x)).length; };

const q = (s: string) => s.replace(/\r/g, '').replace(/<\/?untrusted[^>]*>/gi, '');
const claimLine = (c: AssessedClaim) => `- ${c.mark || '·'} ${q(c.statement)}\n  - evidence: **${c.evidence}** — ${c.detail}${c.leanDecls.length ? `\n  - Lean: ${c.leanDecls.map((d) => `\`${d.name}\` (${d.file})`).join(', ')}` : ''}`;

/** IMPORT_REPORT.md … STATE.json. Returns the written file names. */
export function writeRecoveryReport(r: RecoveryResult, out: string): string[] {
  mkdirSync(out, { recursive: true });
  const src = `${r.repo}@${r.commit.slice(0, 12)} (${r.branch})`;
  const banner = `> Reconstructed by MathLab from ${src} on ${r.recoveredAt.slice(0, 10)}. Repository text is quoted as untrusted research data. ${r.mode === 'reconstruct' ? 'This is a NEW state rebuilt from the repository’s artifacts, not the continuation of an earlier session.' : r.modeDetail}`;
  const files: Record<string, string> = {
    'IMPORT_REPORT.md': [`# Import report — ${r.title}`, '', banner, '', `- Mode: **${r.mode}** — ${r.modeDetail}`, `- Recorded status: ${r.status}; domain: ${r.domain}`, `- Artifacts: ${r.artifacts.length} (each with path, commit and SHA-256 in STATE.json)`, `- Verified here: ${r.verified.length}; unverified imported claims: ${r.unverified.length}; conditional: ${r.conditional.length}; open: ${r.open.length}`, `- Lean: ${r.lean.files.length} file(s), ${r.lean.sorryCount} sorry, custom axioms: ${r.lean.customAxioms.join(', ') || 'none'}. ${r.lean.rebuildDetail}`, `- Certificates: ${r.certificates.map((c) => `${c.path} — ${c.check}`).join('; ') || 'none'}`, '', '## What could not be recovered', '', ...r.unrecoverable.map((u) => `- ${u}`), '', '## Artifacts', '', '| Path | Kind | SHA-256 |', '|---|---|---|', ...r.artifacts.map((a) => `| ${a.path} | ${a.kind} | \`${a.sha256.slice(0, 16)}…\` |`)].join('\n'),
    'RESEARCH_SUMMARY.md': [`# ${r.title}`, '', banner, '', '## Original problem', '', q(r.statement) || '_not stated in the repository_', '', '## 1. What has been established (by the repository’s own account)', '', ...[...r.verified, ...r.unverified].map(claimLine), '', '## 2. Evidence', '', 'Only results marked LEAN_REBUILT were verified on this machine. Everything else keeps its imported label until MathLab re-verifies it.', '', '## 3. What remains unresolved', '', ...r.open.map(claimLine), ...r.conditional.map(claimLine), '', '## 4. Failed approaches recorded', '', ...(r.failed.length ? r.failed.map((f) => `- **${q(f.title)}** (${f.path}): ${q(f.excerpt)}`) : ['- none written down in the project files']), '', '## 5. Not recoverable', '', ...r.unrecoverable.map((u) => `- ${u}`), '', '## 6. Recommended next direction', '', ...(r.plan[0] ? [`**${q(r.plan[0].title)}** — ${r.plan[0].rationale}`] : ['- none']), ''].join('\n'),
    'VERIFIED_RESULTS.md': ['# Verified results', '', banner, '', r.verified.length ? r.verified.map(claimLine).join('\n') : '_None yet: no imported result has been re-verified on this machine. See UNVERIFIED_CLAIMS.md._', ''].join('\n'),
    'UNVERIFIED_CLAIMS.md': ['# Unverified imported claims', '', banner, '', 'These are claims recorded in the repository. They are research data, not trusted facts, until MathLab re-verifies them.', '', ...r.unverified.map(claimLine), '', '## Conditional results', '', ...r.conditional.map(claimLine), ''].join('\n'),
    'OPEN_OBLIGATIONS.md': ['# Open obligations', '', banner, '', ...r.open.map(claimLine), '', '## Bottlenecks', '', ...r.bottlenecks.map((b) => `- ${q(b)}`), ''].join('\n'),
    'RESEARCH_PLAN.md': ['# Research plan', '', banner, '', 'Options, ranked by a deterministic heuristic (related recorded results, MathLab experience affinity, scope). Scores are not probabilities.', '', ...r.plan.map((o, i) => `${i + 1}. **${q(o.title)}** \`${o.kind}\` (score ${o.score.toFixed(2)})\n   - ${o.rationale}`), ''].join('\n'),
    'THEOREM_REGISTRY.json': JSON.stringify({ source: src, results: [...r.verified, ...r.unverified, ...r.conditional, ...r.open].map((c) => ({ id: c.id, statement: c.statement, claimed: c.claimed, evidence: c.evidence, trusted: c.trusted, lean: c.leanDecls.map((d) => ({ name: d.name, file: d.file, signature: d.signature, hasSorry: d.hasSorry })) })) }, null, 2),
    'PROOF_GRAPH.json': JSON.stringify({ source: src, nodes: [...r.verified, ...r.unverified, ...r.conditional, ...r.open].map((c) => ({ id: c.id, label: c.statement.slice(0, 80), status: c.trusted ? 'VERIFIED' : c.claimed === 'open' ? 'OPEN' : 'IMPORTED_CLAIM' })), dependencies: r.dependencies }, null, 2),
    'STATE.json': JSON.stringify(r, null, 2),
  };
  for (const [f, c] of Object.entries(files)) writeFileSync(join(out, f), c);
  return Object.keys(files);
}

/** Sandboxed Lean rebuild of the repository's own project (explicit user action; downloads its pinned Mathlib cache). */
export function sandboxedRebuild(dir: string, opts: { timeoutMs?: number } = {}) {
  return async (files: string[], decls: string[]): Promise<{ ok: boolean; detail: string; axioms: Record<string, string[]> }> => {
    const lake = `${process.env.HOME}/.elan/bin/lake`;
    const home = process.env.HOME!;
    const writable = [dir, `${home}/.elan`, `${home}/.cache/mathlib`];
    const get = await runSandboxed(lake, ['exe', 'cache', 'get'], { cwd: dir, writable, timeoutMs: opts.timeoutMs ?? 3_600_000, allowNetwork: true });
    if (get.code !== 0) return { ok: false, detail: `lake exe cache get failed: ${(get.stderr || get.stdout).slice(-300)}`, axioms: {} };
    const mods = files.map((f) => f.replace(/\.lean$/, '').replace(/\//g, '.'));
    const build = await runSandboxed(lake, ['build', ...mods], { cwd: dir, writable, timeoutMs: opts.timeoutMs ?? 3_600_000 });
    if (build.code !== 0) return { ok: false, detail: `lake build failed: ${(build.stderr || build.stdout).slice(-300)}`, axioms: {} };
    const check = join(dir, '.mathlab-axioms.lean');
    writeFileSync(check, [...mods.map((m) => `import ${m}`), ...decls.map((d) => `#print axioms ${d}`)].join('\n'));
    const r = await runSandboxed(lake, ['env', 'lean', '.mathlab-axioms.lean'], { cwd: dir, writable, timeoutMs: opts.timeoutMs ?? 1_800_000 });
    const axioms: Record<string, string[]> = {};
    for (const m of (r.stdout + r.stderr).matchAll(/'([^']+)' depends on axioms: \[([^\]]*)\]/g)) axioms[m[1]!.split('.').pop()!] = m[2]!.split(',').map((s) => s.trim()).filter(Boolean);
    for (const m of (r.stdout + r.stderr).matchAll(/'([^']+)' does not depend on any axioms/g)) axioms[m[1]!.split('.').pop()!] = [];
    return { ok: r.code === 0, detail: r.code === 0 ? `Rebuilt ${mods.length} module(s) in the sandbox and printed axioms for ${Object.keys(axioms).length} declaration(s).` : `axiom check failed: ${(r.stderr || r.stdout).slice(-300)}`, axioms };
  };
}

export interface ContinueOptions { config?: Record<string, unknown>; repoDir?: string; optionId?: string; slots: AgentSlot[]; mode?: 'exploratory' | 'strict-formal'; autoStart?: boolean; force?: boolean; projectDir?: string }

/** Turn a recovery into a MathLab study (or continue the exact checkpoint) and remember the project link for sync. */
export async function continueResearch(engine: ResearchEngine, p: DiscoveredProject, r: RecoveryResult, reportDir: string, o: ContinueOptions): Promise<{ researchId: string; resumed: boolean; duplicateOf?: { researchId: string; title: string } }> {
  ensureRecoveryTables(engine.store);
  if (p.recovery.mode === 'local-checkpoint' && p.recovery.researchId) {
    const id = p.recovery.researchId; const st = engine.research(id).state;
    if (o.autoStart !== false && ['PAUSED', 'WAITING_FOR_HUMAN', 'BUDGET_EXCEEDED', 'STAGNATED'].includes(st)) void engine.resume(id).catch((e) => engine.event(id, 'run.error', { error: (e as Error).message }));
    return { researchId: id, resumed: true };
  }
  if (p.recovery.mode === 'bundle-checkpoint' && p.recovery.bundle) {
    const rep = await importMemoryBundle(engine.store, join(o.repoDir ?? '.', p.recovery.bundle));
    if (rep.ok && rep.researchRestored[0]) return { researchId: rep.researchRestored[0], resumed: false };
  }
  if (p.existing && !o.force) return { researchId: p.existing.researchId, resumed: false, duplicateOf: { researchId: p.existing.researchId, title: p.existing.title } };
  const opt = r.plan.find((x) => x.id === (o.optionId ?? r.recommended)) ?? r.plan[0];
  const statement = opt && opt.kind !== 'overall'
    ? `${opt.kind === 'subproblem' ? 'Open subproblem' : opt.kind === 'generalize' ? 'Generalize the established result' : opt.kind === 'improve-theorem' ? 'Improve the proof of' : opt.kind === 'lean-completion' ? 'Lean formalization task' : 'Computational certificate task'} in the research project “${p.title}” (original problem: ${p.conjecture || p.title}):\n\n${opt.statement}`
    : (p.conjecture || p.title);
  const id = engine.create({ title: `[${p.id}] ${mathSafeSlice((opt?.title ?? 'Continue research').replace(/\*\*/g, ''), 140)}`, statement, inputKind: 'conjecture' }, { ...(o.config ?? {}), slots: o.slots, mode: o.mode ?? 'exploratory' } as never);
  const ws = engine.research(id).workspace;
  const dest = join(ws, 'recovery'); cpSync(reportDir, dest, { recursive: true });
  const g = new ResearchHypergraph(engine.store, id);
  for (const c of [...r.verified, ...r.unverified, ...r.conditional]) {
    g.addNode({ kind: c.claimed === 'computation' ? 'MathematicalStatement' : 'Lemma', label: `${p.id} ${c.id.split('#')[1]}`, statement: c.statement, payload: { imported: { repo: r.repo, commit: r.commit, branch: r.branch, claimed: c.claimed, evidence: c.evidence, lean: c.leanDecls.map((d) => d.name) } }, direct: { level: c.trusted ? 'FORMAL' : 'MODEL_CLAIM', ref: `${r.repo}@${r.commit.slice(0, 12)}:${c.leanDecls[0]?.file ?? 'README.md'}` } });
  }
  for (const f of r.failed) engine.store.insert('failures', { id: newId('fail'), research_id: id, branch_id: null, kind: 'imported-failed-approach', description: f.title, reason: f.excerpt || 'recorded in the repository', verification_status: 'UNVERIFIED', retry_conditions: null, signature: sha256(`${p.key}|${f.title}`), related_json: JSON.stringify({ source: `${r.repo}@${r.commit}:${f.path}` }), created_at: nowIso() });
  for (const ref of r.references) engine.store.insert('literature', { id: newId('lit'), research_id: id, title: ref, doi: ref.startsWith('doi:') ? ref.slice(4) : null, arxiv_id: ref.startsWith('arXiv:') ? ref.slice(6) : null, source: 'repository', verification: 'UNVERIFIED', access_status: 'METADATA_ONLY', json: JSON.stringify({ importedFrom: `${r.repo}@${r.commit}` }), created_at: nowIso() });
  const w = engine.working(id) as ReturnType<ResearchEngine['working']> & { recovery?: unknown };
  w.recovery = { projectKey: p.key, repo: r.repo, branch: r.branch, commit: r.commit, reportDir: dest, objective: opt?.id ?? 'overall', mode: r.mode };
  w.nextActions = [`Continue: ${opt?.title ?? 'overall conjecture'}`, ...r.bottlenecks.slice(0, 3)];
  engine.store.saveWorking(id, w);
  engine.store.insert('recovery_links', { research_id: id, repo: p.repo, branch: p.branch, project_key: p.key, project_id: p.id, anchor: p.anchor, project_dir: o.projectDir ?? p.dirs[0] ?? null, source_commit: p.commit, mode: p.recovery.mode, objective: opt?.id ?? 'overall', report_dir: dest, created_at: nowIso() });
  engine.event(id, 'recovery.imported', { project: p.key, commit: p.commit, mode: p.recovery.mode, verified: r.verified.length, unverified: r.unverified.length, open: r.open.length, objective: opt?.id });
  if (o.autoStart) void engine.run(id).catch((e) => engine.event(id, 'run.error', { error: (e as Error).message }));
  return { researchId: id, resumed: false };
}

/** The recorded repository project for a study (used by GitHub sync to write back to the same project). */
export function recoveryLink(store: MemoryStore, researchId: string): Row | undefined { ensureRecoveryTables(store); return store.get('SELECT * FROM recovery_links WHERE research_id = ?', researchId); }
