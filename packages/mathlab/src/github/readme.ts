/**
 * Research README generator for a mathematical-research repository (Math-Eray/001 layout).
 * Content comes from structured evidence (theorem registry, evidence labels, research state, real files) — never from
 * free model prose. Only a marked block inside the affected project's section is written; everything else in the
 * README (hand-written notes, other projects) is preserved byte for byte. A new project gets one overview row and a
 * new section. `validateReadme` must pass before anything is committed.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export type StatusMark = '✅' | '🔢' | '🟨' | '⬜';
export interface ProjectFacts {
  projectId: string;                  // e.g. A063880 or a slug
  anchor: string;                     // e.g. a063880
  title: string;
  conjecture: string;
  /** Status of the ORIGINAL conjecture/problem (not of a single lemma). */
  mainStatus: 'PROVED' | 'REFUTED' | 'PARTIAL' | 'OPEN';
  mainStatusText: string;
  results: Array<{ statement: string; mark: StatusMark; label: string; theorem?: string; evidence: string }>;
  open: string[];
  files: Array<{ label: string; path: string }>;   // repo-relative
  reproduce: string[];
  references: string[];
  updated: string;                    // YYYY-MM-DD
  researchId: string;
  draft: boolean;
}

export const blockBegin = (id: string) => `<!-- mathlab:begin ${id} -->`;
export const blockEnd = (id: string) => `<!-- mathlab:end ${id} -->`;
const balanceMath = (s: string): string => {
  const count = (s.replace(/\\\$/g, '').match(/\$/g) ?? []).length;
  if (count % 2 === 0) return s;
  const idx = s.lastIndexOf('$');
  return idx >= 0 ? `${s.slice(0, idx)}${s.slice(idx + 1)}` : s;
};
const esc = (s: string) => balanceMath(s.replace(/\|/g, '\\|').replace(/\n/g, ' '));

export function overviewMark(f: ProjectFacts): string {
  // A lemma passing Lean never marks the whole project as proved: only the original statement's status counts.
  return f.mainStatus === 'PROVED' ? '✅' : f.mainStatus === 'REFUTED' ? '✅' : f.mainStatus === 'PARTIAL' ? '🟨' : '⬜';
}

export function renderProjectBlock(f: ProjectFacts): string {
  const rows = f.results.map((r) => `| ${esc(r.statement)}${r.theorem ? ` (\`${r.theorem}\`)` : ''} | ${r.mark} ${esc(r.label)} |`);
  const body = [
    blockBegin(f.projectId),
    `#### MathLab results${f.draft ? ' (DRAFT)' : ''}`, '',
    `Original conjecture status: **${f.mainStatus}** — ${esc(f.mainStatusText)}. Updated ${f.updated} from MathLab study \`${f.researchId}\`.`, '',
    ...(rows.length ? ['| Result | Status |', '|---|---|', ...rows, ''] : ['_No established results yet._', '']),
    ...(f.open.length ? ['Open problems:', '', ...f.open.map((o) => `- ⬜ ${balanceMath(o.replace(/\n/g, ' '))}`), ''] : []),
    ...(f.files.length ? ['Files: ' + f.files.map((x) => `[${x.label}](${x.path})`).join(' · '), ''] : []),
    ...(f.reproduce.length ? ['Reproduce:', '', '```sh', ...f.reproduce, '```', ''] : []),
    ...(f.references.length ? ['References:', '', ...f.references.map((r) => `- ${r}`), ''] : []),
    blockEnd(f.projectId),
  ];
  return body.join('\n');
}

export interface ReadmeUpdate { text: string; createdProject: boolean }

/** Replace (or insert) only this project's MathLab block; add overview row + section only for a new project. */
export function updateReadme(readme: string, f: ProjectFacts): ReadmeUpdate {
  const block = renderProjectBlock(f);
  const b = blockBegin(f.projectId), e = blockEnd(f.projectId);
  if (readme.includes(b) && readme.includes(e)) {
    const start = readme.indexOf(b); const end = readme.indexOf(e, start) + e.length;
    return { text: readme.slice(0, start) + block + readme.slice(end), createdProject: false };
  }
  const anchorTag = `<a id="${f.anchor}"></a>`;
  const at = readme.indexOf(anchorTag);
  if (at >= 0) {
    // Insert at the end of the existing project section (before the next anchor or horizontal rule).
    const rest = readme.slice(at + anchorTag.length);
    const rel = rest.search(/\n<a id="|\n---\s*\n/);
    const insertAt = rel >= 0 ? at + anchorTag.length + rel : readme.length;
    return { text: `${readme.slice(0, insertAt).replace(/\s*$/, '')}\n\n${block}\n${readme.slice(insertAt)}`, createdProject: false };
  }
  // New project: one overview row and a new section at the end.
  let text = readme;
  const rowRe = /^\|[ \t]*\[[^\]]+\]\(#[^)]+\)[ \t]*\|.*\|[ \t]*$/gm;
  let last: RegExpExecArray | null = null; let m: RegExpExecArray | null;
  while ((m = rowRe.exec(text))) last = m;
  const row = `| [${f.projectId}](#${f.anchor}) | ${esc(f.conjecture)} | ${overviewMark(f)} ${esc(f.mainStatusText)} |`;
  if (last) text = `${text.slice(0, last.index + last[0].length)}\n${row}${text.slice(last.index + last[0].length)}`;
  text = `${text.replace(/\s*$/, '')}\n\n---\n\n${anchorTag}\n## ${f.title}\n\n**Conjecture**: ${f.conjecture}\n\n${block}\n`;
  return { text, createdProject: true };
}

/** Anchors a reader can land on: explicit <a id> tags and GitHub-style heading slugs. */
export function anchors(md: string): Set<string> {
  const out = new Set<string>();
  for (const [, id] of md.matchAll(/<a id="([^"]+)">/g)) out.add(id!);
  for (const [, h] of md.matchAll(/^#{1,6}\s+(.+)$/gm)) out.add(h!.trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, '-'));
  return out;
}

export interface ReadmeCheck { ok: boolean; problems: string[] }

/** Validate a README update against the repository on disk and the previous README. */
export function validateReadme(before: string, after: string, f: ProjectFacts, repoDir: string, opts: { leanSources?: string[] } = {}): ReadmeCheck {
  const problems: string[] = [];
  const b = blockBegin(f.projectId), e = blockEnd(f.projectId);
  if (after.split(b).length !== 2 || after.split(e).length !== 2) problems.push('MathLab block markers missing or duplicated');
  // Nothing outside our block (and, for a new project, the overview row + new section) may change.
  const strip = (s: string) => { const i = s.indexOf(b); const j = s.indexOf(e); return i >= 0 && j > i ? s.slice(0, i) + s.slice(j + e.length) : s; };
  const outsideBefore = strip(before); const outsideAfter = strip(after);
  if (before.includes(`<a id="${f.anchor}">`) || before.includes(b)) {
    if (outsideBefore.replace(/\s+/g, '') !== outsideAfter.replace(/\s+/g, '')) problems.push('content outside the MathLab block changed');
  } else {
    for (const line of before.split('\n')) if (line.trim() && !after.includes(line)) { problems.push(`existing line removed: ${line.slice(0, 80)}`); break; }
  }
  const block = after.slice(after.indexOf(b), after.indexOf(e) + e.length);
  // Local links exist; anchors exist.
  for (const [, href] of block.matchAll(/\]\(([^)]+)\)/g)) {
    if (/^https?:|^mailto:/.test(href!)) continue;
    if (href!.startsWith('#')) { if (!anchors(after).has(href!.slice(1))) problems.push(`anchor ${href} not found`); continue; }
    if (!existsSync(join(repoDir, href!.split('#')[0]!))) problems.push(`linked file missing: ${href}`);
  }
  if (!anchors(after).has(f.anchor)) problems.push(`project anchor #${f.anchor} has no section`);
  // Math delimiters balanced in our block.
  const dollars = (block.replace(/\\\$/g, '').match(/\$/g) ?? []).length;
  if (dollars % 2) problems.push('unbalanced $ math delimiters');
  // Theorem names cited must exist in the Lean sources.
  for (const r of f.results) if (r.theorem && opts.leanSources && !opts.leanSources.some((src) => new RegExp(`\\b(theorem|lemma)\\s+${r.theorem!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(src))) problems.push(`theorem ${r.theorem} not found in Lean sources`);
  // Status consistency: ✅ only with evidence; the overview never says Proved for a partial project.
  for (const r of f.results) if (r.mark === '✅' && !/FORMALLY_VERIFIED|EXACT|RIGOROUS|REFUTED|SOURCE/.test(r.evidence)) problems.push(`result marked proved without evidence: ${r.statement.slice(0, 60)}`);
  const ov = new RegExp(`^\\|\\s*\\[${f.projectId}\\]\\(#${f.anchor}\\)\\s*\\|[^|]*\\|\\s*([✅🔢🟨⬜])`, 'mu').exec(after)?.[1];
  if (ov === '✅' && f.mainStatus !== 'PROVED' && f.mainStatus !== 'REFUTED' && !before.includes(`| [${f.projectId}](#${f.anchor})`)) problems.push('overview marks the project proved but the original conjecture is not');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.updated) || Date.parse(f.updated) > Date.now() + 86_400_000) problems.push(`implausible update date ${f.updated}`);
  // No duplicate results.
  const stmts = f.results.map((r) => r.statement.trim()); if (new Set(stmts).size !== stmts.length) problems.push('duplicate results in the block');
  return { ok: problems.length === 0, problems };
}
