/**
 * Routes for the two research entry points besides Custom Research:
 *  - /recovery/*  Continue existing research from a GitHub repository (discover → recover → continue);
 *  - /discovery/* Discover new research with Muse (request → reply → verify → rank → start).
 * Plus the open-problem index and the seed-memory report. GitHub access goes through `gh`/`git` only.
 */
import type { Hono } from 'hono';
import { existsSync, readFileSync } from 'node:fs';
import { join, normalize, relative } from 'node:path';
import { z } from 'zod';
import type { ResearchEngine } from '../engine/orchestrator.ts';
import { authorizedRepos, remoteBranches, repoCacheDir, syncRepo, type RepoSnapshot } from '../recovery/repo.ts';
import { discoverProjects, type DiscoveredProject } from '../recovery/discover.ts';
import { continueResearch, recoverProject, sandboxedRebuild, writeRecoveryReport, type RecoveryResult } from '../recovery/recover.ts';
import { MuseDiscovery, DiscoveryConfig, DEFAULT_WEIGHTS } from '../discovery/discovery.ts';
import { problemStats, searchProblems } from '../discovery/problem-index.ts';
import { loadSettings, policyFrom } from '../providers/registry.ts';

/** The same defaults a Custom study gets: Settings (solver strategy, final reviewers, run mode) and the released strategy. */
const studyDefaults = (): Record<string, unknown> => { const s = loadSettings(); return { ...policyFrom({}, s), runMode: s.runMode }; };
import { mathlabHome } from '../util/system.ts';
import { seedRoot } from '../experience/seed/bootstrap.ts';

const recoveryRoot = () => join(mathlabHome(), 'recovery');
const RepoName = z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);

export { studyDefaults };
export function mountResearchEntryRoutes(api: Hono, engine: ResearchEngine, discovery = new MuseDiscovery(engine, { weights: () => (loadSettings() as { discoveryWeights?: Partial<typeof DEFAULT_WEIGHTS> }).discoveryWeights ?? {} })): MuseDiscovery {
  const fail = (c: any, e: unknown, code = 400) => c.json({ error: (e as Error).message }, code);
  const scans = new Map<string, { snap: RepoSnapshot; projects: DiscoveredProject[] }>();
  const recoveries = new Map<string, { result: RecoveryResult; dir: string }>();
  const rebuilds = new Map<string, { state: 'running' | 'done' | 'failed'; detail: string }>();
  const strip = (p: DiscoveredProject) => { const { readmeSection, ...rest } = p; return rest; };
  const scanKey = (repo: string, branch?: string) => `${repo}#${branch ?? ''}`;

  // ─── Continue existing research from GitHub ───────────────────────────────────
  api.get('/recovery/repos', async (c) => {
    try { const list = await authorizedRepos(); const def = list.find((r) => r.repo === 'Math-Eray/001'); return c.json({ default: 'Math-Eray/001', repos: def ? [def, ...list.filter((r) => r !== def)] : list }); }
    catch (e) { return fail(c, e, 502); }
  });
  api.post('/recovery/scan', async (c) => {
    try {
      const b = z.object({ repo: RepoName, branch: z.string().max(200).optional() }).parse(await c.req.json());
      const snap = await syncRepo({ repo: b.repo, branch: b.branch });
      const projects = await discoverProjects(snap.dir, snap, engine.store);
      scans.set(scanKey(b.repo, b.branch), { snap, projects }); scans.set(scanKey(b.repo, snap.branch), { snap, projects });
      return c.json({ snapshot: { repo: snap.repo, branch: snap.branch, commit: snap.commit, commitDate: snap.commitDate, offline: snap.offline }, branches: await remoteBranches(snap.dir), projects: projects.map(strip) });
    } catch (e) { return fail(c, e, 502); }
  });
  const lookup = (repo: string, branch: string, key: string) => { const s = scans.get(scanKey(repo, branch)); const p = s?.projects.find((x) => x.key === key); if (!s || !p) throw new Error('Scan the repository first.'); return { s, p }; };
  api.post('/recovery/recover', async (c) => {
    try {
      const b = z.object({ repo: RepoName, branch: z.string(), projectKey: z.string() }).parse(await c.req.json());
      const { s, p } = lookup(b.repo, b.branch, b.projectKey);
      const result = await recoverProject(p, s.snap.dir, { store: engine.store });
      const dir = join(recoveryRoot(), b.repo.replace('/', '-'), p.anchor, s.snap.commit.slice(0, 12));
      writeRecoveryReport(result, dir); recoveries.set(b.projectKey, { result, dir });
      return c.json({ result, reportDir: dir });
    } catch (e) { return fail(c, e); }
  });
  api.get('/recovery/report', (c) => {
    const dir = normalize(c.req.query('dir') ?? ''); const file = c.req.query('file') ?? '';
    if (relative(recoveryRoot(), dir).startsWith('..') || !/^[A-Z_]+\.(md|json)$/.test(file)) return c.json({ error: 'bad path' }, 400);
    const p = join(dir, file); return existsSync(p) ? c.text(readFileSync(p, 'utf8')) : c.json({ error: 'not found' }, 404);
  });
  api.post('/recovery/rebuild', async (c) => {
    try {
      const b = z.object({ repo: RepoName, branch: z.string(), projectKey: z.string() }).parse(await c.req.json());
      const { s, p } = lookup(b.repo, b.branch, b.projectKey);
      if (rebuilds.get(b.projectKey)?.state === 'running') return c.json(rebuilds.get(b.projectKey));
      rebuilds.set(b.projectKey, { state: 'running', detail: 'Downloading the repository’s pinned Mathlib cache and building in the sandbox…' });
      void recoverProject(p, s.snap.dir, { store: engine.store, rebuild: sandboxedRebuild(s.snap.dir) }).then((result) => {
        const dir = join(recoveryRoot(), b.repo.replace('/', '-'), p.anchor, s.snap.commit.slice(0, 12));
        writeRecoveryReport(result, dir); recoveries.set(b.projectKey, { result, dir });
        rebuilds.set(b.projectKey, { state: result.lean.rebuilt ? 'done' : 'failed', detail: result.lean.rebuildDetail });
      }, (e) => rebuilds.set(b.projectKey, { state: 'failed', detail: (e as Error).message }));
      return c.json(rebuilds.get(b.projectKey));
    } catch (e) { return fail(c, e); }
  });
  api.get('/recovery/rebuild', (c) => c.json(rebuilds.get(c.req.query('projectKey') ?? '') ?? { state: 'idle', detail: '' }));
  api.post('/recovery/continue', async (c) => {
    try {
      const b = z.object({ repo: RepoName, branch: z.string(), projectKey: z.string(), optionId: z.string().optional(), autoStart: z.boolean().default(true), force: z.boolean().default(false), mode: z.enum(['exploratory', 'strict-formal']).optional() }).parse(await c.req.json());
      const { s, p } = lookup(b.repo, b.branch, b.projectKey);
      const rec = recoveries.get(b.projectKey); if (!rec) throw new Error('Recover the project first (the report must be generated before research continues).');
      const r = await continueResearch(engine, p, rec.result, rec.dir, { config: studyDefaults(), repoDir: s.snap.dir, optionId: b.optionId, slots: loadSettings().defaultSlots, autoStart: b.autoStart, force: b.force, mode: b.mode });
      return c.json(r);
    } catch (e) { return fail(c, e); }
  });
  api.get('/recovery/cache', (c) => c.json({ dir: repoCacheDir(c.req.query('repo') ?? 'Math-Eray/001') }));

  // ─── Discover new research with Muse ──────────────────────────────────────────
  api.post('/discovery/requests', async (c) => { try { return c.json(await discovery.create(DiscoveryConfig.parse({ difficulty: 'single-gap', ...await c.req.json() }))); } catch (e) { return fail(c, e); } });
  api.get('/discovery/requests', (c) => c.json(discovery.requests().map((r) => ({ ...r, config: JSON.parse(String(r.config_json)), candidates: engine.store.get<{ n: number }>('SELECT COUNT(*) AS n FROM discovery_candidates WHERE request_id = ?', r.id)?.n ?? 0 }))));
  api.get('/discovery/requests/:id', (c) => { const r = discovery.request(c.req.param('id')); return r ? c.json({ request: { ...r, config: JSON.parse(String(r.config_json)) }, candidates: discovery.candidates(c.req.param('id')).map(({ json, prior_json, scores_json, ...rest }) => rest), weights: discovery.weights() }) : c.json({ error: 'not found' }, 404); });
  api.get('/discovery/requests/:id/prompt', (c) => {
    const r = discovery.request(c.req.param('id')); const p = r?.prompt_path ? normalize(String(r.prompt_path)) : '';
    if (!p || relative(engine.workspaceRoot, p).startsWith('..') || !existsSync(p)) return c.json({ error: 'no prompt for this request' }, 404);
    return c.text(readFileSync(p, 'utf8'));
  });
  api.post('/discovery/requests/:id/poll', async (c) => { try { return c.json(await discovery.poll(c.req.param('id'))); } catch (e) { return fail(c, e); } });
  api.post('/discovery/requests/:id/retry', async (c) => { try { return c.json(await discovery.send(c.req.param('id'))); } catch (e) { return fail(c, e); } });
  api.post('/discovery/requests/:id/import', async (c) => { try { const b = z.object({ answer: z.string().min(2).max(2_000_000) }).parse(await c.req.json()); return c.json(await discovery.importAnswer(c.req.param('id'), b.answer)); } catch (e) { return fail(c, e); } });
  api.post('/discovery/requests/:id/verify', async (c) => {
    try {
      const id = c.req.param('id'); const n = await discovery.verifyAll(id);
      const cfg = DiscoveryConfig.parse(JSON.parse(String(discovery.request(id)!.config_json)));
      const auto = cfg.autoSelect ? await discovery.autoSelect(id, { config: studyDefaults(), slots: loadSettings().defaultSlots, budgetCalls: cfg.budgetCalls }) : null;
      return c.json({ verified: n, autoSelect: auto });
    } catch (e) { return fail(c, e); }
  });
  api.post('/discovery/candidates/:id/start', async (c) => {
    try {
      const b = z.object({ force: z.boolean().default(false), autoStart: z.boolean().default(true), mode: z.enum(['exploratory', 'strict-formal']).optional() }).parse(await c.req.json());
      const repoProjects = [...scans.values()].flatMap((s) => s.projects.map((p) => ({ id: p.id, title: p.title, conjecture: p.conjecture, key: p.key })));
      const cfg = { ...studyDefaults(), ...(b.mode ? { mode: b.mode } : {}) };
      return c.json(await discovery.start(c.req.param('id'), { config: cfg, slots: loadSettings().defaultSlots, force: b.force, autoStart: b.autoStart, repoProjects }));
    } catch (e) { return fail(c, e); }
  });
  api.post('/discovery/candidates/:id/reject', async (c) => { try { const b = z.object({ reason: z.string().min(3).max(1000) }).parse(await c.req.json()); discovery.reject(c.req.param('id'), b.reason); return c.json({ ok: true }); } catch (e) { return fail(c, e); } });
  api.post('/discovery/candidates/:id/investigate', async (c) => { try { const b = z.object({ note: z.string().max(1000).default('') }).parse(await c.req.json()); discovery.investigate(c.req.param('id'), b.note); return c.json(await discovery.verify(c.req.param('id'))); } catch (e) { return fail(c, e); } });
  api.get('/discovery/candidates/:id', (c) => { const x = discovery.candidates().find((r) => r.id === c.req.param('id')); return x ? c.json(x) : c.json({ error: 'not found' }, 404); });
  api.get('/discovery/memory', (c) => c.json({ events: discovery.memory(), outcomes: discovery.domainOutcomes() }));
  api.get('/discovery/problems', (c) => c.json({ problems: searchProblems(engine.store, { text: c.req.query('q') || undefined, domain: c.req.query('domain') || undefined, status: (c.req.query('status') || undefined) as never, limit: 50 }), stats: problemStats(engine.store) }));
  api.get('/seed/report', (c) => { const p = join(seedRoot(), 'v1', 'seed-report.json'); return existsSync(p) ? c.json(JSON.parse(readFileSync(p, 'utf8'))) : c.json({ error: 'seed memory not built yet (run `mathlab memory seed`)' }, 404); });
  return discovery;
}

/** Background poller for Muse discovery replies (email bridge). */
export function startDiscoveryWatcher(discovery: MuseDiscovery, everyMs = 120_000): NodeJS.Timeout {
  const t = setInterval(() => { for (const r of discovery.requests().filter((x) => x.status === 'WAITING_MUSE' || x.status === 'WAITING_MANUAL')) void discovery.poll(String(r.id)).then(async (after) => { if (after.status === 'IMPORTED') { const cfg = DiscoveryConfig.parse(JSON.parse(String(after.config_json))); await discovery.verifyAll(String(after.id)); if (cfg.autoSelect) await discovery.autoSelect(String(after.id), { config: studyDefaults(), slots: loadSettings().defaultSlots, budgetCalls: cfg.budgetCalls }); } }).catch(() => undefined); }, everyMs);
  t.unref(); return t;
}
