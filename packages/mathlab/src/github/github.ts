/**
 * GitHub link for the research desk, through the user's own signed-in `gh` CLI.
 *  - Read: every repo of the configured organisation (default Math-Eray); projects are parsed from
 *    the README's overview table and each project's status table (✅ done, 🔢 done with finite
 *    computation, 🟨 partial/conditional, ⬜ open).
 *  - Readiness: an honest, rule-based "can this be published?" verdict. It is guidance from the
 *    recorded facts only — it never claims a result is publishable for certain.
 *  - Write (only on an explicit click): copy a MathLab export into a NEW branch of a chosen repo and
 *    open a pull request. Never pushes to the default branch.
 */
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { commonBinDirs, resolveBinary, runProcess } from '../util/system.ts';

export interface Readiness {
  level: 'ready' | 'submitted' | 'partial' | 'educational' | 'not-ready' | 'refuted';
  en: string;
  reasons: Array<{ ok: boolean; en: string }>;
}
export interface RemoteProject {
  key: string; repo: string; org: string; id: string; title: string; conjecture: string; statusEmoji: string; statusText: string;
  counts: { done: number; computed: number; partial: number; open: number };
  fraction: number; papers: string[]; doi: string | null; submitted: string | null; hasSorry: boolean; leanFiles: string[];
  url: string; readiness: Readiness;
}

async function gh(): Promise<string> {
  const b = await resolveBinary(['gh'], [...commonBinDirs().map((d) => join(d, 'gh')), '/opt/homebrew/bin/gh']);
  if (!b) throw new Error('GitHub CLI (gh) not found — install it and run `gh auth login`.');
  return b;
}
async function ghApi(path: string, jq?: string): Promise<string> {
  const r = await runProcess(await gh(), ['api', path, ...(jq ? ['--jq', jq] : [])], { timeoutMs: 30_000 });
  if (r.code !== 0) throw new Error(`gh api ${path}: ${r.stderr.trim().slice(0, 300)}`);
  return r.stdout;
}

export async function githubStatus(org: string): Promise<{ ok: boolean; login?: string; role?: string; detail: string }> {
  try {
    const login = (await ghApi('user', '.login')).trim();
    const role = (await ghApi(`user/memberships/orgs/${org}`, '.role').catch(() => '')).trim();
    return { ok: true, login, role: role || undefined, detail: role ? `${login} (${role} of ${org})` : `${login} (not a member of ${org})` };
  } catch (e) { return { ok: false, detail: (e as Error).message }; }
}

const cache = new Map<string, { at: number; value: RemoteProject[] }>();
export async function listRemoteProjects(org: string, opts: { fresh?: boolean; skipRepos?: string[] } = {}): Promise<RemoteProject[]> {
  const hit = cache.get(org);
  if (hit && !opts.fresh && Date.now() - hit.at < 10 * 60_000) return hit.value;
  const repos = (await ghApi(`orgs/${org}/repos?per_page=100`, '.[] | select(.archived|not) | .name')).split('\n').map((s) => s.trim()).filter(Boolean).filter((r) => !(opts.skipRepos ?? []).includes(r));
  const out: RemoteProject[] = [];
  for (const repo of repos) {
    let readme = '';
    try { readme = Buffer.from((await ghApi(`repos/${org}/${repo}/readme`, '.content')).replace(/\s/g, ''), 'base64').toString('utf8'); } catch { continue; }
    let leanFiles: string[] = [];
    try { leanFiles = (await ghApi(`repos/${org}/${repo}/git/trees/HEAD?recursive=1`, '.tree[] | select(.path|endswith(".lean")) | .path')).split('\n').filter(Boolean); } catch { /* ignore */ }
    out.push(...parseReadme(readme, org, repo, leanFiles));
  }
  cache.set(org, { at: Date.now(), value: out });
  return out;
}

/** Parse "overview" rows `| [ID](#anchor) | conjecture | status |` and each `<a id="anchor">` section. */
export function parseReadme(md: string, org: string, repo: string, leanFiles: string[] = []): RemoteProject[] {
  const projects: RemoteProject[] = [];
  const rows = [...md.matchAll(/^\|\s*\[([^\]]+)\]\(#([^)]+)\)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*$/gm)];
  for (const [, id, anchor, conjecture, status] of rows) {
    const start = md.indexOf(`<a id="${anchor}">`);
    const rest = start >= 0 ? md.slice(start + 1) : '';
    const endRel = rest.search(/\n<a id="|\n---\s*\n/);
    const section = start >= 0 ? rest.slice(0, endRel >= 0 ? endRel : undefined) : '';
    const title = /^##\s+(.+)$/m.exec(section)?.[1]?.trim() ?? id!;
    const counts = { done: 0, computed: 0, partial: 0, open: 0 };
    for (const line of section.split('\n')) {
      if (!line.startsWith('|') || /^\|\s*-/.test(line) || /内容\s*\|\s*状态|Content/i.test(line)) continue;
      const cells = line.split('|').map((c) => c.trim()).filter(Boolean);
      const st = cells[cells.length - 1] ?? '';
      if (st.includes('✅')) counts.done++; else if (st.includes('🔢')) counts.computed++; else if (st.includes('🟨')) counts.partial++; else if (st.includes('⬜')) counts.open++;
    }
    const total = counts.done + counts.computed + counts.partial + counts.open;
    const papers = [...section.matchAll(/\[([^\]]*?)\]\(([^)]+\.pdf)\)/g)].map((m) => m[2]!).filter((v, i, a) => a.indexOf(v) === i);
    const doi = /doi:\s*(10\.\d{4,9}\/[^\s；;,)]+)/i.exec(section)?.[1] ?? null;
    const submitted = /已投稿\s*([A-Za-z.]+)?[^|]*?（?(\d{4}-\d{2}-\d{2})?/.exec(section) ? (/已投稿\s*([A-Za-z.]+)/.exec(section)?.[1] ?? 'a journal') : /submitted to ([A-Za-z. ]+)/i.exec(section)?.[1] ?? null;
    const hasSorry = /sorry/.test(section);
    const projLean = leanFiles.filter((f) => f.toLowerCase().includes(id!.toLowerCase()));
    const p: RemoteProject = {
      key: `${org}/${repo}#${anchor}`, repo, org, id: id!, title, conjecture: conjecture!.trim(), statusEmoji: (status!.match(/[✅🔢🟨⬜]/u)?.[0]) ?? '', statusText: status!.replace(/[✅🔢🟨⬜]/gu, '').trim(),
      counts, fraction: total ? (counts.done + counts.computed + 0.5 * counts.partial) / total : 0, papers, doi, submitted, hasSorry, leanFiles: projLean,
      url: `https://github.com/${org}/${repo}#${anchor}`, readiness: { level: 'not-ready', en: '', reasons: [] },
    };
    p.readiness = remoteReadiness(p, section);
    projects.push(p);
  }
  return projects;
}

export function remoteReadiness(p: RemoteProject, section: string): Readiness {
  const mainOpen = p.statusEmoji !== '✅' || /开放|open/i.test(p.statusText);
  const conditional = /条件/.test(p.statusText) || /conditional/i.test(p.statusText);
  const leanDone = p.counts.done > 0 && (p.leanFiles.length > 0 || /Lean/.test(section));
  const reasons: Readiness['reasons'] = [
    { ok: !mainOpen, en: mainOpen ? 'The main conjecture is still open' : 'Main result proved' },
    { ok: leanDone, en: leanDone ? `${p.counts.done} items proved (with Lean)` : 'No Lean-verified result yet' },
    { ok: !p.hasSorry, en: p.hasSorry ? 'A sorry remains in Lean' : 'No sorry mentioned' },
    { ok: p.papers.length > 0, en: p.papers.length ? `${p.papers.length} paper PDF(s)` : 'No paper yet' },
  ];
  if (conditional) reasons.push({ ok: false, en: 'Conditional on unproved hypotheses' });
  if (p.submitted) return { level: 'submitted', en: `Submitted (${p.submitted}), under review`, reasons };
  if (!mainOpen && !p.hasSorry && p.papers.length) return { level: 'ready', en: 'Could be submitted (have a human read it first)', reasons };
  if (leanDone && (p.papers.length || p.counts.done >= 2)) return { level: 'partial', en: conditional ? 'Publishable as a conditional result' : 'Publishable as a partial result', reasons };
  if (conditional && p.counts.done >= 2) return { level: 'partial', en: 'Could become a conditional-result paper; needs a draft and Lean', reasons };
  return { level: 'not-ready', en: 'Not ready to publish yet', reasons };
}

/** Readiness for a MathLab study, from its recorded verification facts. */
export function localReadiness(f: { state: string; leanVerified: boolean; strictTriple: boolean; finals: number; novelty: string[] | null; reclassification?: string | null; citationProblems: number | null; mode: string }): Readiness {
  const known = (f.novelty ?? []).some((c) => /KNOWN|IMPLIED/.test(c));
  const novel = (f.novelty ?? []).some((c) => /POSSIBLY_NOVEL/.test(c));
  const reasons: Readiness['reasons'] = [
    { ok: f.leanVerified, en: f.leanVerified ? 'Lean kernel check passed' : 'No Lean check' },
    { ok: f.strictTriple, en: f.strictTriple ? `All required final reviews passed (${f.finals})` : 'Final reviews incomplete' },
    { ok: novel && !known, en: known ? 'Novelty: known result' : novel ? 'Novelty: possibly new' : 'Novelty not audited' },
    { ok: f.citationProblems === 0, en: f.citationProblems === 0 ? 'Citations verified' : 'Citations not all verified' },
  ];
  if (f.state === 'REFUTED') return { level: 'refuted', en: 'Refuted — a counterexample note may be possible', reasons };
  if (known) return { level: 'educational', en: 'Known result — educational write-up only', reasons };
  if (f.state === 'COMPLETED' && f.strictTriple && novel && (f.leanVerified || f.mode !== 'strict-formal') && f.citationProblems === 0) return { level: 'ready', en: 'Could be submitted (AI review is not peer review)', reasons };
  if (f.leanVerified || f.strictTriple) return { level: 'partial', en: 'Not yet — some gates passed', reasons };
  return { level: 'not-ready', en: 'Not ready to publish', reasons };
}

/** Explicit user action: put a MathLab export on a new branch of org/repo and open a PR. */
export async function openResultsPR(opts: { org: string; repo: string; exportDir: string; slug: string; title: string; body: string }): Promise<{ url: string; branch: string }> {
  if (!existsSync(opts.exportDir)) throw new Error('No export package found — export the research first.');
  const ghBin = await gh();
  const user = JSON.parse(await ghApi('user', '{id: .id, login: .login}')) as { id: number; login: string };
  const email = `${user.id}+${user.login}@users.noreply.github.com`;
  const work = mkdtempSync(join(tmpdir(), 'mathlab-pr-'));
  try {
    const repoDir = join(work, 'repo');
    let r = await runProcess(ghBin, ['repo', 'clone', `${opts.org}/${opts.repo}`, repoDir, '--', '--depth', '1'], { timeoutMs: 180_000 });
    if (r.code !== 0) throw new Error(`clone failed: ${r.stderr.slice(-300)}`);
    const branch = `mathlab/${opts.slug}-${new Date().toISOString().slice(0, 10)}-${Date.now().toString(36).slice(-4)}`;
    const git = (args: string[]) => runProcess('git', ['-C', repoDir, ...args], { timeoutMs: 180_000 });
    await git(['checkout', '-b', branch]);
    const dest = join(repoDir, 'results', `mathlab-${opts.slug}`);
    cpSync(opts.exportDir, dest, { recursive: true });
    for (const f of readdirSync(dest)) if (/\.(log|aux)$/.test(f)) rmSync(join(dest, f), { force: true });
    await git(['add', '-A']);
    r = await git(['-c', `user.name=${user.login}`, '-c', `user.email=${email}`, 'commit', '-q', '-m', `results: add MathLab study "${opts.title}"`]);
    if (r.code !== 0) throw new Error(`commit failed: ${r.stderr.slice(-300)}`);
    r = await git(['push', '-u', 'origin', branch]);
    if (r.code !== 0) throw new Error(`push failed: ${r.stderr.slice(-300)}`);
    r = await runProcess(ghBin, ['pr', 'create', '--repo', `${opts.org}/${opts.repo}`, '--head', branch, '--title', `MathLab: ${opts.title}`, '--body', opts.body], { cwd: repoDir, timeoutMs: 60_000 });
    if (r.code !== 0) throw new Error(`gh pr create failed: ${r.stderr.slice(-300)}`);
    return { url: r.stdout.trim().split('\n').pop()!, branch };
  } finally { rmSync(work, { recursive: true, force: true }); }
}
