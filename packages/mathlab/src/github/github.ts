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
  zh: string; en: string;
  reasons: Array<{ ok: boolean; zh: string; en: string }>;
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
    const submitted = /已投稿\s*([A-Za-z.]+)?[^|]*?（?(\d{4}-\d{2}-\d{2})?/.exec(section) ? (/已投稿\s*([A-Za-z.]+)/.exec(section)?.[1] ?? '期刊') : /submitted to ([A-Za-z. ]+)/i.exec(section)?.[1] ?? null;
    const hasSorry = /sorry/.test(section);
    const projLean = leanFiles.filter((f) => f.toLowerCase().includes(id!.toLowerCase()));
    const p: RemoteProject = {
      key: `${org}/${repo}#${anchor}`, repo, org, id: id!, title, conjecture: conjecture!.trim(), statusEmoji: (status!.match(/[✅🔢🟨⬜]/u)?.[0]) ?? '', statusText: status!.replace(/[✅🔢🟨⬜]/gu, '').trim(),
      counts, fraction: total ? (counts.done + counts.computed + 0.5 * counts.partial) / total : 0, papers, doi, submitted, hasSorry, leanFiles: projLean,
      url: `https://github.com/${org}/${repo}#${anchor}`, readiness: { level: 'not-ready', zh: '', en: '', reasons: [] },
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
    { ok: !mainOpen, zh: mainOpen ? '主要猜想还没有完全解决' : '主要结论已证明', en: mainOpen ? 'The main conjecture is still open' : 'Main result proved' },
    { ok: leanDone, zh: leanDone ? `有 ${p.counts.done} 项已证明（含 Lean 形式化）` : '还没有经过 Lean 验证的结果', en: leanDone ? `${p.counts.done} items proved (with Lean)` : 'No Lean-verified result yet' },
    { ok: !p.hasSorry, zh: p.hasSorry ? (mainOpen ? 'Lean 里还有 sorry（对应仍开放的部分）' : 'Lean 里还有 sorry（未完成的证明）') : 'README 未提到残留的 sorry', en: p.hasSorry ? 'A sorry remains in Lean' : 'No sorry mentioned' },
    { ok: p.papers.length > 0, zh: p.papers.length ? `已有论文稿（${p.papers.length} 份 PDF）` : '还没有论文稿', en: p.papers.length ? `${p.papers.length} paper PDF(s)` : 'No paper yet' },
  ];
  if (conditional) reasons.push({ ok: false, zh: '目前是条件性结果：依赖尚未证明的条件', en: 'Conditional on unproved hypotheses' });
  if (p.submitted) return { level: 'submitted', zh: `已投稿（${p.submitted}），等待审稿`, en: `Submitted (${p.submitted}), under review`, reasons };
  if (!mainOpen && !p.hasSorry && p.papers.length) return { level: 'ready', zh: '可以考虑投稿（建议先请老师或同行读一遍）', en: 'Could be submitted (have a human read it first)', reasons };
  if (leanDone && (p.papers.length || p.counts.done >= 2)) return { level: 'partial', zh: conditional ? '可以写成条件性结果，必须写清前提' : '可以发表部分结果，要写明主要猜想仍开放', en: conditional ? 'Publishable as a conditional result' : 'Publishable as a partial result', reasons };
  if (conditional && p.counts.done >= 2) return { level: 'partial', zh: '可以整理成条件性结果，但还缺论文稿和 Lean 验证', en: 'Could become a conditional-result paper; needs a draft and Lean', reasons };
  return { level: 'not-ready', zh: p.papers.length ? '还不够发表：已证明的部分还太少' : '还不够发表：缺论文稿和机器验证', en: 'Not ready to publish yet', reasons };
}

/** Readiness for a MathLab study, from its recorded verification facts. */
export function localReadiness(f: { state: string; leanVerified: boolean; strictTriple: boolean; finals: number; novelty: string[] | null; reclassification?: string | null; citationProblems: number | null; mode: string }): Readiness {
  const known = (f.novelty ?? []).some((c) => /KNOWN|IMPLIED/.test(c));
  const novel = (f.novelty ?? []).some((c) => /POSSIBLY_NOVEL/.test(c));
  const reasons: Readiness['reasons'] = [
    { ok: f.leanVerified, zh: f.leanVerified ? 'Lean 内核验证通过' : '没有 Lean 验证', en: f.leanVerified ? 'Lean kernel check passed' : 'No Lean check' },
    { ok: f.strictTriple, zh: f.strictTriple ? `所有指定终审全部通过（${f.finals} 位）` : f.finals ? '指定终审没有全部通过' : '还没有终审', en: f.strictTriple ? `All required final reviews passed (${f.finals})` : 'Final reviews incomplete' },
    { ok: novel && !known, zh: known ? '原创性审核：结果已知' : novel ? '原创性审核：可能是新结果' : '还没做原创性审核', en: known ? 'Novelty: known result' : novel ? 'Novelty: possibly new' : 'Novelty not audited' },
    { ok: f.citationProblems === 0, zh: f.citationProblems === 0 ? '引用都已核实' : f.citationProblems == null ? '还没有论文' : `${f.citationProblems} 条引用未核实`, en: f.citationProblems === 0 ? 'Citations verified' : 'Citations not all verified' },
  ];
  if (f.state === 'REFUTED') return { level: 'refuted', zh: '原命题被证伪，可以整理成反例短文（先查是否已有人发现）', en: 'Refuted — a counterexample note may be possible', reasons };
  if (known) return { level: 'educational', zh: '结果是已知的：适合作学习或复现笔记，不适合当原创论文投稿', en: 'Known result — educational write-up only', reasons };
  if (f.state === 'COMPLETED' && f.strictTriple && novel && (f.leanVerified || f.mode !== 'strict-formal') && f.citationProblems === 0) return { level: 'ready', zh: '可以考虑投稿（AI 审稿不等于同行评审，投稿前请人读一遍）', en: 'Could be submitted (AI review is not peer review)', reasons };
  if (f.leanVerified || f.strictTriple) return { level: 'partial', zh: '还不够投稿：部分关卡已通过', en: 'Not yet — some gates passed', reasons };
  return { level: 'not-ready', zh: '还不够发表', en: 'Not ready to publish', reasons };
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

/** Explicit user action: commit a MathLab export directly to the repository's main branch and push. */
export async function pushResultsToMain(opts: { org: string; repo: string; exportDir: string; slug: string; title: string; branch?: string }): Promise<{ url: string; branch: string; sha: string }> {
  if (!existsSync(opts.exportDir)) throw new Error('No export package found — export the research first.');
  const ghBin = await gh();
  const user = JSON.parse(await ghApi('user', '{id: .id, login: .login}')) as { id: number; login: string };
  const email = `${user.id}+${user.login}@users.noreply.github.com`;
  const targetBranch = opts.branch ?? 'main';
  const work = mkdtempSync(join(tmpdir(), 'mathlab-push-'));
  try {
    const repoDir = join(work, 'repo');
    let r = await runProcess(ghBin, ['repo', 'clone', `${opts.org}/${opts.repo}`, repoDir, '--', '--depth', '1', '--branch', targetBranch], { timeoutMs: 180_000 });
    if (r.code !== 0) {
      r = await runProcess(ghBin, ['repo', 'clone', `${opts.org}/${opts.repo}`, repoDir, '--', '--depth', '1'], { timeoutMs: 180_000 });
      if (r.code !== 0) throw new Error(`clone failed: ${r.stderr.slice(-300)}`);
    }
    const git = (args: string[]) => runProcess('git', ['-C', repoDir, ...args], { timeoutMs: 180_000 });
    const dest = join(repoDir, 'results', `mathlab-${opts.slug}`);
    if (existsSync(dest)) rmSync(dest, { recursive: true, force: true });
    cpSync(opts.exportDir, dest, { recursive: true });
    for (const f of readdirSync(dest)) if (/\.(log|aux)$/.test(f)) rmSync(join(dest, f), { force: true });
    await git(['add', '-A']);
    const st = await git(['status', '--porcelain']);
    if (st.stdout.trim()) {
      r = await git(['-c', `user.name=${user.login}`, '-c', `user.email=${email}`, 'commit', '-q', '-m', `results: add MathLab study "${opts.title}"`]);
      if (r.code !== 0) throw new Error(`commit failed: ${r.stderr.slice(-300)}`);
      r = await git(['push', 'origin', `HEAD:refs/heads/${targetBranch}`]);
      if (r.code !== 0) throw new Error(`push failed: ${r.stderr.slice(-300)}`);
    }
    const rev = await git(['rev-parse', 'HEAD']);
    const sha = rev.stdout.trim();
    return { url: `https://github.com/${opts.org}/${opts.repo}/commit/${sha}`, branch: targetBranch, sha };
  } finally { rmSync(work, { recursive: true, force: true }); }
}
