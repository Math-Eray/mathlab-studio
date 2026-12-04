/**
 * Routes for the Experience Library and GitHub Research Sync (mounted under /api by createApp).
 * Both are separate from provider configuration. Nothing here reads or returns GitHub tokens: authentication is
 * whatever `gh` / `git` already have.
 */
import type { Hono } from 'hono';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import type { ResearchEngine } from '../engine/orchestrator.ts';
import { EXP_CATEGORIES, EXP_STATUSES } from '../experience/library.ts';
import type { ExperienceService } from '../experience/service.ts';
import { writeMemoryMarkdown } from '../experience/markdown.ts';
import { exportMemoryBundle, importMemoryBundle } from '../experience/bundle.ts';
import { MILESTONES, SYNC_MODES, defaultSyncConfig, type GitHubResearchSync, type Milestone, type SyncConfig } from '../github/sync.ts';
import { loadSettings, saveSettings } from '../providers/registry.ts';
import { mathlabHome } from '../util/system.ts';

export function syncConfig(): SyncConfig {
  const s = loadSettings().githubSync ?? {};
  const base = defaultSyncConfig();
  const c = { ...base, ...s } as SyncConfig;
  if (!s.localClonePath && c.repo !== base.repo) c.localClonePath = join(mathlabHome(), 'github', c.repo.replace('/', '-'));
  return c;
}
function saveSync(patch: Partial<SyncConfig>): SyncConfig { const s = loadSettings(); s.githubSync = { ...(s.githubSync ?? {}), ...patch }; saveSettings(s); return syncConfig(); }

const ConfigBody = z.object({
  mode: z.enum(SYNC_MODES).optional(), paused: z.boolean().optional(), researchBranch: z.string().regex(/^[A-Za-z0-9._/-]{1,100}$/).optional(),
  defaultBranch: z.string().regex(/^[A-Za-z0-9._/-]{1,100}$/).optional(), localClonePath: z.string().min(1).max(1000).optional(),
  allowedCategories: z.array(z.enum(MILESTONES)).optional(), prPolicy: z.enum(['none', 'on-milestone']).optional(),
}).strict();

export function mountMemorySyncRoutes(api: Hono, engine: ResearchEngine, svc: { experience: ExperienceService; sync: GitHubResearchSync; memoryDir: string }): void {
  const lib = svc.experience.lib;
  const fail = (c: any, e: unknown, code = 400) => c.json({ error: (e as Error).message }, code);

  // ─── Experience Library ─────────────────────────────────────────────────────
  api.get('/experiences', (c) => {
    const q = c.req.query('q')?.trim();
    const f = { category: c.req.query('category') || undefined, domain: c.req.query('domain') || undefined, verification: c.req.query('status') || undefined, research: c.req.query('project') || undefined, includeRevoked: c.req.query('revoked') === '1' };
    if (q) {
      const hits = lib.retrieve({ text: q, limit: 60, includeLeads: true }).filter((e) => (!f.category || e.category === f.category) && (!f.domain || e.domain === f.domain) && (!f.verification || e.verification === f.verification) && (!f.research || e.sourceResearch === f.research) && (f.includeRevoked || !e.revokedAt));
      return c.json({ entries: hits, stats: lib.stats() });
    }
    return c.json({ entries: lib.list(f), stats: lib.stats() });
  });
  api.get('/experiences/meta', (c) => c.json({ categories: EXP_CATEGORIES, statuses: EXP_STATUSES, memoryDir: svc.memoryDir, projects: engine.store.all('SELECT DISTINCT e.source_research AS id, r.title FROM experiences e LEFT JOIN research r ON r.id = e.source_research WHERE e.source_research IS NOT NULL') }));
  api.get('/experiences/:id', (c) => {
    const e = lib.get(c.req.param('id')); if (!e) return c.json({ error: 'not found' }, 404);
    return c.json({ entry: e, versions: lib.versions(e.id), uses: lib.uses(e.id), links: engine.store.all('SELECT src, dst, type FROM experience_links WHERE src = ? OR dst = ?', e.id, e.id) });
  });
  api.post('/experiences/:id/revoke', async (c) => {
    const b = z.object({ reason: z.string().min(3).max(2000), counterexample: z.object({ statement: z.string().min(1), level: z.enum(['COMPUTATIONAL', 'FORMAL']), ref: z.string().optional() }).optional() }).parse(await c.req.json());
    try { const r = lib.revoke(c.req.param('id'), b.reason, { counterexample: b.counterexample }); writeMemoryMarkdown(engine.store, svc.memoryDir, lib); return c.json(r); } catch (e) { return fail(c, e); }
  });
  api.post('/experiences/distill', async (c) => {
    const b = z.object({ researchId: z.string().optional() }).parse(await c.req.json().catch(() => ({})));
    const ids = b.researchId ? [b.researchId] : engine.store.all<{ id: string }>('SELECT id FROM research').map((r) => r.id);
    try { return c.json(ids.map((id) => svc.experience.distillNow(id))); } catch (e) { return fail(c, e); }
  });
  api.post('/experiences/export-markdown', (c) => { try { return c.json(writeMemoryMarkdown(engine.store, svc.memoryDir, lib)); } catch (e) { return fail(c, e, 500); } });
  api.post('/experiences/export-bundle', async (c) => {
    const dir = join(mathlabHome(), 'exports'); mkdirSync(dir, { recursive: true });
    const out = join(dir, `mathlab-research-memory-${new Date().toISOString().slice(0, 10)}.zip`);
    try { return c.json(await exportMemoryBundle(engine.store, out)); } catch (e) { return fail(c, e, 500); }
  });
  api.get('/experiences/bundle/download', (c) => {
    const f = c.req.query('file') ?? ''; if (!/^mathlab-research-memory-[\d-]+\.zip$/.test(f)) return c.json({ error: 'bad file' }, 400);
    const p = join(mathlabHome(), 'exports', f); if (!existsSync(p)) return c.json({ error: 'not found' }, 404);
    return new Response(readFileSync(p), { headers: { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="${f}"` } });
  });
  api.post('/experiences/import-bundle', async (c) => {
    const b = z.object({ path: z.string().optional(), base64: z.string().max(200_000_000).optional() }).refine((x) => x.path || x.base64, 'path or base64 required').parse(await c.req.json());
    let tmp: string | null = null; let zip = b.path!;
    if (b.base64) { tmp = mkdtempSync(join(tmpdir(), 'mathlab-upload-')); zip = join(tmp, 'bundle.zip'); writeFileSync(zip, Buffer.from(b.base64, 'base64')); }
    try { if (!existsSync(zip)) return c.json({ error: 'file not found' }, 404); const r = await importMemoryBundle(engine.store, zip); if (r.ok) writeMemoryMarkdown(engine.store, svc.memoryDir, lib); return c.json(r, r.ok ? 200 : 422); }
    catch (e) { return fail(c, e); } finally { if (tmp) rmSync(tmp, { recursive: true, force: true }); }
  });

  // ─── GitHub Research Sync ───────────────────────────────────────────────────
  api.get('/github-sync/status', async (c) => c.json({ config: syncConfig(), ...(await svc.sync.status()), counts: Object.fromEntries(engine.store.all<{ status: string; n: number }>('SELECT status, COUNT(*) AS n FROM sync_jobs GROUP BY status').map((r) => [r.status, r.n])) }));
  api.put('/github-sync/config', async (c) => {
    try {
      const b = ConfigBody.parse(await c.req.json()); const cur = syncConfig();
      const patch: Partial<SyncConfig> = { ...b };
      if (b.researchBranch) {
        if (b.researchBranch === (b.defaultBranch ?? cur.defaultBranch)) return c.json({ error: 'the research branch must differ from the default branch (MathLab never writes main directly)' }, 400);
        patch.allowedBranches = [b.researchBranch];
      }
      return c.json(saveSync(patch));
    } catch (e) { return fail(c, e); }
  });
  api.post('/github-sync/bind', async (c) => {
    const b = z.object({ repo: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/), confirm: z.literal(true) }).parse(await c.req.json());
    const r = await svc.sync.bind(b.repo);
    if (!r.ok) return c.json(r, 400);
    const cur = loadSettings().githubSync ?? {};
    const clone = cur.repo === b.repo && cur.localClonePath ? cur.localClonePath : join(mathlabHome(), 'github', b.repo.replace('/', '-'));
    return c.json({ ...r, config: saveSync({ repo: b.repo, bound: true, boundAt: new Date().toISOString(), visibility: r.visibility, localClonePath: clone }) });
  });
  api.post('/github-sync/unbind', (c) => c.json(saveSync({ bound: false })));
  api.get('/github-sync/jobs', (c) => c.json(svc.sync.jobs().map(({ diff, ...j }) => ({ ...j, hasDiff: !!diff }))));
  api.get('/github-sync/jobs/:id', (c) => { const j = svc.sync.job(c.req.param('id')); return j ? c.json(j) : c.json({ error: 'not found' }, 404); });
  api.post('/github-sync/jobs/:id/approve', async (c) => c.json(await svc.sync.push(c.req.param('id'))));
  api.post('/github-sync/jobs/:id/commit-and-push', async (c) => {
    const id = c.req.param('id');
    let j = svc.sync.job(id);
    if (!j) return c.json({ error: 'not found' }, 404);
    if (String(j.status) === 'BLOCKED') engine.store.run("UPDATE sync_jobs SET status = 'PENDING', error = NULL WHERE id = ?", id);
    if (['PENDING', 'FAILED', 'BLOCKED'].includes(String(j.status))) j = await svc.sync.process(id);
    if (String(j.status) === 'AWAITING_APPROVAL') j = await svc.sync.push(id);
    return c.json(j);
  });
  api.post('/github-sync/jobs/:id/retry', async (c) => c.json(await svc.sync.process(c.req.param('id'))));
  api.post('/github-sync/jobs/:id/discard', (c) => { svc.sync.discard(c.req.param('id')); return c.json(svc.sync.job(c.req.param('id'))); });
  api.post('/github-sync/retry-failed', async (c) => c.json({ retried: await svc.sync.retryFailed() }));
  api.post('/github-sync/enqueue', async (c) => {
    const b = z.object({ researchId: z.string(), milestone: z.enum(MILESTONES), title: z.string().max(200).optional() }).parse(await c.req.json());
    try { engine.research(b.researchId); return c.json(await svc.sync.enqueue(b.researchId, b.milestone as Milestone, b.title ?? `Manual archive: ${b.milestone}`)); } catch (e) { return fail(c, e); }
  });
  api.get('/github-sync/commits', async (c) => c.json(await svc.sync.commitHistory()));
  api.get('/github-sync/prs', async (c) => c.json(await svc.sync.pullRequests()));
}
