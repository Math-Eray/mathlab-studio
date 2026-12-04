/** Per-study routes: talk to the research, researcher guidance, next-step options, and what knowledge/strategy the study actually uses. */
import type { Hono } from 'hono';
import { z } from 'zod';
import type { ResearchEngine } from '../engine/orchestrator.ts';
import { StudyChat } from '../engine/chat.ts';
import { matchSkills } from '../skills.ts';
import { loadRegistry } from '../evolution/release.ts';
import { extractJson } from '../util/core.ts';

export interface NextOption {
  id: string;
  badge: string;
  title: string;
  summary: string;
  target: 'repair' | 'prove' | 'plan';
  guidance: string;
  source: 'local' | 'ai';
}

const SuggestSchema = z.object({
  diagnosis: z.string().min(1).max(1200),
  options: z.array(z.object({
    badge: z.string().max(40).optional(),
    title: z.string().min(1).max(160),
    summary: z.string().min(1).max(500),
    target: z.enum(['repair', 'prove', 'plan']),
    guidance: z.string().min(1).max(2000),
  })).min(1).max(6),
});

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

  api.get('/research/:id/next-options', (c) => {
    try {
      const id = c.req.param('id');
      const r = engine.research(id);
      const w = engine.working(id);
      const openIssues = engine.store.all<{ id: string; severity: string; category: string; location: string; description: string; required_repair: string }>(
        "SELECT id, severity, category, location, description, required_repair FROM issues WHERE research_id = ? AND status = 'OPEN' ORDER BY CASE severity WHEN 'CRITICAL' THEN 0 WHEN 'MAJOR' THEN 1 ELSE 2 END, created_at DESC LIMIT 6",
        id,
      );
      const options: NextOption[] = [];
      const topBlocking = openIssues.filter((i) => i.severity === 'CRITICAL' || i.severity === 'MAJOR').slice(0, 2);
      for (const [idx, issue] of topBlocking.entries()) {
        const loc = issue.location || issue.category;
        options.push({
          id: `issue_${idx}`,
          badge: issue.severity === 'CRITICAL' ? '核心卡点' : '关键缺口',
          title: `专门补全 ${loc}`,
          summary: issue.description.slice(0, 140) + (issue.description.length > 140 ? '…' : ''),
          target: 'repair',
          guidance: `集中攻克审稿指出的 ${issue.severity} 问题（${loc}）：${issue.required_repair || issue.description}. 不要泛泛重复已经证完的部分，直接给出这一块的严格推导或反例检验。`,
          source: 'local',
        });
      }
      if (w.selectedCandidate) {
        options.push({
          id: 'fresh_prove',
          badge: '换思路',
          title: '跳出当前草稿，换新方法重新求证',
          summary: `当前草稿已经修了 ${w.repairAttempts ?? 0} 次仍未通过审稿，改开一轮新求证避免在旧路径里原地打转。`,
          target: 'prove',
          guidance: '放弃之前反复修不通的局部路径，从已有已验证引理出发，尝试新的数学工具（例如换用局部赋值/同余约束、结构归纳、或计算反例筛查）重新构造主证明。',
          source: 'local',
        });
      }
      if (r.state === 'PARTIAL_RESULT' || openIssues.length > 0) {
        options.push({
          id: 'replan',
          badge: '拆小目标',
          title: '把卡住的大目标重新拆成更小的引理',
          summary: '让 Planner 重新审视现有进展和失败记录，把未解决的缺口拆成可逐个击破的小步骤。',
          target: 'plan',
          guidance: '基于目前已验证的引理和审稿指出的未证缺口，重新拆解研究计划：把最关键的一个未证子命题细分成可独立验证的更小引理，并明确每一步需要的计算或形式化检查。',
          source: 'local',
        });
      }
      const diagnosis = topBlocking.length
        ? `当前共有 ${openIssues.length} 条未关闭审稿意见，最主要的卡点在 ${topBlocking.map((i) => i.location || i.category).join('、')}。你可以点下面任意一条直接填入指导，或者让 AI 深度分析更多破局方向。`
        : `研究停在 ${r.state}（已修复 ${w.repairAttempts ?? 0} 次）。可以选一条下面的方向继续，或让 AI 深度分析下一步能做什么。`;
      return c.json({ diagnosis, options });
    } catch (e) { return fail(c, e, 404); }
  });

  api.post('/research/:id/suggest-next', async (c) => {
    try {
      const id = c.req.param('id');
      engine.research(id);
      const cfg = engine.config(id);
      const body = z.object({ provider: z.string().optional(), model: z.string().optional(), effort: z.string().optional() }).parse(await c.req.json().catch(() => ({})));
      const slot = body.provider
        ? { provider: body.provider, model: body.model, effort: body.effort }
        : (cfg.slots.find((s) => s.role === 'planner') ?? cfg.slots.find((s) => s.provider !== 'muse-email' && s.provider !== 'muse-handoff'));
      if (!slot) return fail(c, new Error('没有可用的自动对话模型来分析下一步'));
      const openIssues = engine.store.all<{ severity: string; location: string; description: string; required_repair: string }>(
        "SELECT severity, location, description, required_repair FROM issues WHERE research_id = ? AND status = 'OPEN' ORDER BY CASE severity WHEN 'CRITICAL' THEN 0 WHEN 'MAJOR' THEN 1 ELSE 2 END LIMIT 8",
        id,
      );
      const system = [
        'You are a mathematical research strategist inside MathLab Studio.',
        'The current research run has stopped or stalled. Propose 3 to 4 concrete, distinct next actions the AI harness can take next.',
        'Return ONLY valid JSON matching: {"diagnosis":"brief Chinese diagnosis (1-2 sentences)","options":[{"badge":"2-5字标签","title":"简短中文标题","summary":"一句话说明AI具体会做什么、为什么值得一试","target":"repair|prove|plan","guidance":"直接发给下一步AI的具体数学指令（中文或中英数学混合）"}]}',
        'Ground every option in the actual open issues and proved lemmas below. Be honest if the full conjecture likely needs a narrower subproblem or new mathematical tool.',
      ].join('\n');
      const prompt = [
        chat.context(id),
        openIssues.length ? `OPEN REVIEW ISSUES:\n${openIssues.map((i) => `- [${i.severity}] ${i.location}: ${i.description}\n  Required: ${i.required_repair}`).join('\n')}` : '',
        'Produce 3 to 4 concrete next-step options in JSON.',
      ].filter(Boolean).join('\n\n');
      const p = engine.registry.get(slot.provider);
      const res = await p.execute({ researchId: `suggest_${id}`, tag: `SUGGEST-${Date.now()}`, system, prompt, model: slot.model, effort: slot.effort, timeoutMs: 5 * 60_000 } as never);
      const raw = res.json ?? extractJson(res.text);
      const parsed = SuggestSchema.parse(raw);
      return c.json({
        diagnosis: parsed.diagnosis,
        model: res.reportedModel ?? slot.model ?? slot.provider,
        options: parsed.options.map((o, idx) => ({ id: `ai_${idx}`, badge: o.badge ?? 'AI 建议', ...o, source: 'ai' as const })),
      });
    } catch (e) { return fail(c, e); }
  });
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
