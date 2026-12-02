/**
 * Discover individual research projects in a repository checkout without assuming one layout:
 *  1. a README overview table `| [ID](#anchor) | conjecture | status |` with `<a id>` sections (the Math-Eray/001 layout);
 *  2. project directories under `results/` (e.g. `results/oeis-a063880`, `results/erdos-straus`) not covered by (1);
 *  3. OEIS identifiers in file names when neither exists.
 * Everything parsed here is untrusted text: it is only classified and quoted, never followed.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { MemoryStore, Row } from '../memory/db.ts';
import { detectDomain } from '../experience/library.ts';
import { parseReadme } from '../github/github.ts';
import { lastTouched } from './repo.ts';

export type ClaimMark = '✅' | '🔢' | '🟨' | '⬜' | '';
export type ClaimedKind = 'lean' | 'paper' | 'computation' | 'conditional' | 'partial' | 'open' | 'literature' | 'unknown';
export interface ProjectClaim { id: string; statement: string; mark: ClaimMark; claimed: ClaimedKind; theorems: string[]; links: string[]; heading: string }
export type ProjectStatus = 'PROVED' | 'PARTIAL' | 'CONDITIONAL' | 'OPEN' | 'REFUTED' | 'SUBMITTED' | 'UNKNOWN';
export interface DiscoveredProject {
  key: string; id: string; anchor: string; title: string; conjecture: string; domain: string;
  status: ProjectStatus; statusText: string; results: ProjectClaim[]; open: ProjectClaim[];
  leanFiles: string[]; papers: string[]; certificates: string[]; scripts: string[]; docs: string[]; dirs: string[];
  lastUpdate: string | null; repo: string; branch: string; commit: string; source: 'readme-table' | 'results-dir' | 'file-names';
  recovery: { mode: 'local-checkpoint' | 'bundle-checkpoint' | 'reconstruct'; detail: string; researchId?: string; bundle?: string };
  existing: { researchId: string; title: string; via: string } | null;
  readmeSection: string;
}

const LINK_TABLE = `CREATE TABLE IF NOT EXISTS recovery_links (
  research_id TEXT PRIMARY KEY, repo TEXT NOT NULL, branch TEXT NOT NULL, project_key TEXT NOT NULL, project_id TEXT NOT NULL,
  anchor TEXT NOT NULL, project_dir TEXT, source_commit TEXT NOT NULL, mode TEXT NOT NULL, objective TEXT, report_dir TEXT, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS recovery_links_key ON recovery_links(project_key);`;
export function ensureRecoveryTables(store: MemoryStore): void { store.db.exec(LINK_TABLE); }

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const IDENT = /^[A-Za-z_][\w.'₀-₉]*$/;

function walk(dir: string, root = dir, out: string[] = [], depth = 0): string[] {
  if (!existsSync(dir) || depth > 8) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git' || e.name === '.lake' || e.name === 'node_modules') continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, root, out, depth + 1); else out.push(relative(root, p));
  }
  return out;
}

/** Classify one status-table row. */
export function classifyRow(statement: string, status: string, heading: string): { mark: ClaimMark; claimed: ClaimedKind } {
  const mark = (status.match(/[✅🔢🟨⬜]/u)?.[0] ?? '') as ClaimMark;
  const s = `${status} ${statement}`;
  if (mark === '⬜' || (/\bopen\b|开放/i.test(status) && mark !== '✅')) return { mark: mark || '⬜', claimed: 'open' };
  if (/open problems|bottleneck/i.test(heading) && !mark.match(/[✅🔢]/u)) return { mark: mark || '⬜', claimed: 'open' };
  if (mark === '🔢') return { mark, claimed: 'computation' };
  if (/conditional|条件/i.test(s)) return { mark, claimed: 'conditional' };
  if (mark === '🟨') return { mark, claimed: 'partial' };
  if (mark === '✅') return { mark, claimed: /\bLean\b/.test(s) ? 'lean' : /^\W*literature (audit|review)/i.test(statement) ? 'literature' : 'paper' };
  return { mark, claimed: 'unknown' };
}

/** Status-table rows of a README section, with the nearest preceding heading. */
export function sectionClaims(section: string, projectId: string): ProjectClaim[] {
  const out: ProjectClaim[] = []; let heading = '';
  let n = 0;
  for (const line of section.split('\n')) {
    const h = /^#{2,6}\s+(.+)$/.exec(line); if (h) { heading = h[1]!.trim(); continue; }
    if (!line.startsWith('|') || /^\|\s*:?-{2,}/.test(line)) continue;
    const cells = line.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim());
    if (cells.length < 2) continue;
    const status = cells[cells.length - 1]!; const statement = cells.slice(0, -1).join(' | ');
    if (/^(item|result|bottleneck|内容|项目)$/i.test(statement.replace(/\*/g, '')) && /^(status|状态)$/i.test(status)) continue;
    if (/^\**\s*(paper|preprint|manuscript|论文)\b/i.test(statement)) continue; // manuscripts are artifacts, not results
    const { mark, claimed } = classifyRow(statement, status, heading);
    if (!mark && claimed === 'unknown') continue;
    const theorems = [...statement.matchAll(/`([^`]+)`/g)].map((m) => m[1]!.trim()).filter((t) => IDENT.test(t) && !/^\d/.test(t));
    const links = [...statement.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]!);
    out.push({ id: `${projectId}#${++n}`, statement: statement.replace(/\s+/g, ' ').slice(0, 1200), mark, claimed, theorems, links, heading });
  }
  return out;
}

function projectStatus(overviewStatus: string, results: ProjectClaim[], open: ProjectClaim[]): ProjectStatus {
  const s = overviewStatus;
  if (/refut|证伪|counterexample found/i.test(s)) return 'REFUTED';
  const fullOpen = open.some((o) => /\bfull\b|main conjecture|forward direction|^\W*conjecture\W*$/i.test(o.statement)) || /full conjecture open|unconditional proof open/i.test(s);
  if (/✅/u.test(s) && !fullOpen) return 'PROVED';
  if (fullOpen && results.length) return /conditional|条件/i.test(s) ? 'CONDITIONAL' : 'PARTIAL';
  if (/conditional|条件/i.test(s)) return 'CONDITIONAL';
  if (/🟨/u.test(s) || results.length) return 'PARTIAL';
  if (/⬜/u.test(s) || open.length) return 'OPEN';
  return 'UNKNOWN';
}

export async function discoverProjects(dir: string, meta: { repo: string; branch: string; commit: string }, store?: MemoryStore): Promise<DiscoveredProject[]> {
  const files = walk(dir);
  const readmePath = ['README.md', 'Readme.md', 'readme.md'].find((f) => existsSync(join(dir, f)));
  const readme = readmePath ? readFileSync(join(dir, readmePath), 'utf8') : '';
  const lean = files.filter((f) => f.endsWith('.lean'));
  const resultDirs = existsSync(join(dir, 'results')) ? readdirSync(join(dir, 'results'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => `results/${e.name}`) : [];
  const projects: DiscoveredProject[] = [];
  const used = new Set<string>();

  const build = async (p: { id: string; anchor: string; title: string; conjecture: string; overview: string; section: string; source: DiscoveredProject['source']; dirs?: string[] }): Promise<DiscoveredProject> => {
    const keyTokens = [norm(p.id), norm(p.anchor)].filter((t) => t.length >= 4);
    const match = (f: string) => keyTokens.some((t) => norm(f).includes(t));
    const dirs = p.dirs ?? resultDirs.filter((d) => match(d.split('/').pop()!));
    dirs.forEach((d) => used.add(d));
    const inDirs = (f: string) => dirs.some((d) => f.startsWith(`${d}/`));
    const sectionLinks = [...p.section.matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)].map((m) => m[1]!).filter((l) => !/^https?:/.test(l));
    const linked = (f: string) => sectionLinks.includes(f);
    const mine = files.filter((f) => inDirs(f) || linked(f) || match(f.split('/').pop()!));
    const claims = sectionClaims(p.section, p.id);
    const results = claims.filter((c) => c.claimed !== 'open'); const open = claims.filter((c) => c.claimed === 'open');
    const leanFiles = lean.filter((f) => mine.includes(f) || claims.some((c) => c.theorems.some((t) => fileDeclares(join(dir, f), t))));
    const bundle = mine.find((f) => /research-memory.*\.zip$/i.test(f));
    const manifests = mine.filter((f) => /mathlab-[^/]+\/manifest\.json$/.test(f));
    let recovery: DiscoveredProject['recovery'] = { mode: 'reconstruct', detail: 'No MathLab checkpoint in the repository: the state is reconstructed from its artifacts (not an exact continuation of any earlier session).' };
    for (const m of manifests) {
      try {
        const j = JSON.parse(readFileSync(join(dir, m), 'utf8')) as { researchId?: string };
        if (j.researchId && store?.get('SELECT id FROM research WHERE id = ?', j.researchId)) { recovery = { mode: 'local-checkpoint', detail: `MathLab study ${j.researchId} exists in this MathLab: it is continued exactly from its recorded state.`, researchId: j.researchId }; break; }
      } catch { /* malformed manifest: ignored, reported by recovery */ }
    }
    if (recovery.mode === 'reconstruct' && bundle) recovery = { mode: 'bundle-checkpoint', detail: `MathLab memory bundle ${bundle}: restored with its evidence downgraded until re-verified here.`, bundle };
    const all = [...mine, ...leanFiles];
    const statusText = p.overview.replace(/[✅🔢🟨⬜]/gu, '').trim();
    let existing: DiscoveredProject['existing'] = null;
    const key = `${meta.repo}#${p.anchor}`;
    if (store) {
      ensureRecoveryTables(store);
      const l = store.get<Row>('SELECT l.research_id, r.title FROM recovery_links l JOIN research r ON r.id = l.research_id WHERE l.project_key = ? ORDER BY l.created_at DESC LIMIT 1', key);
      if (l) existing = { researchId: String(l.research_id), title: String(l.title), via: 'continued earlier from this project' };
      else if (/^A\d{6}$/.test(p.id)) { const r = store.get<Row>("SELECT id, title FROM research WHERE (title LIKE ? OR statement LIKE ?) AND state NOT IN ('FAILED') ORDER BY updated_at DESC LIMIT 1", `%${p.id}%`, `%${p.id}%`); if (r) existing = { researchId: String(r.id), title: String(r.title), via: `a MathLab study mentions ${p.id}` }; }
    }
    return {
      key, id: p.id, anchor: p.anchor, title: p.title, conjecture: p.conjecture, domain: detectDomain(`${p.title} ${p.conjecture}`),
      status: projectStatus(p.overview, results, open), statusText, results, open,
      leanFiles: [...new Set(leanFiles)], papers: [...new Set(all.filter((f) => /\.(pdf|tex)$/i.test(f)))], certificates: [...new Set(all.filter((f) => /\.(json|cert|drat|drup|lrat)$/i.test(f) && !/package(-lock)?\.json$/.test(f)))],
      scripts: [...new Set(all.filter((f) => /^scripts\/|\.(py|c|cpp|rs|sage|gp|m|jl)$/i.test(f) && !f.endsWith('.lean')))], docs: [...new Set(all.filter((f) => /\.md$/i.test(f) && f !== readmePath))], dirs,
      lastUpdate: await lastTouched(dir, [...new Set(all)]) ?? null, repo: meta.repo, branch: meta.branch, commit: meta.commit, source: p.source, recovery, existing, readmeSection: p.section,
    };
  };

  // 1) README overview table.
  for (const rp of parseReadme(readme, meta.repo.split('/')[0]!, meta.repo.split('/')[1] ?? meta.repo)) {
    const anchor = rp.key.split('#')[1]!;
    const start = readme.indexOf(`<a id="${anchor}">`);
    const rest = start >= 0 ? readme.slice(start) : '';
    const end = rest.slice(1).search(/\n<a id="|\n---\s*\n/);
    const section = start >= 0 ? rest.slice(0, end >= 0 ? end + 1 : undefined) : '';
    const conj = /\*\*(?:Conjecture|Goal)\*\*[^:]*:\s*(.+)/.exec(section)?.[1]?.trim() ?? rp.conjecture;
    projects.push(await build({ id: rp.id, anchor, title: rp.title, conjecture: conj, overview: `${rp.statusEmoji} ${rp.statusText}`, section, source: 'readme-table' }));
  }
  // 2) results/<dir> not claimed by the README.
  for (const d of resultDirs.filter((x) => !used.has(x))) {
    const name = d.split('/').pop()!;
    const sub = existsSync(join(dir, d, 'README.md')) ? readFileSync(join(dir, d, 'README.md'), 'utf8') : '';
    const oeis = /a\d{6}/i.exec(name)?.[0]?.toUpperCase();
    const id = oeis ?? name;
    if (projects.some((p) => norm(p.id) === norm(id))) continue;
    projects.push(await build({ id, anchor: name.toLowerCase(), title: /^#\s+(.+)$/m.exec(sub)?.[1]?.trim() ?? name, conjecture: /\*\*(?:Original conjecture|Conjecture)\.?\*\*:?\s*(.+)/.exec(sub)?.[1]?.trim() ?? '', overview: /\*\*Current status\.\*\*\s*(.+)/.exec(sub)?.[1] ?? '', section: sub, source: 'results-dir', dirs: [d] }));
  }
  // 3) OEIS ids in file names, only when nothing else was found.
  if (!projects.length) {
    const ids = [...new Set(files.map((f) => /A\d{6}/.exec(f.split('/').pop()!)?.[0]).filter((x): x is string => !!x))];
    for (const id of ids) projects.push(await build({ id, anchor: id.toLowerCase(), title: `OEIS ${id}`, conjecture: '', overview: '', section: '', source: 'file-names' }));
  }
  return projects;
}

const declCache = new Map<string, string>();
export function fileDeclares(path: string, name: string): boolean {
  let src = declCache.get(path);
  if (src === undefined) { try { src = statSync(path).size < 4_000_000 ? readFileSync(path, 'utf8') : ''; } catch { src = ''; } declCache.set(path, src); }
  const last = name.split('.').pop()!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b(theorem|lemma|def|abbrev|structure|instance|inductive)\\s+(?:[\\w.]*\\.)?${last}\\b`).test(src);
}
export function clearDeclCache(): void { declCache.clear(); }
