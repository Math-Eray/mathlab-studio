/**
 * GitHub Research Sync against temporary local git repositories (a bare "remote" + clones). Never touches GitHub:
 * the gh client is a fake, the remote is a file path.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, defaultRouter, mockSlots } from './testkit.ts';
import { GitHubResearchSync, defaultSyncConfig, type GhClient, type SyncConfig } from '../src/github/sync.ts';
import { updateReadme, validateReadme, type ProjectFacts } from '../src/github/readme.ts';
import { runProcess } from '../src/util/system.ts';

const README = `# Research repo — conjectures

## Overview

| Project | Conjecture | Status |
|---|---|---|
| [A000001](#a000001) | $f(n) = 1$ | 🟨 Partial |
| [A063880](#a063880) | $\\sigma(n) = 2 u(n)$ implies $n \\equiv 108$ | 🟨 Small cases proved; full conjecture open |

---

<a id="a000001"></a>
## OEIS A000001 — hand-written section

Collaborator notes that MathLab must never change.

---

<a id="a063880"></a>
## OEIS A063880 — existing section

| Result | Status |
|---|---|
| Hand-written result (\`existing_thm\`, Lean) | ✅ |
`;

async function git(cwd: string, ...args: string[]) { const r = await runProcess('git', args, { cwd, timeoutMs: 60_000 }); if (r.code !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`); return r.stdout.trim(); }

async function remoteRepo(home: string) {
  const bare = join(home, 'remote.git'); const seed = join(home, 'seed');
  await runProcess('git', ['init', '-q', '--bare', '-b', 'main', bare]);
  await runProcess('git', ['clone', '-q', bare, seed]);
  writeFileSync(join(seed, 'README.md'), README);
  mkdirSync(join(seed, 'MathProof'), { recursive: true }); writeFileSync(join(seed, 'MathProof', 'A063880.lean'), 'theorem existing_thm : True := trivial\n');
  mkdirSync(join(seed, 'results', 'oeis-a063880', 'paper'), { recursive: true }); writeFileSync(join(seed, 'results', 'oeis-a063880', 'paper', 'notes.md'), 'existing paper notes\n');
  await git(seed, 'add', '-A'); await git(seed, '-c', 'user.name=Owner', '-c', 'user.email=owner@example.com', 'commit', '-q', '-m', 'initial'); await git(seed, 'push', '-q', 'origin', 'HEAD:main');
  return { bare, seed };
}

function fakeGh(o: { auth?: boolean; push?: boolean } = {}): GhClient & { prs: Array<{ head: string; base: string }> } {
  const prs: Array<{ head: string; base: string }> = [];
  return {
    prs,
    async authStatus() { return o.auth === false ? { ok: false, detail: 'not signed in — run `gh auth login`' } : { ok: true, login: 'tester', id: 42, detail: 'signed in as tester' }; },
    async repoAccess() { return { ok: true, push: o.push !== false, visibility: 'public', defaultBranch: 'main', detail: o.push === false ? 'read-only access' : 'write access' }; },
    async listPRs() { return prs.map((p, i) => ({ number: i + 1, url: `https://example.invalid/pr/${i + 1}`, state: 'OPEN', title: 'x' })); },
    async upsertPR(p) { if (!prs.length) prs.push({ head: p.head, base: p.base }); return { url: 'https://example.invalid/pr/1', created: prs.length === 1 }; },
  };
}

async function completedStudy() {
  const env = setup(defaultRouter);
  const id = env.engine.create({ title: 'OEIS A063880 small cores', statement: 'Prove that for every integer $n \\ge 1$, $\\sum_{k=1}^{n} (2k-1) = n^2$ (A063880 test fixture).' }, { slots: mockSlots(), mode: 'exploratory' });
  expect(await env.engine.run(id)).toBe('WAITING_FOR_HUMAN');
  await env.engine.humanAction(id, { type: 'approve' });
  expect(await env.engine.run(id)).toBe('COMPLETED');
  const { bare, seed } = await remoteRepo(env.home);
  const clone = join(env.home, 'clone');
  let cfg: SyncConfig = { ...defaultSyncConfig(), repo: 'Math-Eray/001', bound: true, localClonePath: clone, remoteUrl: bare, mode: 'review-before-push' };
  const gh = fakeGh();
  const sync = new GitHubResearchSync(env.engine, () => cfg, gh);
  return { ...env, id, bare, seed, clone, sync, gh, setCfg: (p: Partial<SyncConfig>) => { cfg = { ...cfg, ...p }; } };
}

describe('GitHub research sync (temporary local repositories)', () => {
  it('commits a milestone locally on the research branch, only whitelisted files, README outside the block untouched', async () => {
    const t = await completedStudy();
    const job = await t.sync.enqueue(t.id, 'research-summary', 'Research completed');
    const row = t.sync.job(job.id)!;
    expect(row.status, String(row.error)).toBe('AWAITING_APPROVAL');
    expect(await git(t.clone, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('mathlab/research');
    // Author is the gh user's noreply identity; message follows the convention.
    expect(await git(t.clone, 'log', '-1', '--format=%an <%ae>|%s')).toBe('tester <42+tester@users.noreply.github.com>|docs(A063880): Research completed');
    const files = (await git(t.clone, 'show', '--name-only', '--format=', 'HEAD')).split('\n');
    expect(files.every((f) => f === 'README.md' || /^results\/oeis-a063880\/mathlab-[^/]+\//.test(f))).toBe(true);
    expect(files.some((f) => f.endsWith('/RESEARCH_SUMMARY.md'))).toBe(true);
    expect(files.some((f) => f.endsWith('/manifest.json'))).toBe(true);
    // Reused the existing results/oeis-a063880/ directory (no duplicate project dir) and kept its files.
    expect(existsSync(join(t.clone, 'results', 'oeis-a063880', 'paper', 'notes.md'))).toBe(true);
    const readme = readFileSync(join(t.clone, 'README.md'), 'utf8');
    expect(readme).toContain('Collaborator notes that MathLab must never change.');
    expect(readme).toContain('| Hand-written result (`existing_thm`, Lean) | ✅ |');
    expect(readme.split('<!-- mathlab:begin A063880 -->')).toHaveLength(2);
    expect(readme.indexOf('<!-- mathlab:begin A063880 -->')).toBeGreaterThan(readme.indexOf('<a id="a063880"></a>'));
    expect(readme).toContain('| [A063880](#a063880) | $\\sigma(n) = 2 u(n)$ implies $n \\equiv 108$ | 🟨 Small cases proved; full conjecture open |');
    // Nothing reached the remote yet (Review Before Push).
    expect((await runProcess('git', ['ls-remote', '--heads', t.bare, 'mathlab/research'])).stdout.trim()).toBe('');
  }, 120_000);

  it('approval pushes to the research branch (never main), opens one PR; a repeat is a duplicate', async () => {
    const t = await completedStudy();
    const job = await t.sync.enqueue(t.id, 'research-summary', 'Research completed');
    const mainBefore = (await runProcess('git', ['ls-remote', t.bare, 'refs/heads/main'])).stdout;
    const pushed = await t.sync.push(job.id);
    expect(pushed.status).toBe('PR_OPENED');
    expect(t.gh.prs).toEqual([{ head: 'mathlab/research', base: 'main' }]);
    expect((await runProcess('git', ['ls-remote', t.bare, 'refs/heads/main'])).stdout).toBe(mainBefore);
    expect((await runProcess('git', ['ls-remote', '--heads', t.bare, 'mathlab/research'])).stdout).toContain(String(pushed.commit_sha));
    expect((await t.sync.enqueue(t.id, 'research-summary', 'again')).status).toBe('DUPLICATE');
    expect((await t.sync.commitHistory()).length).toBeGreaterThan(1);
  }, 120_000);

  it('a collaborator push makes the next push a CONFLICT — no force push, nothing overwritten', async () => {
    const t = await completedStudy();
    const first = await t.sync.enqueue(t.id, 'research-summary', 'Research completed'); await t.sync.push(first.id);
    const second = await t.sync.enqueue(t.id, 'computation', 'Exact search result');
    expect(t.sync.job(second.id)!.status).toBe('AWAITING_APPROVAL');
    // A collaborator pushes to the research branch in the meantime.
    const other = join(t.home, 'other'); await runProcess('git', ['clone', '-q', '-b', 'mathlab/research', t.bare, other]);
    writeFileSync(join(other, 'COLLAB.md'), 'collaborator work\n'); await git(other, 'add', 'COLLAB.md'); await git(other, '-c', 'user.name=C', '-c', 'user.email=c@example.com', 'commit', '-q', '-m', 'collab'); await git(other, 'push', '-q', 'origin', 'mathlab/research');
    const collabSha = await git(other, 'rev-parse', 'HEAD');
    const r = await t.sync.push(second.id);
    expect(r.status).toBe('CONFLICT');
    expect((await runProcess('git', ['ls-remote', t.bare, 'refs/heads/mathlab/research'])).stdout).toContain(collabSha);
  }, 120_000);

  it('gh not signed in or no write access: binding is refused; no commit identity blocks the job', async () => {
    const t = await completedStudy();
    const noAuth = new GitHubResearchSync(t.engine, () => ({ ...defaultSyncConfig(), localClonePath: t.clone, remoteUrl: t.bare, bound: true }), fakeGh({ auth: false }));
    expect((await noAuth.bind('Math-Eray/001')).ok).toBe(false);
    expect(((await noAuth.status()) as any).auth.ok).toBe(false);
    const j = await noAuth.enqueue(t.id, 'research-summary', 'x');
    expect(noAuth.job(j.id)!.status).toBe('BLOCKED');
    expect(String(noAuth.job(j.id)!.error)).toMatch(/commit identity/);
    const readOnly = new GitHubResearchSync(t.engine, () => defaultSyncConfig(), fakeGh({ push: false }));
    const b = await readOnly.bind('Math-Eray/001');
    expect(b.ok).toBe(false); expect(b.detail).toMatch(/write access/);
  }, 120_000);

  it('unbound or local-only never writes; the default branch is refused as a target', async () => {
    const t = await completedStudy();
    t.setCfg({ bound: false });
    expect((await t.sync.enqueue(t.id, 'research-summary', 'x')).status).toBe('LOCAL_ONLY');
    expect(existsSync(t.clone)).toBe(false);
    t.setCfg({ bound: true, researchBranch: 'main', allowedBranches: ['mathlab/research'] });
    const j = await t.sync.enqueue(t.id, 'computation', 'y');
    expect(t.sync.job(j.id)!.status).toBe('BLOCKED');
    expect((await runProcess('git', ['ls-remote', t.bare, 'refs/heads/main'])).stdout).toBeTruthy();
  }, 120_000);

  it('network failure is retried from the offline queue', async () => {
    const t = await completedStudy();
    t.setCfg({ remoteUrl: join(t.home, 'missing.git') });
    const j = await t.sync.enqueue(t.id, 'research-summary', 'x');
    expect(t.sync.job(j.id)!.status).toBe('FAILED');
    t.setCfg({ remoteUrl: t.bare });
    expect(await t.sync.retryFailed()).toBe(1);
    const row = t.sync.job(j.id)!;
    expect(row.status).toBe('AWAITING_APPROVAL'); expect(row.attempts).toBe(2);
  }, 120_000);

  it('blocks sensitive content and never touches the user’s uncommitted work', async () => {
    const t = await completedStudy();
    // 1) Uncommitted changes in the clone: refuse, leave them alone.
    const first = await t.sync.enqueue(t.id, 'research-summary', 'first');
    expect(t.sync.job(first.id)!.status).toBe('AWAITING_APPROVAL');
    writeFileSync(join(t.clone, 'my-notes.md'), 'user work in progress\n');
    const j = await t.sync.enqueue(t.id, 'computation', 'second');
    expect(t.sync.job(j.id)!.status).toBe('BLOCKED');
    expect(readFileSync(join(t.clone, 'my-notes.md'), 'utf8')).toBe('user work in progress\n');
    // 2) A secret that leaked into research text blocks the commit and the prepared files are cleaned up.
    const { rmSync } = await import('node:fs'); rmSync(join(t.clone, 'my-notes.md'));
    t.engine.store.run('UPDATE research SET statement = statement || ? WHERE id = ?', ' key sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', t.id);
    const k = await t.sync.enqueue(t.id, 'algorithm', 'leaky');
    const row = t.sync.job(k.id)!;
    expect(row.status).toBe('BLOCKED'); expect(String(row.error)).toMatch(/OpenAI\/Anthropic key found/);
    expect((await git(t.clone, 'status', '--porcelain'))).toBe('');
    expect((await git(t.clone, 'log', '-1', '--format=%s'))).toMatch(/first/);
  }, 120_000);

  it('milestone detection is deterministic and evidence-gated', async () => {
    const t = await completedStudy();
    expect(t.sync.milestonesForEvent({ researchId: t.id, type: 'lean.result', payload: { ok: true } })[0]!.milestone).toBe('formal');
    expect(t.sync.milestonesForEvent({ researchId: t.id, type: 'lean.result', payload: { ok: false } })).toEqual([]);
    expect(t.sync.milestonesForEvent({ researchId: t.id, type: 'agent.output', payload: { text: 'I proved it!' } })).toEqual([]);
    // A "formal" milestone without a Lean-verified main result is blocked by the evidence check.
    const j = await t.sync.enqueue(t.id, 'formal', 'claimed formal proof');
    expect(t.sync.job(j.id)!.status).toBe('BLOCKED'); expect(String(t.sync.job(j.id)!.error)).toMatch(/not backed by the recorded evidence/);
  }, 120_000);
});

describe('README generator and validator', () => {
  const facts = (o: Partial<ProjectFacts> = {}): ProjectFacts => ({ projectId: 'A063880', anchor: 'a063880', title: 'A063880', conjecture: 'c', mainStatus: 'PARTIAL', mainStatusText: 'partial', results: [{ statement: 'Small case', mark: '🟨', label: 'AI_REVIEWED', evidence: 'AI_REVIEWED' }], open: ['big case'], files: [], reproduce: [], references: [], updated: '2026-12-01', researchId: 'res_x', draft: true, ...o });
  it('replaces only its own block and is idempotent', () => {
    const a = updateReadme(README, facts()).text;
    const b = updateReadme(a, facts({ results: [{ statement: 'Other case', mark: '🔢', label: 'EXACTLY_COMPUTED', evidence: 'EXACT' }] })).text;
    expect(b.replace(/<!-- mathlab:begin[\s\S]*<!-- mathlab:end A063880 -->/, '')).toBe(a.replace(/<!-- mathlab:begin[\s\S]*<!-- mathlab:end A063880 -->/, ''));
    expect(validateReadme(a, b, facts({ results: [{ statement: 'Other case', mark: '🔢', label: 'EXACTLY_COMPUTED', evidence: 'EXACT' }] }), '/nonexistent').ok).toBe(true);
  });
  it('a new project gets one overview row and a section; existing lines are kept', () => {
    const f = facts({ projectId: 'A999999', anchor: 'a999999', title: 'OEIS A999999' });
    const r = updateReadme(README, f);
    expect(r.createdProject).toBe(true);
    expect(r.text).toMatch(/\| \[A063880\][^\n]*\n\| \[A999999\]\(#a999999\) \| c \| 🟨 partial \|/);
    expect(validateReadme(README, r.text, f, '/nonexistent').ok).toBe(true);
  });
  it('flags broken links, unknown theorems, unproved ✅, a proved overview for a partial project and edits outside the block', () => {
    const f = facts({ files: [{ label: 'Proof', path: 'results/missing.md' }], results: [{ statement: 'S', mark: '✅', label: 'AI_REVIEWED', evidence: 'AI_REVIEWED', theorem: 'ghost_thm' }] });
    const after = updateReadme(README, f).text.replace('Collaborator notes', 'Edited notes');
    const v = validateReadme(README, after, f, '/nonexistent', { leanSources: ['theorem existing_thm : True := trivial'] });
    expect(v.ok).toBe(false);
    const all = v.problems.join('\n');
    expect(all).toMatch(/linked file missing: results\/missing.md/);
    expect(all).toMatch(/theorem ghost_thm not found/);
    expect(all).toMatch(/marked proved without evidence/);
    expect(all).toMatch(/outside the MathLab block changed/);
    const nf = facts({ projectId: 'A999998', anchor: 'a999998' });
    const forged = updateReadme(README, nf).text.replace('| [A999998](#a999998) | c | 🟨', '| [A999998](#a999998) | c | ✅');
    expect(validateReadme(README, forged, nf, '/nonexistent').problems.join()).toMatch(/overview marks the project proved/);
  });
});
