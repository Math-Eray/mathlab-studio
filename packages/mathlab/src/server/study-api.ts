/** Per-study routes: talk to the research, researcher guidance, and what knowledge/strategy the study actually uses. */
import type { Hono } from 'hono';
import { z } from 'zod';
import type { ResearchEngine } from '../engine/orchestrator.ts';
import { StudyChat } from '../engine/chat.ts';
import { matchSkills } from '../skills.ts';
import { loadRegistry } from '../evolution/release.ts';

export function mountStudyRoutes(api: Hono, engine: ResearchEngine): StudyChat {
  const chat = new StudyChat(engine);
  const fail = (c: any, e: unknown, code = 400) => c.json({ error: (e as Error).message }, code);
  api.get('/research/:id/chat', (c) => { try { const id = c.req.param('id'); engine.research(id); return c.json({ messages: chat.messages(id), guidance: chat.guidance(id) }); } catch (e) { return fail(c, e, 404); } });
  api.post('/research/:id/chat', async (c) => {
    try {
      const b = z.object({ message: z.string().trim().min(1).max(20000), provider: z.string().min(1), model: z.string().optional(), effort: z.string().optional(), asGuidance: z.boolean().default(false) }).parse(await c.req.json());
      engine.registry.get(b.provider);
      return c.json(chat.ask(c.req.param('id'), b));
    } catch (e) { return fail(c, e); }
  });
  api.post('/research/:id/guidance', async (c) => { try { const b = z.object({ text: z.string().trim().min(3).max(4000) }).parse(await c.req.json()); return c.json(chat.addGuidance(c.req.param('id'), b.text)); } catch (e) { return fail(c, e); } });
  api.delete('/research/:id/guidance/:gid', (c) => { try { chat.removeGuidance(c.req.param('id'), c.req.param('gid')); return c.json({ ok: true }); } catch (e) { return fail(c, e); } });
  api.get('/research/:id/sources', (c) => {
    try {
      const id = c.req.param('id'); const r = engine.research(id); const w = engine.working(id); const cfg = engine.config(id) as Record<string, unknown>;
      const used = engine.store.all<{ id: string; title: string; verification: string; category: string; origin: string; n: number; last: string }>('SELECT e.id, e.title, e.verification, e.category, e.origin, COUNT(*) AS n, MAX(u.used_at) AS last FROM experience_uses u JOIN experiences e ON e.id = u.exp_id WHERE u.research_id = ? GROUP BY e.id ORDER BY last DESC LIMIT 30', id);
      const skills = matchSkills(`${r.statement} ${w.plan?.domains.join(' ') ?? ''}`, w.plan?.suggestedSkills ?? [], 3).map((s) => ({ slug: s.slug, name: s.name }));
      const reg = loadRegistry(); const prod = reg.versions[reg.production];
      return c.json({
        experience: used, skills,
        strategy: { production: reg.production, params: prod?.params ?? {}, approvedBy: prod?.approvedBy ?? null },
        policy: { solverStrategy: cfg.solverStrategy, finalReviewers: cfg.finalReviewers ?? null, searchPolicy: cfg.searchPolicy, routingPolicy: cfg.routingPolicy, formalAlignment: cfg.formalAlignment, runMode: cfg.runMode },
        guidance: chat.guidance(id).length, recovery: !!(w as { recovery?: unknown }).recovery, priorWork: !!(w as { priorWork?: unknown }).priorWork,
      });
    } catch (e) { return fail(c, e, 404); }
  });
  return chat;
}
