/**
 * GitHub Research Synchronization — archives verified research milestones into the user's research repository
 * (default candidate Math-Eray/001, bound only after the user confirms it and write access is checked).
 *
 * Modes: local-only · review-before-push (default: commit locally, the user approves each push) ·
 * auto-milestone (authorised categories are committed and pushed to the research branch) · auto-pr (also opens or
 * updates a pull request). Never: force push, push to the default branch unless explicitly allowed, delete remote
 * branches, auto-merge conflicts, overwrite collaborators' work.
 *
 * Every commit passes: git-status check, path whitelist, evidence check, sensitive-data scan, README consistency and
 * link checks, file-integrity check and a recorded diff. Files are staged by explicit path — never `git add .`.
 * Jobs are idempotent (content hash), queued offline, retried, and resumable; a remote conflict pauses the job.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import type { ResearchEngine } from '../engine/orchestrator.ts';
import type { Row } from '../memory/db.ts';
import { exportPackage } from '../export/package.ts';
import { evidenceLabels } from '../export/evidence.ts';
import { runProcess, resolveBinary, commonBinDirs } from '../util/system.ts';
import { newId, nowIso, sha256, canonicalJson } from '../util/core.ts';
import { updateReadme, validateReadme, type ProjectFacts, type StatusMark } from './readme.ts';
import { recoveryLink } from '../recovery/recover.ts';

export const SYNC_MODES = ['local-only', 'review-before-push', 'auto-milestone', 'auto-pr'] as const;
export type SyncMode = (typeof SYNC_MODES)[number];
export const MILESTONES = ['lemma', 'theorem', 'subproblem', 'case-classification', 'computation', 'bound', 'counterexample', 'formal', 'algorithm', 'paper-draft', 'paper-final', 'research-summary', 'memory'] as const;
export type Milestone = (typeof MILESTONES)[number];

export interface SyncConfig {
  repo: string;                 // owner/name
  bound: boolean;               // the user confirmed this repository and write access was checked
  boundAt?: string;
  localClonePath: string;
  defaultBranch: string;
  researchBranch: string;
  allowedBranches: string[];    // branches MathLab may push to (never the default branch unless listed here)
  visibility?: string;
  mode: SyncMode;
  commitPolicy: 'per-milestone';
  prPolicy: 'none' | 'on-milestone';
  autoPush: boolean;
  allowedCategories: Milestone[];
  paused: boolean;
  remoteUrl?: string;           // override (tests / mirrors); default https://github.com/<repo>.git
  authorName?: string; authorEmail?: string;
}
export function defaultSyncConfig(): SyncConfig {
  return {
    repo: 'Math-Eray/001', bound: false, localClonePath: join(process.env.MATHLAB_HOME ?? join(homedir(), '.mathlab'), 'github', 'Math-Eray-001'),
    defaultBranch: 'main', researchBranch: 'mathlab/research', allowedBranches: ['mathlab/research'], mode: 'review-before-push', commitPolicy: 'per-milestone',
    prPolicy: 'on-milestone', autoPush: false, allowedCategories: ['lemma', 'theorem', 'subproblem', 'case-classification', 'computation', 'bound', 'counterexample', 'formal', 'algorithm', 'paper-final', 'research-summary'], paused: false,
  };
}

/** GitHub CLI calls (auth, permissions, pull requests). Injectable so tests never touch real GitHub. */
export interface GhClient {
  authStatus(): Promise<{ ok: boolean; login?: string; id?: number; detail: string }>;
  repoAccess(repo: string): Promise<{ ok: boolean; push: boolean; visibility?: string; defaultBranch?: string; detail: string }>;
  upsertPR(o: { repo: string; head: string; base: string; title: string; body: string; cwd: string }): Promise<{ url: string; created: boolean }>;
  listPRs(repo: string, head: string): Promise<Array<{ number: number; url: string; state: string; title: string }>>;
}
export function ghCliClient(): GhClient {
  const gh = async () => { const b = await resolveBinary(['gh'], [...commonBinDirs().map((d) => join(d, 'gh'))]); if (!b) throw new Error('GitHub CLI (gh) not installed'); return b; };
  return {
    async authStatus() {
      try {
        const r = await runProcess(await gh(), ['api', 'user', '--jq', '{login: .login, id: .id}'], { timeoutMs: 20_000 });
        if (r.code !== 0) return { ok: false, detail: 'not signed in — run `gh auth login` in a terminal' };
        const u = JSON.parse(r.stdout) as { login: string; id: number }; return { ok: true, login: u.login, id: u.id, detail: `signed in as ${u.login}` };
      } catch (e) { return { ok: false, detail: (e as Error).message }; }
    },
    async repoAccess(repo) {
      const r = await runProcess(await gh(), ['api', `repos/${repo}`, '--jq', '{push: .permissions.push, visibility: .visibility, def: .default_branch}'], { timeoutMs: 20_000 });
      if (r.code !== 0) return { ok: false, push: false, detail: r.stderr.trim().slice(0, 200) || 'repository not accessible' };
      const j = JSON.parse(r.stdout) as { push: boolean; visibility: string; def: string }; return { ok: true, push: !!j.push, visibility: j.visibility, defaultBranch: j.def, detail: j.push ? 'write access' : 'read-only access' };
    },
    async listPRs(repo, head) {
      const r = await runProcess(await gh(), ['pr', 'list', '--repo', repo, '--head', head, '--state', 'all', '--json', 'number,url,state,title'], { timeoutMs: 30_000 });
      return r.code === 0 ? JSON.parse(r.stdout) : [];
    },
    async upsertPR(o) {
      const open = (await this.listPRs(o.repo, o.head)).find((p) => p.state === 'OPEN');
      if (open) { await runProcess(await gh(), ['pr', 'edit', String(open.number), '--repo', o.repo, '--body', o.body], { cwd: o.cwd, timeoutMs: 30_000 }); return { url: open.url, created: false }; }
      const r = await runProcess(await gh(), ['pr', 'create', '--repo', o.repo, '--head', o.head, '--base', o.base, '--title', o.title, '--body', o.body], { cwd: o.cwd, timeoutMs: 60_000 });
      if (r.code !== 0) throw new Error(`gh pr create failed: ${r.stderr.slice(-300)}`);
      return { url: r.stdout.trim().split('\n').pop()!, created: true };
    },
  };
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sync_jobs (
  id TEXT PRIMARY KEY, research_id TEXT NOT NULL, milestone TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL,
  content_hash TEXT NOT NULL, repo TEXT NOT NULL, branch TEXT NOT NULL, files_json TEXT NOT NULL DEFAULT '[]', diff TEXT, checks_json TEXT,
  commit_sha TEXT, pr_url TEXT, error TEXT, attempts INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE (repo, branch, content_hash));
CREATE INDEX IF NOT EXISTS sync_jobs_status ON sync_jobs(status);
`;
export type JobStatus = 'LOCAL_ONLY' | 'SKIPPED' | 'PENDING' | 'AWAITING_APPROVAL' | 'PUSHED' | 'PR_OPENED' | 'FAILED' | 'CONFLICT' | 'BLOCKED' | 'DUPLICATE';

const COMMIT_TYPE: Record<Milestone, string> = { lemma: 'research', theorem: 'research', subproblem: 'research', 'case-classification': 'research', computation: 'compute', bound: 'research', counterexample: 'research', formal: 'formal', algorithm: 'compute', 'paper-draft': 'paper', 'paper-final': 'paper', 'research-summary': 'docs', memory: 'memory' };

/** Things that must never be committed (keys, tokens, credentials, personal memory, chat logs). */
const SENSITIVE: Array<[string, RegExp]> = [
  ['OpenAI/Anthropic key', /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}/], ['Google API key', /\bAIza[0-9A-Za-z_-]{30,}/], ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}/], ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/], ['OAuth bearer', /\bBearer\s+[A-Za-z0-9._-]{30,}/],
  ['ctxport personal memory', /ctxport:begin|About the user \(migrated by ctxport\)/], ['chat transcript', /"role"\s*:\s*"(?:user|assistant)"\s*,\s*"content"/],
  ['app password field', /email_app_password|MATHLAB_[A-Z_]*KEY\s*=/],
];
const FORBIDDEN_NAMES = /(^|\/)(\.env(\..*)?|auth\.json|credentials\.json|config\.json|id_rsa.*|.*\.pem|.*\.key|\.netrc|cookies.*|.*\.sqlite|.*\.db|history\.jsonl)$/i;

export class GitHubResearchSync {
  private lock: Promise<unknown> = Promise.resolve();
  constructor(private readonly engine: ResearchEngine, private readonly cfg: () => SyncConfig, private readonly gh: GhClient = ghCliClient()) { engine.store.db.exec(SCHEMA); }
  /** One clone, one operation at a time. */
  private serial<T>(fn: () => Promise<T>): Promise<T> { const run = this.lock.then(fn, fn); this.lock = run.catch(() => undefined); return run; }

  private git(args: string[], cwd = this.cfg().localClonePath) { return runProcess('git', args, { cwd, timeoutMs: 180_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }); }
  jobs(limit = 100): Row[] { return this.engine.store.all('SELECT * FROM sync_jobs ORDER BY created_at DESC LIMIT ?', limit); }
  job(id: string): Row | undefined { return this.engine.store.get('SELECT * FROM sync_jobs WHERE id = ?', id); }
  private setJob(id: string, patch: Record<string, unknown>) { const keys = Object.keys(patch); this.engine.store.run(`UPDATE sync_jobs SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...keys.map((k) => patch[k] as never), nowIso(), id); }

  // ─── Binding & status ─────────────────────────────────────────────────────────
  async status(): Promise<Record<string, unknown>> {
    const c = this.cfg();
    const auth = await this.gh.authStatus().catch((e) => ({ ok: false, detail: (e as Error).message }));
    const access = auth.ok ? await this.gh.repoAccess(c.repo).catch((e) => ({ ok: false, push: false, detail: (e as Error).message })) : { ok: false, push: false, detail: 'not signed in' };
    const clone = existsSync(join(c.localClonePath, '.git')) ? (await this.git(['remote', 'get-url', 'origin'])).stdout.trim() : null;
    return { repo: c.repo, bound: c.bound, mode: c.mode, paused: c.paused, researchBranch: c.researchBranch, auth, access, localClone: clone ? { path: c.localClonePath, origin: clone, valid: this.remoteMatches(clone) } : null };
  }
  private remoteMatches(url: string): boolean { const c = this.cfg(); return c.remoteUrl ? url === c.remoteUrl : url.replace(/\.git$/, '').toLowerCase().endsWith(c.repo.toLowerCase()); }
  /** The user confirms the repository; write access is checked before it is bound. */
  async bind(repo: string): Promise<{ ok: boolean; detail: string; visibility?: string }> {
    const auth = await this.gh.authStatus(); if (!auth.ok) return { ok: false, detail: auth.detail };
    const a = await this.gh.repoAccess(repo); if (!a.ok) return { ok: false, detail: a.detail };
    if (!a.push) return { ok: false, detail: `${repo}: you do not have write access` };
    return { ok: true, detail: `bound ${repo} (${a.visibility})`, visibility: a.visibility };
  }

  // ─── Local clone ──────────────────────────────────────────────────────────────
  private async ensureClone(): Promise<void> {
    const c = this.cfg();
    if (existsSync(join(c.localClonePath, '.git'))) {
      const origin = (await this.git(['remote', 'get-url', 'origin'])).stdout.trim();
      if (!this.remoteMatches(origin)) throw new SyncError('BLOCKED', `local clone ${c.localClonePath} points at ${origin}, not ${c.repo}`);
      const f = await this.git(['fetch', '--prune', 'origin']); if (f.code !== 0) throw new SyncError('FAILED', `fetch failed: ${f.stderr.slice(-200)}`, true);
      return;
    }
    mkdirSync(dirname(c.localClonePath), { recursive: true });
    const r = await runProcess('git', ['clone', c.remoteUrl ?? `https://github.com/${c.repo}.git`, c.localClonePath], { timeoutMs: 600_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    if (r.code !== 0) throw new SyncError('FAILED', `clone failed: ${r.stderr.slice(-300)}`, true);
  }
  /** Check out the research branch on top of the remote state; refuse if local and remote diverged. */
  private async checkoutResearchBranch(): Promise<void> {
    const c = this.cfg();
    if (c.researchBranch === c.defaultBranch && !c.allowedBranches.includes(c.defaultBranch)) throw new SyncError('BLOCKED', `writing to the default branch ${c.defaultBranch} is not allowed`);
    if (!c.allowedBranches.includes(c.researchBranch)) throw new SyncError('BLOCKED', `branch ${c.researchBranch} is not in the allowed list`);
    const st = await this.git(['status', '--porcelain']); if (st.stdout.trim()) throw new SyncError('BLOCKED', `the local clone has uncommitted changes; MathLab will not touch them:\n${st.stdout.slice(0, 400)}`);
    const remoteHas = (await this.git(['rev-parse', '--verify', '--quiet', `origin/${c.researchBranch}`])).code === 0;
    const localHas = (await this.git(['rev-parse', '--verify', '--quiet', `refs/heads/${c.researchBranch}`])).code === 0;
    if (!localHas) { const r = await this.git(['checkout', '-q', '-b', c.researchBranch, remoteHas ? `origin/${c.researchBranch}` : `origin/${c.defaultBranch}`]); if (r.code !== 0) throw new SyncError('FAILED', r.stderr); return; }
    await this.git(['checkout', '-q', c.researchBranch]);
    if (remoteHas) {
      const ff = await this.git(['merge', '--ff-only', `origin/${c.researchBranch}`]);
      if (ff.code !== 0) throw new SyncError('CONFLICT', `local ${c.researchBranch} and origin/${c.researchBranch} diverged — resolve in ${c.localClonePath}; MathLab never force-pushes or auto-merges`);
    }
  }

  // ─── Milestones → jobs ────────────────────────────────────────────────────────
  /** Deterministic: only state-machine events backed by recorded evidence create milestones (never model claims). */
  milestonesForEvent(e: { researchId: string; type: string; payload: any }): Array<{ milestone: Milestone; title: string }> {
    const p = e.payload ?? {};
    if (e.type === 'lean.result' && p.ok) return [{ milestone: 'formal', title: 'Lean kernel check passed for the locked statement' }];
    if (e.type === 'state.transition' && p.to === 'REFUTED') return [{ milestone: 'counterexample', title: 'Counterexample confirmed (computation + referee)' }];
    if (e.type === 'manuscript.frozen') return [{ milestone: 'paper-draft', title: `Manuscript v${p.version} frozen (DRAFT)` }];
    if (e.type === 'final.decision' && (p.passedPolicy || p.allPass)) return [{ milestone: 'paper-final', title: 'Paper passed the configured final review' }];
    if (e.type === 'state.transition' && (p.to === 'COMPLETED' || p.to === 'PARTIAL_RESULT')) return [{ milestone: 'research-summary', title: p.to === 'COMPLETED' ? 'Research completed' : 'Partial results recorded (PARTIAL)' }];
    return [];
  }
  async enqueue(researchId: string, milestone: Milestone, title: string): Promise<{ id: string; status: JobStatus }> {
    const c = this.cfg();
    const status: JobStatus = c.mode === 'local-only' || !c.bound ? 'LOCAL_ONLY' : !c.allowedCategories.includes(milestone) ? 'SKIPPED' : 'PENDING';
    const contentHash = sha256(canonicalJson({ researchId, milestone, state: this.engine.research(researchId).updated_at, ledger: this.evidenceDigest(researchId) }));
    const dup = this.engine.store.get<Row>('SELECT id, status FROM sync_jobs WHERE repo = ? AND branch = ? AND content_hash = ?', c.repo, c.researchBranch, contentHash);
    if (dup) return { id: String(dup.id), status: 'DUPLICATE' };
    const id = newId('sync'); const ts = nowIso();
    this.engine.store.insert('sync_jobs', { id, research_id: researchId, milestone, title, status, content_hash: contentHash, repo: c.repo, branch: c.researchBranch, created_at: ts, updated_at: ts, error: status === 'SKIPPED' ? `category ${milestone} is not authorised for sync` : status === 'LOCAL_ONLY' ? (c.bound ? 'local-only mode' : 'no repository bound yet') : null });
    this.engine.event(researchId, 'github.milestone', { job: id, milestone, status });
    if (status === 'PENDING' && !c.paused && (c.mode === 'auto-milestone' || c.mode === 'auto-pr' || c.mode === 'review-before-push')) await this.process(id).catch(() => undefined);
    return { id, status: (this.job(id)?.status as JobStatus) ?? status };
  }
  private evidenceDigest(researchId: string): string {
    try { const l = evidenceLabels(this.engine, researchId); return sha256(JSON.stringify({ main: l.main.labels.map((x) => x.label), lemmas: l.lemmas.map((x) => [x.statement, x.labels.map((y) => y.label)]) })); } catch { return ''; }
  }

  // ─── Prepare, check, commit, push ─────────────────────────────────────────────
  process(jobId: string): Promise<Row> { return this.serial(() => this.processNow(jobId)); }
  private async processNow(jobId: string): Promise<Row> {
    const j = this.job(jobId); if (!j) throw new Error(`unknown sync job ${jobId}`);
    const c = this.cfg();
    if (c.paused) return j;
    if (!['PENDING', 'FAILED'].includes(String(j.status))) return j;
    this.setJob(jobId, { attempts: Number(j.attempts) + 1, error: null });
    try {
      await this.ensureClone();
      await this.checkoutResearchBranch();
      const plan = await this.prepareFiles(String(j.research_id), j.milestone as Milestone);
      const checks = await this.preCommitChecks(plan, j.milestone as Milestone, String(j.research_id));
      if (checks.problems.length) { this.setJob(jobId, { status: 'BLOCKED', checks_json: JSON.stringify(checks), error: checks.problems.join('; ') }); await this.git(['checkout', '-q', '--', '.']); await this.cleanUntracked(plan.paths); return this.job(jobId)!; }
      const add = await this.git(['add', '--', ...plan.paths]); if (add.code !== 0) throw new SyncError('FAILED', add.stderr);
      const staged = (await this.git(['diff', '--cached', '--name-only'])).stdout.split('\n').filter(Boolean);
      const outside = staged.filter((f) => !plan.paths.some((p) => f === p || f.startsWith(`${p}/`)));
      if (outside.length) { await this.git(['reset', '-q']); throw new SyncError('BLOCKED', `refusing to commit files outside the whitelist: ${outside.join(', ')}`); }
      if (!staged.length) { this.setJob(jobId, { status: 'DUPLICATE', error: 'no changes compared with the research branch' }); return this.job(jobId)!; }
      const diff = (await this.git(['diff', '--cached', '--stat'])).stdout + '\n' + (await this.git(['diff', '--cached', '--', 'README.md'])).stdout.slice(0, 20_000);
      const author = await this.author();
      const msg = `${COMMIT_TYPE[j.milestone as Milestone]}(${plan.projectId}): ${String(j.title).replace(/\n/g, ' ').slice(0, 72)}\n\nMathLab study ${j.research_id}; milestone ${j.milestone}.\nEvidence: ${plan.evidenceSummary}`;
      const cm = await this.git(['-c', `user.name=${author.name}`, '-c', `user.email=${author.email}`, 'commit', '-q', '-m', msg]);
      if (cm.code !== 0) throw new SyncError('FAILED', cm.stderr);
      const sha = (await this.git(['rev-parse', 'HEAD'])).stdout.trim();
      this.setJob(jobId, { status: 'AWAITING_APPROVAL', commit_sha: sha, files_json: JSON.stringify(staged), diff, checks_json: JSON.stringify(checks) });
      this.engine.event(String(j.research_id), 'github.committed', { job: jobId, sha, files: staged.length });
      if (c.mode === 'auto-milestone' || c.mode === 'auto-pr') return this.pushNow(jobId);
      return this.job(jobId)!;
    } catch (e) {
      const se = e instanceof SyncError ? e : new SyncError('FAILED', (e as Error).message, true);
      this.setJob(jobId, { status: se.status, error: se.message.slice(0, 2000) });
      return this.job(jobId)!;
    }
  }
  /** User approval (Review Before Push) or automatic push for authorised modes. Never force. */
  push(jobId: string): Promise<Row> { return this.serial(() => this.pushNow(jobId)); }
  private async pushNow(jobId: string): Promise<Row> {
    const j = this.job(jobId); if (!j) throw new Error(`unknown sync job ${jobId}`);
    const c = this.cfg();
    if (String(j.status) !== 'AWAITING_APPROVAL') return j;
    if (!c.allowedBranches.includes(c.researchBranch) || (c.researchBranch === c.defaultBranch && !c.allowedBranches.includes(c.defaultBranch))) { this.setJob(jobId, { status: 'BLOCKED', error: 'push target not allowed' }); return this.job(jobId)!; }
    const p = await this.git(['push', 'origin', `refs/heads/${c.researchBranch}:refs/heads/${c.researchBranch}`]);
    if (p.code !== 0) {
      const conflict = /non-fast-forward|fetch first|rejected/i.test(p.stderr);
      this.setJob(jobId, { status: conflict ? 'CONFLICT' : 'FAILED', error: conflict ? 'remote branch moved; resolve the divergence in the local clone (MathLab never force-pushes)' : `push failed: ${p.stderr.slice(-300)}` });
      return this.job(jobId)!;
    }
    this.setJob(jobId, { status: 'PUSHED' });
    this.engine.event(String(j.research_id), 'github.pushed', { job: jobId, branch: c.researchBranch, sha: j.commit_sha });
    if (c.prPolicy === 'on-milestone' && (c.mode === 'auto-pr' || c.mode === 'review-before-push')) {
      try {
        const pr = await this.gh.upsertPR({ repo: c.repo, head: c.researchBranch, base: c.defaultBranch, title: `MathLab research updates (${c.researchBranch})`, body: this.prBody(), cwd: c.localClonePath });
        this.setJob(jobId, { status: 'PR_OPENED', pr_url: pr.url });
      } catch (e) { this.setJob(jobId, { error: `pushed; PR not opened: ${(e as Error).message}` }); }
    }
    return this.job(jobId)!;
  }
  private prBody(): string {
    const rows = this.engine.store.all<Row>("SELECT milestone, title, commit_sha FROM sync_jobs WHERE branch = ? AND status IN ('PUSHED','PR_OPENED') ORDER BY created_at", this.cfg().researchBranch);
    return ['Research milestones archived by MathLab Studio. Each commit corresponds to one verified milestone; partial results are labelled PARTIAL/DRAFT and the original conjectures keep their OPEN status unless proved.', '', ...rows.map((r) => `- ${r.milestone}: ${r.title} (${String(r.commit_sha ?? '').slice(0, 7)})`)].join('\n');
  }
  async retryFailed(): Promise<number> { let n = 0; for (const j of this.engine.store.all<Row>("SELECT id FROM sync_jobs WHERE status = 'FAILED' AND attempts < 5")) { await this.process(String(j.id)); n++; } return n; }
  discard(jobId: string): void { this.setJob(jobId, { status: 'SKIPPED', error: 'discarded by user' }); }
  async commitHistory(limit = 30): Promise<Array<{ sha: string; subject: string; date: string }>> {
    const c = this.cfg(); if (!existsSync(join(c.localClonePath, '.git'))) return [];
    const r = await this.git(['log', `-${limit}`, '--format=%H%x09%cI%x09%s', c.researchBranch]);
    return r.code ? [] : r.stdout.split('\n').filter(Boolean).map((l) => { const [sha, date, subject] = l.split('\t'); return { sha: sha!, date: date!, subject: subject! }; });
  }
  async pullRequests() { const c = this.cfg(); return this.gh.listPRs(c.repo, c.researchBranch).catch(() => []); }

  private async author(): Promise<{ name: string; email: string }> {
    const c = this.cfg(); if (c.authorName && c.authorEmail) return { name: c.authorName, email: c.authorEmail };
    const a = await this.gh.authStatus(); if (a.ok && a.login && a.id) return { name: a.login, email: `${a.id}+${a.login}@users.noreply.github.com` };
    throw new SyncError('BLOCKED', 'no commit identity: sign in with gh or set an author in GitHub settings');
  }
  private async cleanUntracked(paths: string[]): Promise<void> { for (const p of paths) await this.git(['clean', '-fdq', '--', p]); }

  /** Map a study onto the repository's conventions (results/oeis-<id>/ for an OEIS problem) and write the files. */
  async prepareFiles(researchId: string, milestone: Milestone): Promise<{ projectId: string; paths: string[]; facts: ProjectFacts; evidenceSummary: string; before: string; after: string; leanSources: string[] }> {
    const c = this.cfg(); const repo = c.localClonePath;
    const r = this.engine.research(researchId);
    // A study continued from a repository project writes back into that same project (its directory and README section).
    const link = recoveryLink(this.engine.store, researchId);
    const oeis = /\bA\d{6}\b/.exec(`${r.title} ${r.statement}`)?.[0];
    const projectId = link ? String(link.project_id) : oeis ?? (r.title.replace(/\[[^\]]*\]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || researchId);
    const projectDir = link?.project_dir ? String(link.project_dir) : link ? `results/${String(link.anchor)}` : oeis ? `results/oeis-${oeis.toLowerCase()}` : `results/mathlab-${projectId}`;
    const sub = `${projectDir}/mathlab-${researchId.replace(/^res_/, '').slice(0, 10)}`;
    const partial = !['COMPLETED', 'REFUTED'].includes(r.state);
    const pkg = await exportPackage(this.engine, researchId, { partial, reason: `GitHub sync (${milestone})` });
    const dest = join(repo, sub); rmSync(dest, { recursive: true, force: true }); mkdirSync(dest, { recursive: true });
    const from = (f: string) => join(pkg.dir, f);
    const copy = (f: string, to: string) => { if (existsSync(from(f))) { mkdirSync(dirname(join(dest, to)), { recursive: true }); cpSync(from(f), join(dest, to)); } };
    copy('research-summary.md', 'RESEARCH_SUMMARY.md'); copy('limitations.md', 'LIMITATIONS.md'); copy('ai-usage-disclosure.md', 'AI_USAGE_DISCLOSURE.md');
    copy('paper.tex', 'paper/main.tex'); copy('references.bib', 'paper/references.bib'); copy('paper.pdf', 'paper/paper-en.pdf');
    for (const f of ['proof.lean', 'lean-toolchain', 'lakefile.toml']) copy(f, `formalization/${f}`);
    for (const f of ['formal-verification.json', 'verification-certificate.json', 'evidence-ledger.json', 'theorem-statements.json']) copy(f, `certificates/${f}`);
    if (existsSync(from('experiments'))) cpSync(from('experiments'), join(dest, 'experiments'), { recursive: true });
    if (existsSync(from('novelty-report.json'))) writeFileSync(join(dest, 'NOVELTY_REPORT.md'), noveltyMd(JSON.parse(readFileSync(from('novelty-report.json'), 'utf8'))));
    const labels = evidenceLabels(this.engine, researchId);
    writeFileSync(join(dest, 'PROOF.md'), proofMd(this.engine, researchId, labels));
    // Lean sources present in the repository (for theorem-name validation).
    const leanSources = walkFiles(repo).filter((f) => f.endsWith('.lean') && !f.includes(`${sep}.lake${sep}`)).map((f) => readFileSync(f, 'utf8'));
    const facts = projectFacts(this.engine, researchId, projectId, sub, repo, labels, partial || milestone === 'paper-draft');
    if (link) facts.anchor = String(link.anchor);
    writeFileSync(join(dest, 'README.md'), projectReadme(facts));
    const files = walkFiles(dest).map((f) => relative(repo, f)).sort();
    writeFileSync(join(dest, 'manifest.json'), JSON.stringify({ researchId, milestone, generatedAt: nowIso(), files: Object.fromEntries(files.map((f) => [f, sha256(readFileSync(join(repo, f)))])) }, null, 2));
    const before = existsSync(join(repo, 'README.md')) ? readFileSync(join(repo, 'README.md'), 'utf8') : '# Mathematical Research\n\n## Overview\n\n| Project | Conjecture | Status |\n|---|---|---|\n';
    const upd = updateReadme(before, facts);
    writeFileSync(join(repo, 'README.md'), upd.text);
    const evidenceSummary = `${labels.main.labels.map((l) => l.label).join(', ') || 'UNVERIFIED'}; ${labels.lemmas.length} lemma(s) labelled`;
    return { projectId, paths: [sub, 'README.md'], facts, evidenceSummary, before, after: upd.text, leanSources: [...leanSources, existsSync(join(dest, 'formalization/proof.lean')) ? readFileSync(join(dest, 'formalization/proof.lean'), 'utf8') : ''] };
  }

  private async preCommitChecks(plan: Awaited<ReturnType<GitHubResearchSync['prepareFiles']>>, milestone: Milestone, researchId: string): Promise<{ problems: string[]; passed: string[] }> {
    const repo = this.cfg().localClonePath; const problems: string[] = []; const passed: string[] = [];
    // 1) git status: only whitelisted paths changed.
    const st = (await this.git(['status', '--porcelain', '--untracked-files=all'])).stdout.split('\n').filter(Boolean).map((l) => l.slice(3).replace(/^"|"$/g, ''));
    const stray = st.filter((f) => !plan.paths.some((p) => f === p || f.startsWith(`${p}/`)));
    if (stray.length) problems.push(`unexpected changes outside the whitelist: ${stray.slice(0, 5).join(', ')}`); else passed.push('git status / path whitelist');
    // 2) evidence: milestone must be backed by recorded evidence.
    const labels = evidenceLabels(this.engine, researchId).main.labels.map((l) => l.label);
    const need: Partial<Record<Milestone, (l: string[]) => boolean>> = { formal: (l) => l.includes('FORMALLY_VERIFIED'), counterexample: (l) => l.includes('REFUTED'), 'paper-final': (l) => l.some((x) => ['FORMALLY_VERIFIED', 'AI_REVIEWED', 'HUMAN_REVIEWED', 'EXACTLY_COMPUTED'].includes(x)) };
    if (need[milestone] && !need[milestone]!(labels)) problems.push(`milestone ${milestone} is not backed by the recorded evidence (${labels.join(', ') || 'none'})`); else passed.push('evidence check');
    // 3) sensitive data scan of everything that would be committed.
    for (const p of plan.paths) for (const f of existsSync(join(repo, p)) && statSync(join(repo, p)).isDirectory() ? walkFiles(join(repo, p)) : [join(repo, p)]) {
      const rel = relative(repo, f);
      if (FORBIDDEN_NAMES.test(rel)) { problems.push(`forbidden file: ${rel}`); continue; }
      if (statSync(f).size > 25_000_000) { problems.push(`file too large: ${rel}`); continue; }
      const text = readFileSync(f).toString('utf8');
      for (const [name, re] of SENSITIVE) if (re.test(text)) problems.push(`${name} found in ${rel}`);
    }
    if (!problems.some((p) => / found in |forbidden file|too large/.test(p))) passed.push('sensitive data scan');
    // 4) README consistency and links.
    const rc = validateReadme(plan.before, plan.after, plan.facts, repo, { leanSources: plan.leanSources });
    if (!rc.ok) problems.push(...rc.problems.map((x) => `README: ${x}`)); else passed.push('README consistency');
    // 5) file integrity against the manifest we wrote.
    const sub = plan.paths[0]!; const man = JSON.parse(readFileSync(join(repo, sub, 'manifest.json'), 'utf8')) as { files: Record<string, string> };
    const bad = Object.entries(man.files).filter(([f, h]) => !existsSync(join(repo, f)) || sha256(readFileSync(join(repo, f))) !== h);
    if (bad.length) problems.push(`integrity: ${bad.map(([f]) => f).join(', ')}`); else passed.push('file integrity');
    return { problems, passed };
  }
}

export class SyncError extends Error { constructor(readonly status: JobStatus, message: string, readonly retryable = false) { super(message); } }

function walkFiles(d: string): string[] { return existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === '.git' ? [] : e.isDirectory() ? walkFiles(join(d, e.name)) : [join(d, e.name)])) : []; }

function markFor(labels: string[]): StatusMark { return labels.includes('FORMALLY_VERIFIED') || labels.includes('REFUTED') ? '✅' : labels.includes('EXACTLY_COMPUTED') ? '🔢' : labels.includes('AI_REVIEWED') || labels.includes('HUMAN_REVIEWED') || labels.includes('PARTIAL_RESULT') ? '🟨' : '⬜'; }

function projectFacts(engine: ResearchEngine, id: string, projectId: string, sub: string, repo: string, labels: ReturnType<typeof evidenceLabels>, draft: boolean): ProjectFacts {
  const r = engine.research(id); const main = labels.main.labels.map((l) => l.label);
  const mainStatus: ProjectFacts['mainStatus'] = main.includes('REFUTED') ? 'REFUTED' : main.includes('FORMALLY_VERIFIED') && !main.includes('PARTIAL_RESULT') ? 'PROVED' : labels.lemmas.some((l) => l.labels.some((x) => ['FORMALLY_VERIFIED', 'EXACTLY_COMPUTED', 'AI_REVIEWED'].includes(x.label))) || main.includes('PARTIAL_RESULT') ? 'PARTIAL' : 'OPEN';
  const results = [
    ...(main.length && !main.includes('UNVERIFIED') ? [{ statement: labels.main.statement.slice(0, 300), mark: markFor(main), label: main.join(', '), theorem: main.includes('FORMALLY_VERIFIED') ? 'mathlab_main' : undefined, evidence: main.includes('FORMALLY_VERIFIED') ? 'FORMALLY_VERIFIED' : main.includes('EXACTLY_COMPUTED') ? 'EXACT' : main.includes('REFUTED') ? 'REFUTED' : main.join(',') }] : []),
    ...labels.lemmas.filter((l) => l.labels.length && !l.labels.some((x) => x.label === 'UNVERIFIED')).map((l) => { const ls = l.labels.map((x) => x.label); return { statement: l.statement.slice(0, 300), mark: markFor(ls), label: ls.join(', '), evidence: ls.includes('FORMALLY_VERIFIED') ? 'FORMALLY_VERIFIED' : ls.includes('EXACTLY_COMPUTED') ? 'EXACT' : ls.join(',') }; }),
  ];
  const open = engine.store.all<{ label: string; statement: string }>("SELECT label, statement FROM hg_nodes WHERE research_id = ? AND status IN ('OPEN','NEEDS_REVERIFICATION') AND kind IN ('Conjecture','Lemma','MathematicalStatement') LIMIT 8", id).map((n) => `${n.label}: ${n.statement.slice(0, 160)}`);
  const files = [['README', `${sub}/README.md`], ['Proof', `${sub}/PROOF.md`], ['Limitations', `${sub}/LIMITATIONS.md`], ['Paper (PDF)', `${sub}/paper/paper-en.pdf`], ['Lean', `${sub}/formalization/proof.lean`], ['Certificates', `${sub}/certificates/verification-certificate.json`]]
    .filter(([, p]) => existsSync(join(repo, p!))).map(([label, path]) => ({ label: label!, path: path! }));
  return {
    projectId, anchor: projectId.toLowerCase(), title: `${projectId}${/A\d{6}/.test(projectId) ? ` — ${r.title.replace(/\[[^\]]*\]\s*/g, '')}` : ''}`, conjecture: r.statement.replace(/\s+/g, ' ').slice(0, 200),
    mainStatus, mainStatusText: mainStatus === 'PROVED' ? 'proved (Lean)' : mainStatus === 'REFUTED' ? 'refuted by a verified counterexample' : mainStatus === 'PARTIAL' ? 'partial results; full conjecture open' : 'open',
    results, open, files, reproduce: existsSync(join(repo, sub, 'formalization/proof.lean')) ? [`cd ${sub}/formalization && lake env lean proof.lean`] : [],
    references: engine.store.all<{ title: string; doi: string | null; arxiv_id: string | null }>("SELECT title, doi, arxiv_id FROM literature WHERE research_id = ? AND verification = 'VERIFIED' LIMIT 8", id).map((l) => `${l.title}${l.doi ? ` (doi:${l.doi})` : l.arxiv_id ? ` (arXiv:${l.arxiv_id})` : ''}`),
    updated: new Date().toISOString().slice(0, 10), researchId: id, draft,
  };
}
function projectReadme(f: ProjectFacts): string {
  return [`# ${f.title}`, '', `**Original conjecture.** ${f.conjecture}`, '', `**Current status.** ${f.mainStatus} — ${f.mainStatusText}${f.draft ? ' (DRAFT/PARTIAL: not a proof of the full conjecture)' : ''}.`, '',
    '## Results', '', '| Result | Evidence |', '|---|---|', ...f.results.map((r) => `| ${r.statement.replace(/\|/g, '\\|').replace(/\n/g, ' ')} | ${r.mark} ${r.label} |`), '',
    '## Open problems', '', ...(f.open.length ? f.open.map((o) => `- ${o}`) : ['- none recorded']), '',
    '## Files', '', ...f.files.map((x) => `- [${x.label}](${x.path.split('/').slice(3).join('/') || x.path})`), '',
    '## Reproduce', '', '```sh', ...(f.reproduce.length ? f.reproduce : ['# no formal proof in this package']), '```', '',
    `## Authors and contributions`, '', 'Prepared with MathLab Studio for the repository owner; see AI_USAGE_DISCLOSURE.md. Cite other researchers\' work as listed in References.', '',
    '## References', '', ...(f.references.length ? f.references.map((r) => `- ${r}`) : ['- see the main paper']), '', `_Last meaningful update: ${f.updated}_`, ''].join('\n');
}
function proofMd(engine: ResearchEngine, id: string, labels: ReturnType<typeof evidenceLabels>): string {
  const w = engine.working(id);
  const c = w.selectedCandidate ? engine.store.get<{ json: string }>('SELECT json FROM candidates WHERE id = ?', w.selectedCandidate) : undefined;
  const cand = c ? JSON.parse(c.json) as { proofLatex?: string; knownLimitations?: string[] } : {};
  return ['# Proof', '', `Evidence for the main statement: ${labels.main.labels.map((l) => `${l.label} — ${l.meaning}`).join('; ') || 'UNVERIFIED'}.`, '',
    '> Status labels are produced from MathLab\'s evidence ledger. A reviewed proof is not a machine-checked proof unless marked FORMALLY_VERIFIED.', '',
    cand.proofLatex ?? '_No accepted natural-language proof recorded._', '', ...(cand.knownLimitations?.length ? ['## Known limitations', '', ...cand.knownLimitations.map((l) => `- ${l}`)] : [])].join('\n');
}
function noveltyMd(n: { theorems?: Array<{ claimId: string; classification: string; equivalenceAnalysis?: string }>; limitations?: string[]; disclaimer?: string }): string {
  return ['# Novelty report', '', ...(n.theorems ?? []).map((t) => `- **${t.claimId}**: ${t.classification}${t.equivalenceAnalysis ? ` — ${t.equivalenceAnalysis}` : ''}`), '', ...(n.limitations ?? []).map((l) => `- limitation: ${l}`), '', n.disclaimer ?? 'A novelty audit covers only the searches it lists.'].join('\n');
}

/** Deterministic milestone detection wired to engine events and experience distillation. */
export function attachMilestones(engine: ResearchEngine, sync: GitHubResearchSync): { onDistilled: (r: { researchId: string; created: string[] }) => void } {
  engine.on('event', (e: { researchId: string; type: string; payload: unknown }) => {
    for (const m of sync.milestonesForEvent(e)) void sync.enqueue(e.researchId, m.milestone, m.title).catch(() => undefined);
  });
  return {
    onDistilled(r) {
      // New trusted theorem/lemma entries (FORMALLY_VERIFIED / EXACT_COMPUTATION / SOURCE_BACKED) are milestones.
      const rows = r.created.length ? engine.store.all<{ category: string; verification: string; title: string }>(`SELECT category, verification, title FROM experiences WHERE id IN (${r.created.map(() => '?').join(',')})`, ...r.created) : [];
      const trusted = rows.filter((x) => ['theorem', 'lemma'].includes(x.category) && ['FORMALLY_VERIFIED', 'EXACT_COMPUTATION', 'SOURCE_BACKED'].includes(x.verification));
      if (trusted.length) void sync.enqueue(r.researchId, trusted.some((x) => x.category === 'theorem') ? 'theorem' : 'lemma', `${trusted.length} verified result(s): ${trusted[0]!.title.slice(0, 60)}`).catch(() => undefined);
    },
  };
}
