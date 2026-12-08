import { mountZenodoRoutes } from './zenodo-api.ts';
import { readStatementTranslations } from '../memory/statement-translations.ts';
/**
 * Local research API (spec §24 "mathlab-research-v1"). Loopback only.
 * Guards: Host must be loopback (DNS-rebinding), Origin (when present) must be the same loopback
 * origin, and mutating requests must be JSON (forces a CORS preflight that we never answer for
 * foreign origins). It never proxies a subscription to other users and never listens on 0.0.0.0.
 */
import { Hono, type Context } from 'hono';
import { streamSSE } from 'hono/streaming';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, normalize, relative, extname } from 'node:path';
import { z } from 'zod';
import type { ResearchEngine } from '../engine/orchestrator.ts';
import { WORKFLOW_NODES } from '../engine/states.ts';
import { ProofGraph } from '../memory/proof-graph.ts';
import { buildLedger, evidenceLabels, verifyLedger } from '../export/evidence.ts';
import { listRuns, getRun, pairedRuns } from './arena-api.ts';
import { RESEARCH_MODES, applyMode } from '../modes.ts';
import { loadRegistry, saveRegistry, approve, rollback, StrategyError } from '../evolution/release.ts';
import { KnowledgeBanks, BANK_KINDS, type BankKind } from '../memory/knowledge-banks.ts';
import { defaultSlots, loadSettings, policyFrom, saveSettings, type MathlabSettings } from '../providers/registry.ts';
import { writeSecret, hasSecret } from '../util/system.ts';
import { describeTools } from '../tools/registry.ts';
import { exportPackage } from '../export/package.ts';
import { assessSignificance } from '../export/significance.ts';
import { RESEARCH_STATES } from '../types.ts';
import { listSkills } from '../skills.ts';
import { pollEmailHandoffs } from '../email/watcher.ts';
import { MuseEmailProvider } from '../providers/muse-email.ts';
import { githubStatus, listRemoteProjects, localReadiness, openResultsPR, pushResultsToMain } from '../github/github.ts';
import { ExperienceService } from '../experience/service.ts';
import { GitHubResearchSync } from '../github/sync.ts';
import { mountMemorySyncRoutes, syncConfig } from './memory-sync-api.ts';
import { mountResearchEntryRoutes } from './research-entry-api.ts';
import { mountStudyRoutes } from './study-api.ts';
import type { MuseDiscovery } from '../discovery/discovery.ts';
import { mathlabHome } from '../util/system.ts';

const LOOPBACK = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;
const CreateBody = z.object({
  title: z.string().min(1).max(300), statement: z.string().min(1).max(200_000),
  inputKind: z.string().optional(), mode: z.enum(['strict-formal', 'exploratory']).optional(),
  runMode: z.enum(['subscription', 'hybrid', 'api']).optional(), budget: z.record(z.string(), z.unknown()).optional(),
  slots: z.array(z.record(z.string(), z.unknown())).optional(), autoStart: z.boolean().optional(),
  solverStrategy: z.enum(['parallel', 'escalate']).optional(), finalReviewers: z.array(z.string()).min(1).optional(),
  /** Phase 6: research mode preset (see GET /modes). */
  researchMode: z.string().optional(),
});

export function createApp(engine: ResearchEngine, opts: { staticDir?: string; experience?: ExperienceService; sync?: GitHubResearchSync; memoryDir?: string; discovery?: MuseDiscovery } = {}): Hono {
  const app = new Hono();
  const healthCache = new Map<string, { at: number; value: unknown }>();

  app.use('*', async (c, next) => {
    const host = c.req.header('host') ?? '';
    if (!LOOPBACK.test(host)) return c.json({ error: 'forbidden host' }, 403);
    const origin = c.req.header('origin');
    if (origin && !/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(origin)) return c.json({ error: 'forbidden origin' }, 403);
    if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && !(c.req.header('content-type') ?? '').includes('application/json')) return c.json({ error: 'JSON required' }, 415);
    await next();
  });

  const api = new Hono();
  const err = (c: Context, e: unknown, code = 400) => c.json({ error: (e as Error).message }, code as 400);

  api.get('/modes', (c) => c.json(RESEARCH_MODES));
  api.get('/health', (c) => c.json({ ok: true, service: 'mathlab-research-v1', states: RESEARCH_STATES }));
  api.get('/workflow', (c) => c.json(WORKFLOW_NODES));
  api.get('/tools', (c) => c.json(describeTools()));
  api.get('/skills', (c) => c.json(listSkills().map((s) => ({ slug: s.slug, name: s.name, domains: s.domains, source: s.source, toolRequirements: s.toolRequirements, ignoredPermissions: s.ignoredPermissions }))));

  // ─── Providers & settings ───────────────────────────────────────────────────
  api.get('/providers', async (c) => {
    const fresh = c.req.query('fresh') === '1';
    const out = await Promise.all(engine.registry.list().map(async (p) => {
      const hit = healthCache.get(p.id);
      if (hit && !fresh && Date.now() - hit.at < 120_000) return hit.value;
      const [health, caps] = await Promise.all([p.health_check().catch((e) => ({ ok: false, detail: (e as Error).message })), p.discover_capabilities().catch(() => null)]);
      const value = { id: p.id, health, capabilities: caps };
      if (!caps?.is_mock) healthCache.set(p.id, { at: Date.now(), value });
      return value;
    }));
    return c.json(out.filter((p: any) => !p.capabilities?.is_mock || process.env.MATHLAB_TEST === '1'));
  });
  api.get('/quotas', (c) => {
    const now = Date.now();
    const since5h = new Date(now - 5 * 3600_000).toISOString();
    const since7d = new Date(now - 7 * 86400_000).toISOString();
    const subs: Array<{ id: string; label: string }> = [
      { id: 'claude-cli', label: 'Claude' },
      { id: 'codex-cli', label: 'Codex (GPT)' },
      { id: 'antigravity-cli', label: 'Gemini (AGY)' },
    ];
    const items = subs.map(({ id, label }) => {
      const u5 = engine.store.get<{ calls: number; tokens: number }>('SELECT count(*) AS calls, COALESCE(sum(tokens), 0) AS tokens FROM usage WHERE provider = ? AND ts >= ?', id, since5h) ?? { calls: 0, tokens: 0 };
      const u7 = engine.store.get<{ calls: number; tokens: number }>('SELECT count(*) AS calls, COALESCE(sum(tokens), 0) AS tokens FROM usage WHERE provider = ? AND ts >= ?', id, since7d) ?? { calls: 0, tokens: 0 };
      const row = engine.store.get<{ v: string }>('SELECT v FROM meta WHERE k = ?', `quota:${id}`);
      const snap = row ? (JSON.parse(row.v) as Record<string, any>) : {};
      const wins = (snap.windows ?? {}) as Record<string, { state?: string; utilization?: number; resetsAt?: string; observedAt?: string }>;
      const fmtWin = (w: { state?: string; utilization?: number; resetsAt?: string; observedAt?: string } | undefined, local: { calls: number; tokens: number }) => {
        const expired = !!(w?.resetsAt && Date.parse(w.resetsAt) <= now);
        const util = !expired && typeof w?.utilization === 'number' ? Math.max(0, Math.min(1, w.utilization)) : null;
        return {
          state: expired ? 'ok' : (w?.state ?? 'unknown'),
          remainingPct: util !== null ? Math.round((1 - util) * 100) : null,
          utilization: util,
          resetsAt: expired ? null : (w?.resetsAt ?? null),
          observedAt: w?.observedAt ?? null,
          calls: local.calls,
          tokens: local.tokens,
          source: util !== null ? 'provider' : 'local-usage',
        };
      };
      const fiveHour = fmtWin(wins.five_hour, u5);
      const weekly = fmtWin(wins.seven_day, u7);
      const topExpired = !!(snap.resetsAt && Date.parse(snap.resetsAt) <= now);
      const state = fiveHour.state === 'limited' || weekly.state === 'limited' || (!topExpired && snap.state === 'limited')
        ? 'limited'
        : fiveHour.state === 'warning' || weekly.state === 'warning' || snap.state === 'warning'
          ? 'warning'
          : snap.state === 'ok' || u7.calls > 0 ? 'ok' : 'unknown';
      return {
        provider: id, label, state,
        fiveHour, weekly,
        resetsAt: topExpired ? null : (snap.resetsAt ?? fiveHour.resetsAt ?? weekly.resetsAt ?? null),
        detail: topExpired ? null : (snap.detail ?? null),
        observedAt: snap.observedAt ?? null,
      };
    });
    return c.json({ updatedAt: new Date(now).toISOString(), items });
  });
  api.post('/antigravity/acknowledge', async (c) => {
    const { accept } = (await c.req.json()) as { accept: boolean };
    const s = loadSettings();
    if (accept) { s.antigravityPolicyAcknowledgedAt = new Date().toISOString(); s.antigravityPolicyAcknowledgement = 'Accepted in Settings → Providers after the policy text was shown.'; }
    else { delete s.antigravityPolicyAcknowledgedAt; delete s.antigravityPolicyAcknowledgement; }
    saveSettings(s); engine.registry.updateSettings(s); healthCache.clear();
    return c.json({ acknowledgedAt: s.antigravityPolicyAcknowledgedAt ?? null });
  });
  const ghOrg = () => (loadSettings() as any).github?.org ?? 'Math-Eray';
  api.get('/github/status', async (c) => c.json({ org: ghOrg(), prRepo: (loadSettings() as any).github?.prRepo ?? '001', ...(await githubStatus(ghOrg())) }));
  api.get('/github/projects', async (c) => { try { return c.json(await listRemoteProjects(ghOrg(), { fresh: c.req.query('fresh') === '1', skipRepos: ['mathlab-studio'] })); } catch (e) { return c.json({ error: (e as Error).message }, 502); } });
  api.post('/research/:id/github-pr', async (c) => {
    const id = c.req.param('id'); const r = engine.research(id);
    const body = (await c.req.json().catch(() => ({}))) as { repo?: string };
    const repo = body.repo ?? (loadSettings() as any).github?.prRepo ?? '001';
    const exportsDir = join(r.workspace, 'exports');
    const latest = existsSync(exportsDir) ? readdirSync(exportsDir).sort().pop() : undefined;
    if (!latest) return c.json({ error: '还没有成果包：先点「导出」。 / Export the research first.' }, 400);
    const pg = progress(id);
    const slug = r.title.toLowerCase().replace(/\[[^\]]*\]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || id;
    const prBody = [`Research package from MathLab Studio (study \`${id}\`).`, '', `- State: ${r.state}`, `- Lean kernel check: ${pg.leanVerified ? 'passed' : 'not passed'}`, `- Publication readiness: ${pg.readiness.en}`, ...pg.readiness.reasons.map((x) => `  - ${x.ok ? '[x]' : '[ ]'} ${x.en}`), '', 'Files are under `results/mathlab-' + slug + '/` (manifest.json lists hashes; reproduce.sh re-checks the Lean proof).'].join('\n');
    try { const pr = await openResultsPR({ org: ghOrg(), repo, exportDir: join(exportsDir, latest), slug, title: r.title.replace(/\[[^\]]*\]\s*/g, ''), body: prBody }); engine.event(id, 'github.pr_opened', { url: pr.url, repo: `${ghOrg()}/${repo}` }); return c.json(pr); }
    catch (e) { return c.json({ error: (e as Error).message }, 502); }
  });
  api.post('/research/:id/github-push', async (c) => {
    const id = c.req.param('id'); const r = engine.research(id);
    const body = (await c.req.json().catch(() => ({}))) as { repo?: string; branch?: string };
    const repo = body.repo ?? (loadSettings() as any).github?.prRepo ?? '001';
    const exportsDir = join(r.workspace, 'exports');
    let latest = existsSync(exportsDir) ? readdirSync(exportsDir).sort().pop() : undefined;
    if (!latest) {
      await exportPackage(engine, id, { partial: r.state !== 'COMPLETED' && r.state !== 'READY_FOR_EXPORT', reason: 'auto export before GitHub push' });
      latest = existsSync(exportsDir) ? readdirSync(exportsDir).sort().pop() : undefined;
    }
    if (!latest) return c.json({ error: '还没有成果包：先点「导出」。 / Export the research first.' }, 400);
    const slug = r.title.toLowerCase().replace(/\[[^\]]*\]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || id;
    const branch = (body.branch ?? 'main').trim() || 'main';
    if (!/^[A-Za-z0-9._/-]{1,100}$/.test(branch) || branch.includes('..') || branch.startsWith('-')) {
      return c.json({ error: '无效的分支名称 / Invalid branch name' }, 400);
    }
    try {
      const pushed = await pushResultsToMain({ org: ghOrg(), repo, exportDir: join(exportsDir, latest), slug, title: r.title.replace(/\[[^\]]*\]\s*/g, ''), branch });
      engine.event(id, 'github.pushed_main', { url: pushed.url, repo: `${ghOrg()}/${repo}`, branch: pushed.branch, sha: pushed.sha });
      return c.json(pushed);
    } catch (e) { return c.json({ error: (e as Error).message }, 502); }
  });
  api.post('/muse-email/check', async (c) => { const p = engine.registry.get('muse-email'); return c.json(p instanceof MuseEmailProvider ? await p.health_check() : { ok: false }); });
  api.post('/research/:id/muse-resend', async (c) => {
    try {
      const id = c.req.param('id');
      const { handoffId } = z.object({ handoffId: z.string().max(200) }).parse(await c.req.json());
      const pending = engine.working(id).waiting?.handoffs?.some((h) => h.provider === 'muse-email' && h.handoffId === handoffId);
      if (engine.research(id).state !== 'WAITING_FOR_HUMAN' || !pending) throw new Error('This Muse request is no longer pending.');
      const provider = engine.registry.get('muse-email');
      if (!(provider instanceof MuseEmailProvider)) throw new Error('Muse email provider is unavailable.');
      const result = await provider.resend(id, handoffId);
      if (result.sent) engine.event(id, 'muse.email_resent', { handoffId });
      else await pollEmailHandoffs(engine, { researchId: id });
      return c.json(result);
    } catch (e) { return err(c, e); }
  });
  api.post('/muse-email/poll', async (c) => {
    const { researchId } = z.object({ researchId: z.string().optional() }).parse(await c.req.json().catch(() => ({})));
    return c.json(await pollEmailHandoffs(engine, { researchId }));
  });
  api.post('/providers/:id/auth', async (c) => c.json(await engine.registry.get(c.req.param('id')).authenticate()));
  api.get('/settings', async (c) => c.json({ ...loadSettings(), secrets: { zenodo_token: await hasSecret('zenodo_token'), gemini_api_key: await hasSecret('gemini_api_key'), openai_api_key: await hasSecret('openai_api_key'), meta_api_key: await hasSecret('meta_api_key'), email_app_password: await hasSecret('email_app_password') } }));
  api.put('/settings', async (c) => {
    const body = (await c.req.json()) as Partial<MathlabSettings>;
    const s = { ...loadSettings(), ...body };
    // A final-review setting that names an optional slot (e.g. final:muse) adds that slot to the roster.
    for (const slot of s.finalReviewers ?? []) if (!s.defaultSlots.some((x) => x.slot === slot)) { const d = defaultSlots().find((x) => x.slot === slot); if (d) s.defaultSlots = [...s.defaultSlots, d]; }
    // The risk acknowledgement can only be set/cleared through its own endpoint, never as a side effect.
    s.antigravityPolicyAcknowledgedAt = loadSettings().antigravityPolicyAcknowledgedAt; s.antigravityPolicyAcknowledgement = loadSettings().antigravityPolicyAcknowledgement;
    saveSettings(s); engine.registry.updateSettings(s);
    return c.json(s);
  });
  api.post('/secrets/:name', async (c) => {
    const name = c.req.param('name');
    if (!['gemini_api_key', 'openai_api_key', 'meta_api_key', 'email_app_password', 'zenodo_token'].includes(name)) return c.json({ error: 'unknown secret' }, 400);
    const { value } = (await c.req.json()) as { value: string };
    try { await writeSecret(name, value); healthCache.clear(); return c.json({ stored: true }); } catch (e) { return err(c, e); }
  });

  // ─── Research lifecycle ─────────────────────────────────────────────────────
  /** Compact progress facts for the route map: states visited, loop counts, what is waiting. */
  const progress = (id: string) => {
    const tr = engine.store.all<{ payload_json: string }>("SELECT payload_json FROM events WHERE research_id = ? AND type = 'state.transition' ORDER BY seq", id).map((e) => JSON.parse(e.payload_json) as { from: string; to: string });
    const w = engine.working(id);
    return {
      visited: [...new Set(tr.flatMap((t) => [t.from, t.to]))],
      lastActive: [...tr].reverse().map((t) => t.to).find((s) => !['PAUSED', 'WAITING_FOR_HUMAN', 'COMPLETED', 'PARTIAL_RESULT', 'STAGNATED', 'REFUTED', 'FAILED', 'BUDGET_EXCEEDED'].includes(s)) ?? null,
      repairs: tr.filter((t) => t.to === 'PROOF_REPAIR').length,
      finalRounds: tr.filter((t) => t.to === 'FINAL_REVIEW').length,
      leanVerified: !!w.formal?.verified,
      waiting: w.waiting ? { kind: w.waiting.kind, detail: w.waiting.detail, resetsAt: w.waiting.resetsAt, handoffs: (w.waiting.handoffs ?? []).length } : null,
      readiness: (() => {
        const finals = w.manuscript ? engine.store.all<{ verdict: string; slot: string }>("SELECT verdict, slot FROM reviews WHERE research_id = ? AND kind = 'final' AND artifact_hash = ?", id, w.manuscript.hash) : [];
        return localReadiness({ state: engine.research(id).state, leanVerified: !!w.formal?.verified, strictTriple: (engine.config(id).finalReviewers ?? null) ? engine.config(id).finalReviewers!.every((sl) => finals.some((f) => f.slot === sl && f.verdict === 'PASS')) : finals.length === 3 && finals.every((f) => f.verdict === 'PASS'), finals: finals.length, novelty: w.novelty?.classes ?? null, reclassification: w.novelty?.reclassification ?? null, citationProblems: w.manuscript ? w.manuscript.citationProblems : null, mode: engine.config(id).mode });
      })(),
    };
  };
  api.get('/research', (c) => c.json(engine.store.all('SELECT id, title, statement, state, resume_state, round, status_note, created_at, updated_at, config_json FROM research ORDER BY updated_at DESC').map((r: any) => ({ ...r, mode: JSON.parse(r.config_json).mode, config_json: undefined, running: engine.isRunning(r.id), progress: progress(r.id) }))));
  api.post('/research', async (c) => {
    const parsed = CreateBody.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.issues }, 400);
    const b = parsed.data; const settings = loadSettings();
    try {
      const preset = applyMode(b.researchMode, { mode: b.mode, budget: b.budget, solverStrategy: b.solverStrategy });
      const id = engine.create({ title: b.title, statement: b.statement, inputKind: (b.inputKind as never) ?? 'natural' }, { ...policyFrom(b, settings), ...preset, mode: (preset.mode as never) ?? 'exploratory', runMode: b.runMode ?? settings.runMode, slots: (b.slots as never) ?? settings.defaultSlots, budget: (preset.budget as never) ?? {} });
      if (b.autoStart) void engine.run(id).catch(() => undefined);
      return c.json({ id }, 201);
    } catch (e) { return err(c, e); }
  });
  api.get('/research/:id', (c) => {
    const id = c.req.param('id');
    try {
      const r = engine.research(id);
      const count = (sql: string) => (engine.store.get<{ n: number }>(sql, id)?.n ?? 0);
      const w = engine.working(id);
      let manuscriptAbstract = '';
      if (w.manuscript?.dir && existsSync(join(w.manuscript.dir, 'paper.tex'))) {
        const tex = readFileSync(join(w.manuscript.dir, 'paper.tex'), 'utf8');
        manuscriptAbstract = /\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/.exec(tex)?.[1]?.replace(/\s+/g, ' ').trim() ?? '';
      }
      return c.json({
        ...r, config: engine.config(id), working: w, running: engine.isRunning(id), progress: progress(id),
        significance: assessSignificance(engine, id),
        manuscriptAbstract,
        statementTranslations: readStatementTranslations(engine.store, id, r.statement_hash),
        counts: { candidates: count('SELECT count(*) AS n FROM candidates WHERE research_id = ?'), reviews: count('SELECT count(*) AS n FROM reviews WHERE research_id = ?'), openIssues: count("SELECT count(*) AS n FROM issues WHERE research_id = ? AND status = 'OPEN'"), failures: count('SELECT count(*) AS n FROM failures WHERE research_id = ?'), literature: count('SELECT count(*) AS n FROM literature WHERE research_id = ?'), events: count('SELECT count(*) AS n FROM events WHERE research_id = ?') },
        usage: engine.store.all('SELECT provider, model, slot, billing, count(*) AS calls, sum(tokens) AS tokens, sum(cost_usd) AS cost FROM usage WHERE research_id = ? GROUP BY provider, model, slot, billing', id),
      });
    } catch (e) { return err(c, e, 404); }
  });
  const fire = (id: string, fn: () => Promise<unknown>) => { void fn().catch((e) => engine.event(id, 'run.error', { error: (e as Error).message })); };
  api.post('/research/:id/run', (c) => { const id = c.req.param('id'); if (engine.isRunning(id)) return c.json({ error: 'already running' }, 409); fire(id, () => engine.run(id)); return c.json({ started: true }); });
  api.post('/research/:id/resume', (c) => { const id = c.req.param('id'); if (engine.isRunning(id)) return c.json({ error: 'already running' }, 409); fire(id, () => engine.resume(id)); return c.json({ resumed: true }); });
  api.post('/research/:id/prepare-publish', (c) => {
    const id = c.req.param('id');
    if (engine.isRunning(id)) return c.json({ error: '研究正在运行中 / already running' }, 409);
    try {
      const res = engine.preparePublishUpgrade(id);
      fire(id, () => engine.run(id));
      return c.json({ ...res, started: true });
    } catch (e) { return err(c, e); }
  });
  api.post('/research/:id/continue', async (c) => {
    const id = c.req.param('id');
    if (engine.isRunning(id)) return c.json({ error: 'already running' }, 409);
    const body = z.object({
      target: z.enum(['repair', 'prove', 'plan', 'manuscript', 'lean']).optional(),
      guidance: z.string().max(4000).optional(),
      extraRepairs: z.number().int().min(1).max(50).optional(),
      extraRounds: z.number().int().min(1).max(50).optional(),
      start: z.boolean().optional(),
    }).parse(await c.req.json().catch(() => ({})));
    try {
      const res = engine.prepareContinue(id, body);
      if (body.start !== false) fire(id, () => engine.run(id));
      return c.json({ continued: true, ...res });
    } catch (e) { return err(c, e); }
  });
  api.post('/research/:id/pause', (c) => { engine.pause(c.req.param('id')); return c.json({ paused: true }); });
  api.post('/research/:id/cancel', async (c) => { await engine.cancel(c.req.param('id')); return c.json({ cancelled: true }); });
  api.post('/research/:id/actions', async (c) => { try { await engine.humanAction(c.req.param('id'), await c.req.json()); return c.json({ ok: true }); } catch (e) { return err(c, e); } });
  api.put('/research/:id/slots', async (c) => { try { engine.updateSlots(c.req.param('id'), ((await c.req.json()) as { slots: unknown }).slots); return c.json({ ok: true }); } catch (e) { return err(c, e); } });
  api.post('/research/:id/export', async (c) => { const id = c.req.param('id'); const r = engine.research(id); try { const out = await exportPackage(engine, id, { partial: r.state !== 'COMPLETED' && r.state !== 'READY_FOR_EXPORT', reason: 'manual export' }); return c.json(out); } catch (e) { return err(c, e); } });

  // ─── Events (JSON + SSE) ────────────────────────────────────────────────────
  api.get('/research/:id/events', (c) => c.json(engine.store.events(c.req.param('id'), Number(c.req.query('after') ?? 0), Number(c.req.query('limit') ?? 500)).map((e: any) => ({ ...e, payload: JSON.parse(e.payload_json), payload_json: undefined }))));
  api.get('/research/:id/events/stream', (c) => {
    const id = c.req.param('id');
    return streamSSE(c, async (stream) => {
      let after = Number(c.req.query('after') ?? 0);
      for (const e of engine.store.events(id, after, 2000) as any[]) { after = e.seq; await stream.writeSSE({ event: 'event', id: String(e.seq), data: JSON.stringify({ ...e, payload: JSON.parse(e.payload_json), payload_json: undefined }) }); }
      const onEvent = (e: any) => { if (e.researchId === id) void stream.writeSSE({ event: 'event', id: String(e.seq), data: JSON.stringify({ seq: e.seq, type: e.type, node: e.node, ts: e.ts, payload: e.payload }) }); };
      const onAgent = (e: any) => { if (e.researchId === id) void stream.writeSSE({ event: 'agent', data: JSON.stringify(e) }); };
      engine.on('event', onEvent); engine.on('agent', onAgent);
      const ping = setInterval(() => void stream.writeSSE({ event: 'ping', data: '{}' }), 15_000);
      await new Promise<void>((resolve) => stream.onAbort(() => resolve()));
      clearInterval(ping); engine.off('event', onEvent); engine.off('agent', onAgent);
    });
  });

  // ─── Research data views ────────────────────────────────────────────────────
  api.get('/research/:id/graph', (c) => { const g = new ProofGraph(engine.store, c.req.param('id')); return c.json({ nodes: g.nodes().map((n) => ({ ...n, payload: JSON.parse(n.payload_json), payload_json: undefined })), edges: g.edges() }); });
  api.get('/research/:id/hypergraph', (c) => {
    const rec = engine.graph(c.req.param('id')); const x = rec.g.export();
    const parse = (r: Record<string, unknown>) => ({ ...r, payload: JSON.parse(String(r.payload_json ?? '{}')), payload_json: undefined });
    return c.json({ refs: rec.refs() ?? null, nodes: x.nodes.map(parse), routes: x.routes.map((r) => ({ ...parse(r as never), failure: r.failure_json ? JSON.parse(r.failure_json) : null, failure_json: undefined })), edges: x.edges.map(parse), snapshots: rec.g.snapshots(), cycle: rec.g.findCycle() });
  });
  api.post('/research/:id/hypergraph/rollback', async (c) => {
    try { const { snapshotId } = (await c.req.json()) as { snapshotId: string }; return c.json(engine.rollbackGraph(c.req.param('id'), String(snapshotId))); } catch (e) { return err(c, e, 409); }
  });
  // ─── Phase 6: action ledger and decisions (Agent Observatory) ─────────────────
  api.get('/research/:id/actions', (c) => {
    const parse = (x: unknown) => { if (x == null) return null; try { return JSON.parse(String(x)); } catch { return x; } };
    return c.json(engine.actions.list(c.req.param('id')).map((a) => ({ ...a, executor: parse(a.executor_json), tool_versions: parse(a.tool_versions_json), resources: parse(a.resources_json), input: parse(a.input_json), output_json: undefined, executor_json: undefined, tool_versions_json: undefined, resources_json: undefined, input_json: undefined, output_preview: a.output_json ? String(a.output_json).slice(0, 1500) : null })));
  });
  api.get('/research/:id/decisions', (c) => c.json(engine.store.all<any>("SELECT seq, ts, type, node, payload_json FROM events WHERE research_id = ? AND (type LIKE 'scheduler.%' OR type = 'routing.decision' OR type LIKE 'firewall.%' OR type LIKE 'lemma.%' OR type = 'formal.alignment' OR type = 'context.built' OR type = 'hypergraph.rollback') ORDER BY seq", c.req.param('id')).map((e) => ({ seq: e.seq, ts: e.ts, type: e.type, node: e.node, payload: JSON.parse(e.payload_json) }))));

  // ─── Phase 6: benchmark arena and strategy lab ────────────────────────────────
  api.get('/arena/runs', (c) => c.json(listRuns()));
  api.get('/arena/runs/:runId', (c) => { const r = getRun(c.req.param('runId')); return r ? c.json(r) : c.json({ error: 'unknown run' }, 404); });
  api.get('/arena/paired', (c) => { const r = pairedRuns(c.req.query('a') ?? '', c.req.query('b') ?? ''); return r ? c.json(r) : c.json({ error: 'both runs must be evaluation runs' }, 400); });
  api.get('/strategies', (c) => c.json(loadRegistry()));
  api.post('/strategies/approve', async (c) => { try { const b = (await c.req.json()) as { id: string; by: string }; const reg = approve(loadRegistry(), String(b.id), String(b.by ?? '')); saveRegistry(reg); return c.json(reg); } catch (e) { return err(c, e, e instanceof StrategyError ? 409 : 400); } });
  api.post('/strategies/rollback', async (c) => { try { const b = (await c.req.json()) as { by: string }; const reg = rollback(loadRegistry(), String(b.by ?? 'user')); saveRegistry(reg); return c.json(reg); } catch (e) { return err(c, e, 409); } });

  // ─── Knowledge banks (Phase 3b) ───────────────────────────────────────────────
  api.get('/knowledge/banks/:kind', (c) => {
    const kind = c.req.param('kind'); if (!(BANK_KINDS as readonly string[]).includes(kind)) return c.json({ error: `kind must be one of ${BANK_KINDS.join(', ')}` }, 400);
    return c.json(new KnowledgeBanks(engine.store).list(kind as BankKind));
  });
  api.get('/knowledge/search', (c) => c.json(new KnowledgeBanks(engine.store).search(c.req.query('q') ?? '', { signatureHash: c.req.query('signature') ?? undefined, includeRevoked: c.req.query('revoked') === '1' })));
  api.get('/knowledge/export', (c) => c.json(new KnowledgeBanks(engine.store).export()));
  api.post('/knowledge/revoke', async (c) => { try { const b = (await c.req.json()) as { nodeId: string; reason: string }; new KnowledgeBanks(engine.store).revoke(String(b.nodeId), String(b.reason ?? '')); return c.json({ ok: true }); } catch (e) { return err(c, e); } });
  api.post('/knowledge/unrevoke', async (c) => { const b = (await c.req.json()) as { nodeId: string }; new KnowledgeBanks(engine.store).unrevoke(String(b.nodeId)); return c.json({ ok: true }); });
  api.delete('/knowledge/strategy/:id', (c) => c.json({ deleted: new KnowledgeBanks(engine.store).deleteStrategyOutcome(c.req.param('id')) }));
  api.delete('/knowledge/entries/:id', (c) => c.json({ deleted: new KnowledgeBanks(engine.store).deleteKnowledge(c.req.param('id')) }));
  api.get('/research/:id/evidence', (c) => { const id = c.req.param('id'); const ledger = buildLedger(engine, id); return c.json({ labels: evidenceLabels(engine, id), ledger, problems: verifyLedger(ledger, engine) }); });
  api.get('/research/:id/candidates', (c) => c.json(engine.store.all<any>('SELECT * FROM candidates WHERE research_id = ? ORDER BY created_at', c.req.param('id')).map((r) => ({ ...r, json: JSON.parse(r.json) }))));
  api.get('/research/:id/reviews', (c) => c.json(engine.store.all<any>('SELECT * FROM reviews WHERE research_id = ? ORDER BY created_at', c.req.param('id')).map((r) => ({ ...r, json: JSON.parse(r.json) }))));
  api.get('/research/:id/issues', (c) => c.json(engine.store.all('SELECT * FROM issues WHERE research_id = ? ORDER BY created_at DESC', c.req.param('id'))));
  api.get('/research/:id/literature', (c) => c.json(engine.store.all<any>('SELECT * FROM literature WHERE research_id = ? OR research_id IS NULL ORDER BY created_at DESC', c.req.param('id')).map((r) => ({ ...r, json: JSON.parse(r.json) }))));
  api.get('/research/:id/node-runs', (c) => c.json(engine.store.all('SELECT id, node, status, attempt, slot, provider, model, effort, session_id, error_class, error, tokens, cost_usd, started_at, finished_at, duration_ms FROM node_runs WHERE research_id = ? ORDER BY started_at', c.req.param('id'))));
  api.get('/research/:id/memory', (c) => {
    const id = c.req.param('id'); const layer = c.req.query('layer') ?? 'semantic';
    const q: Record<string, [string, unknown[]]> = {
      working: ['SELECT research_id, json, updated_at FROM working_memory WHERE research_id = ?', [id]],
      episodic: ['SELECT seq, ts, type, node, hash FROM events WHERE research_id = ? ORDER BY seq DESC LIMIT 500', [id]],
      semantic: ["SELECT * FROM knowledge WHERE research_id = ? OR scope = 'global' ORDER BY created_at DESC", [id]],
      failure: ['SELECT * FROM failures WHERE research_id = ? ORDER BY created_at DESC', [id]],
      proof: ['SELECT * FROM proof_nodes WHERE research_id = ? ORDER BY created_at', [id]],
      literature: ['SELECT id, title, doi, arxiv_id, source, verification, access_status, created_at FROM literature WHERE research_id = ? OR research_id IS NULL', [id]],
      procedural: ['SELECT * FROM procedures ORDER BY created_at DESC', []],
      checkpoints: ['SELECT id, state, round, created_at FROM checkpoints WHERE research_id = ? ORDER BY created_at DESC LIMIT 200', [id]],
    };
    const sel = q[layer]; if (!sel) return c.json({ error: 'unknown layer' }, 400);
    return c.json(engine.store.all(sel[0], ...sel[1]));
  });
  api.get('/memory/search', (c) => { const q = c.req.query('q') ?? ''; const rid = c.req.query('research'); return c.json({ knowledge: engine.retriever.knowledge(q, { researchId: rid, statuses: ['VERIFIED', 'SOURCE_BACKED', 'MODEL_CLAIMED', 'HYPOTHESIS', 'REFUTED', 'UNKNOWN'] }), failures: rid ? engine.retriever.similarFailures(rid, q) : [], literature: engine.retriever.literature(q, rid ?? null) }); });
  api.get('/research/:id/artifacts', (c) => {
    const ws = engine.research(c.req.param('id')).workspace;
    const walk = (d: string): Array<{ path: string; size: number; mtime: string }> => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(d, e.name)) : [{ path: relative(ws, join(d, e.name)), size: statSync(join(d, e.name)).size, mtime: statSync(join(d, e.name)).mtime.toISOString() }]);
    return c.json(walk(ws));
  });
  api.get('/research/:id/file', (c) => {
    const ws = engine.research(c.req.param('id')).workspace;
    const p = normalize(join(ws, c.req.query('path') ?? ''));
    if (!p.startsWith(ws + '/') || !existsSync(p) || statSync(p).isDirectory()) return c.json({ error: 'not found' }, 404);
    const type = ({ '.pdf': 'application/pdf', '.json': 'application/json', '.md': 'text/markdown; charset=utf-8', '.tex': 'text/plain; charset=utf-8', '.lean': 'text/plain; charset=utf-8', '.bib': 'text/plain; charset=utf-8', '.log': 'text/plain; charset=utf-8' } as Record<string, string>)[extname(p)] ?? 'text/plain; charset=utf-8';
    return new Response(readFileSync(p), { headers: { 'content-type': type, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" } });
  });

  const memoryDir = opts.memoryDir ?? join(mathlabHome(), 'research-memory');
  mountMemorySyncRoutes(api, engine, { experience: opts.experience ?? new ExperienceService(engine.store, { memoryDir }), sync: opts.sync ?? new GitHubResearchSync(engine, syncConfig), memoryDir });
  mountResearchEntryRoutes(api, engine, opts.discovery);
  mountStudyRoutes(api, engine);
  mountZenodoRoutes(api, engine);
  app.route('/api/v1', api);

  if (opts.staticDir && existsSync(opts.staticDir)) {
    const dir = opts.staticDir;
    app.get('*', (c) => {
      const rel = normalize(c.req.path).replace(/^\/+/, '');
      let p = join(dir, rel);
      if (!p.startsWith(dir) || !existsSync(p) || statSync(p).isDirectory()) p = join(dir, 'index.html');
      const type = ({ '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json' } as Record<string, string>)[extname(p)] ?? 'application/octet-stream';
      return new Response(readFileSync(p), { headers: { 'content-type': type, 'cache-control': p.endsWith('index.html') ? 'no-cache' : 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'none'" } });
    });
  }
  return app;
}
