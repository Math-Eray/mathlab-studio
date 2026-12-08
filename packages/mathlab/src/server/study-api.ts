import { StatementTranslations, writeStatementTranslations } from '../memory/statement-translations.ts';
/** Per-study routes: talk to the research, researcher guidance, next-step options, and what knowledge/strategy the study actually uses. */
import type { Hono } from 'hono';
import { z } from 'zod';
import type { ResearchEngine } from '../engine/orchestrator.ts';
import { StudyChat } from '../engine/chat.ts';
import { matchSkills } from '../skills.ts';
import { loadRegistry } from '../evolution/release.ts';
import { extractJson } from '../util/core.ts';
import { fetchArxivExcerpt } from '../literature/arxiv-text.ts';

export interface NextOption {
  id: string;
  badge: string;
  title: string;
  summary: string;
  target: 'repair' | 'prove' | 'plan';
  guidance: string;
  source: 'local' | 'ai';
  recommended?: boolean;
  whyRecommended?: string;
}

const SuggestSchema = z.object({
  diagnosis: z.string().min(1).max(1600),
  feasibility: z.enum(['VIABLE', 'NARROW_SUBPROBLEM', 'STOP_AND_SALVAGE']).optional(),
  honestVerdict: z.string().max(1600).optional(),
  salvage: z.object({
    worthPublishing: z.enum(['YES_AS_NOTE', 'NEEDS_NARROWING', 'NO_ARCHIVE_ONLY']),
    summary: z.string().max(1200),
    narrowedTitle: z.string().max(240).optional(),
    narrowedStatement: z.string().max(4000).optional(),
  }).optional(),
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
  api.put('/research/:id/statement-translations', async (c) => {
    try {
      const r = engine.research(c.req.param('id'));
      const translations = StatementTranslations.parse(await c.req.json());
      writeStatementTranslations(engine.store, r.id, r.statement_hash, translations);
      return c.json(translations);
    } catch (e) { return fail(c, e); }
  });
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

  api.post('/research/:id/fetch-arxiv', async (c) => {
    try {
      const id = c.req.param('id');
      const r = engine.research(id);
      const b = z.object({ arxivId: z.string().trim(), hint: z.string().max(400).optional() }).parse(await c.req.json());
      const topIssue = engine.store.get<{ location: string; description: string; required_repair: string }>(
        "SELECT location, description, required_repair FROM issues WHERE research_id = ? AND status = 'OPEN' ORDER BY CASE severity WHEN 'CRITICAL' THEN 0 WHEN 'MAJOR' THEN 1 ELSE 2 END LIMIT 1",
        id,
      );
      const hintText = [r.statement, b.hint ?? '', topIssue?.location ?? '', topIssue?.description ?? '', topIssue?.required_repair ?? ''].join(' ');
      const res = await fetchArxivExcerpt(b.arxivId, hintText, { maxChars: 3500 });
      return c.json({ ok: true, ...res });
    } catch (e) { return fail(c, e, 502); }
  });

  api.get('/research/:id/proof-status', (c) => {
    try {
      const id = c.req.param('id');
      const r = engine.research(id);
      const w = engine.working(id);
      const candRow = w.selectedCandidate
        ? engine.store.get<{ id: string; status: string; json: string }>('SELECT id, status, json FROM candidates WHERE id = ?', w.selectedCandidate)
        : engine.store.get<{ id: string; status: string; json: string }>('SELECT id, status, json FROM candidates WHERE research_id = ? ORDER BY rowid DESC LIMIT 1', id);
      const cand = candRow ? (JSON.parse(candRow.json) as Record<string, any>) : null;
      const revRow = engine.store.get<{ id: string; verdict: string; json: string }>("SELECT id, verdict, json FROM reviews WHERE research_id = ? AND kind = 'adversarial' ORDER BY rowid DESC LIMIT 1", id)
        ?? engine.store.get<{ id: string; verdict: string; json: string }>('SELECT id, verdict, json FROM reviews WHERE research_id = ? ORDER BY rowid DESC LIMIT 1', id);
      const rev = revRow ? (JSON.parse(revRow.json) as Record<string, any>) : null;

      const rawSteps: Array<Record<string, any>> = Array.isArray(cand?.steps) ? cand.steps : [];
      const steps = rawSteps.map((s, idx) => ({
        id: String(s.id ?? `S${idx + 1}`),
        statement: String(s.statement ?? s.claim ?? s.description ?? '').slice(0, 260),
        status: String(s.status ?? 'UNKNOWN').toUpperCase(),
      }));
      const provedSteps = steps.filter((s) => ['PROVED', 'VERIFIED', 'ESTABLISHED', 'COMPUTED'].includes(s.status));
      const unprovedSteps = steps.filter((s) => !['PROVED', 'VERIFIED', 'ESTABLISHED', 'COMPUTED'].includes(s.status));
      const obligations: string[] = Array.isArray(cand?.unresolvedObligations)
        ? cand.unresolvedObligations.map((x: unknown) => (typeof x === 'string' ? x : String((x as any)?.statement ?? (x as any)?.description ?? JSON.stringify(x)))).filter(Boolean)
        : [];
      const limitations: string[] = Array.isArray(cand?.knownLimitations)
        ? cand.knownLimitations.map((x: unknown) => String(x)).filter(Boolean)
        : (typeof cand?.knownLimitations === 'string' && cand.knownLimitations.trim() ? [cand.knownLimitations.trim()] : []);
      const approaches: Array<{ approach: string; outcome: string }> = Array.isArray(cand?.approachesTried)
        ? cand.approachesTried.slice(0, 6).map((a: any) => ({ approach: String(a.approach ?? ''), outcome: String(a.outcome ?? '') })).filter((a) => a.approach || a.outcome)
        : [];
      const revIssues: Array<{ severity: string; location: string; description: string; requiredRepair: string }> = Array.isArray(rev?.issues)
        ? rev.issues
            .filter((i: any) => i.severity === 'CRITICAL' || i.severity === 'MAJOR')
            .map((i: any) => ({
              severity: String(i.severity),
              location: String(i.location ?? i.category ?? ''),
              description: String(i.description ?? '').slice(0, 280),
              requiredRepair: String(i.requiredRepair ?? i.required_repair ?? '').slice(0, 220),
            }))
        : [];

      const verdictOnStatement = cand?.verdictOnStatement ? String(cand.verdictOnStatement) : null;
      const reviewVerdict = revRow?.verdict ?? null;
      const leanVerified = !!w.formal?.verified;
      const criticalCount = revIssues.filter((i) => i.severity === 'CRITICAL').length;
      const majorCount = revIssues.filter((i) => i.severity === 'MAJOR').length;

      // Honest structural progress % (not a probability of solving).
      let pct = 0;
      let tier: 'complete' | 'almost' | 'partial' | 'early' | 'refuted' = 'early';
      let headline = '还没有产出候选证明，正在前期准备或求证中。';
      if (r.state === 'REFUTED' || verdictOnStatement === 'DISPROVED') {
        pct = 100; tier = 'refuted';
        headline = '已找到反例并证伪原猜想（原命题不成立）。';
      } else if (r.state === 'COMPLETED' || (reviewVerdict === 'PASS' && criticalCount === 0 && majorCount === 0 && obligations.length === 0)) {
        pct = leanVerified ? 100 : 90; tier = 'complete';
        headline = leanVerified ? '主命题已完成证明并通过 Lean 内核验证。' : '主证明已通过严格审稿（探索模式未做 Lean 形式化）。';
      } else if (cand) {
        const stepRatio = steps.length > 0 ? provedSteps.length / steps.length : (verdictOnStatement === 'PROVED' ? 0.75 : 0.35);
        const cap = criticalCount > 0 || verdictOnStatement === 'PARTIAL' ? 75 : majorCount > 0 ? 85 : 90;
        pct = Math.max(10, Math.min(cap, Math.round(stepRatio * 100)));
        if (criticalCount === 0 && majorCount <= 1 && obligations.length === 0 && verdictOnStatement === 'PROVED') {
          tier = 'almost';
          headline = `主体证明已基本成型，仅剩 ${majorCount} 处主要细节待修补即可过审。`;
        } else {
          tier = 'partial';
          const parts: string[] = [];
          if (steps.length > 0) parts.push(`步骤已证 ${provedSteps.length}/${steps.length}`);
          if (criticalCount > 0) parts.push(`${criticalCount} 个致命漏洞`);
          if (majorCount > 0) parts.push(`${majorCount} 个主要缺口`);
          if (obligations.length > 0) parts.push(`${obligations.length} 项未证义务`);
          headline = `目前属于阶段性进展（${parts.join(' · ') || verdictOnStatement || '未通过审稿'}），距离完整证明还需补齐右侧列出的核心缺口。`;
        }
      }

      return c.json({
        hasCandidate: !!cand,
        verdictOnStatement,
        reviewVerdict,
        leanVerified,
        pct,
        tier,
        headline,
        counts: { totalSteps: steps.length, provedSteps: provedSteps.length, unprovedSteps: unprovedSteps.length, critical: criticalCount, major: majorCount, obligations: obligations.length },
        proved: provedSteps.slice(0, 8),
        unproved: unprovedSteps.slice(0, 8),
        obligations: obligations.slice(0, 8),
        limitations: limitations.slice(0, 4),
        approaches: approaches.slice(0, 4),
        blockingIssues: revIssues.slice(0, 6),
      });
    } catch (e) { return fail(c, e, 404); }
  });

  api.get('/research/:id/next-options', (c) => {
    try {
      const id = c.req.param('id');
      const r = engine.research(id);
      const w = engine.working(id);
      let openIssues = engine.store.all<{ id: string; severity: string; category: string; location: string; description: string; required_repair: string }>(
        "SELECT id, severity, category, location, description, required_repair FROM issues WHERE research_id = ? AND status = 'OPEN' ORDER BY CASE severity WHEN 'CRITICAL' THEN 0 WHEN 'MAJOR' THEN 1 ELSE 2 END, created_at DESC LIMIT 6",
        id,
      );
      if (!openIssues.length) {
        const revRow = engine.store.get<{ json: string }>("SELECT json FROM reviews WHERE research_id = ? AND kind = 'adversarial' ORDER BY rowid DESC LIMIT 1", id);
        const rev = revRow ? (JSON.parse(revRow.json) as { issues?: Array<any> }) : null;
        openIssues = (rev?.issues ?? [])
          .filter((i) => i.severity === 'CRITICAL' || i.severity === 'MAJOR')
          .slice(0, 6)
          .map((i, idx) => ({
            id: String(i.id ?? `rev_iss_${idx}`),
            severity: String(i.severity),
            category: String(i.category ?? 'issue'),
            location: String(i.location ?? i.category ?? ''),
            description: String(i.description ?? ''),
            required_repair: String(i.requiredRepair ?? i.required_repair ?? ''),
          }));
      }
      const options: NextOption[] = [];
      const topBlocking = openIssues.filter((i) => i.severity === 'CRITICAL' || i.severity === 'MAJOR').slice(0, 2);
      const criticals = openIssues.filter((i) => i.severity === 'CRITICAL').length;
      const majors = openIssues.filter((i) => i.severity === 'MAJOR').length;
      const missingPaperIssue = topBlocking.find((i) => /obtain the actual text|read.*paper|arXiv:\d{4}\.\d+|transcribe.*formula|bibliographic|verify it from the paper/i.test(`${i.description} ${i.required_repair}`));
      const coreUnproved = topBlocking.some(
        (i) => i.severity === 'CRITICAL' && /original statement.*not proved|not a proof of the frozen statement|main (?:theorem|claim|result).*(?:not proved|unproved)|unresolvedobligations|no counterexample is given|only unconditional upper bound|does not prove the frozen statement/i.test(`${i.location} ${i.description}`),
      );
      const stopLoss = coreUnproved && ((w.round ?? 1) >= 3 || (w.repairAttempts ?? 0) >= 6);
      const repairExhausted = (w.repairAttempts ?? 0) >= 4 || (r.state === 'STAGNATED' && (w.repairAttempts ?? 0) >= 2);
      if (missingPaperIssue) {
        const arxiv = /arXiv:\d{4}\.\d+(?:v\d+)?/i.exec(`${missingPaperIssue.description} ${missingPaperIssue.required_repair}`)?.[0];
        options.push({
          id: 'supply_paper',
          badge: '最推荐 · 补原文',
          title: arxiv ? `贴入 ${arxiv} 相关原文公式后再继续修复` : '贴入所缺论文的原文公式后再继续修复',
          summary: '当前模型在离线沙箱里无法联网读取这篇论文原文，空点重跑没法破局；把论文对应定理/公式贴进下面输入框再继续修复，过审胜率最高。',
          target: 'repair',
          guidance: `以下是已核对的${arxiv ? ` ${arxiv}` : '论文'}原文公式与条件（请据此直接补齐 ${missingPaperIssue.location || '缺口'}，不要凭空猜测）：\n[请把论文里的具体公式/定理粘贴到这里]`,
          source: 'local',
          recommended: true,
          whyRecommended: criticals === 0 ? `只剩 ${majors} 个缺原文核对的 MAJOR 问题，数学主体已基本就绪，补上原文直接过审概率最高。` : '离线模型读不到外部论文全文，先补原文比盲目重跑有效得多。',
        });
      }
      for (const [idx, issue] of topBlocking.entries()) {
        if (missingPaperIssue && issue.id === missingPaperIssue.id) continue;
        const loc = issue.location || issue.category;
        const recFix = !missingPaperIssue && !coreUnproved && !repairExhausted && idx === 0;
        options.push({
          id: `issue_${idx}`,
          badge: recFix ? '最推荐 · 定向补缺' : issue.severity === 'CRITICAL' ? '核心卡点（慎点修旧稿）' : '关键缺口',
          title: `专门补全 ${loc}`,
          summary: issue.description.slice(0, 140) + (issue.description.length > 140 ? '…' : ''),
          target: 'repair',
          guidance: `集中攻克审稿指出的 ${issue.severity} 问题（${loc}）：${issue.required_repair || issue.description}. 不要泛泛重复已经证完的部分，直接给出这一块的严格推导或反例检验。`,
          source: 'local',
          recommended: recFix,
          whyRecommended: recFix ? (criticals === 0 ? `零致命漏洞，只剩 ${majors} 个主要缺口，定向修复最容易一次过审。` : '当前修复次数不多，直接针对唯一局部卡点定向补洞胜率最高。') : undefined,
        });
      }
      if (w.selectedCandidate) {
        const recFresh = !missingPaperIssue && !stopLoss && !options.some((o) => o.recommended) && (coreUnproved || repairExhausted || r.state === 'STAGNATED') && (w.round ?? 1) < 2;
        options.push({
          id: 'fresh_prove',
          badge: recFresh ? '最推荐 · 换新思路' : '换思路',
          title: '跳出当前草稿，换新方法重新求证',
          summary: coreUnproved
            ? '当前致命缺口是主定理本身尚未证出，在旧草稿上继续修补容易原地打转；建议直接换一条新证明路线或转向系统反例搜索。'
            : `当前草稿已经修了 ${w.repairAttempts ?? 0} 次仍未通过审稿，改开一轮新求证避免在旧路径里原地打转。`,
          target: 'prove',
          guidance: '放弃之前反复修不通的旧草稿路径，从已验证引理出发，彻底更换证明思路（例如换用更强的结构定理、全局诱导/势能方法，或写 Python 脚本做系统反例搜索）。',
          source: 'local',
          recommended: recFresh,
          whyRecommended: recFresh
            ? (coreUnproved
              ? '当前致命缺口不是局部小步骤，而是主定理核心本身尚未证出；继续点「定向补全」容易卡死，建议直接跳出旧草稿换新思路（或点「拆小目标」重新规划）。'
              : '旧草稿已连续多轮停滞，继续原地微调收益很低，换一条新思路（或顺便在右侧换更强模型）破局概率更高。')
            : undefined,
        });
      }
      if (r.state === 'PARTIAL_RESULT' || openIssues.length > 0) {
        const recPlan = !missingPaperIssue && !stopLoss && !options.some((o) => o.recommended) && (coreUnproved || repairExhausted || r.state === 'STAGNATED');
        options.push({
          id: 'replan',
          badge: recPlan ? '最推荐 · 拆小目标' : '拆小目标',
          title: '把卡住的大目标重新拆成更小的引理',
          summary: '让 Planner 重新审视现有进展和失败记录，把未解决的缺口拆成可逐个击破的小步骤。',
          target: 'plan',
          guidance: '基于目前已验证的引理和审稿指出的未证缺口，重新拆解研究计划：把最关键的一个未证子命题细分成可独立验证的更小引理，并明确每一步需要的计算或形式化检查。',
          source: 'local',
          recommended: recPlan,
          whyRecommended: recPlan ? '已尝试多轮求证仍未攻克核心目标，建议让 Planner 重新拆解为可逐个验证的小引理或先明确反例搜索方案。' : undefined,
        });
      }
      options.sort((a, b) => Number(!!b.recommended) - Number(!!a.recommended));
      const best = options.find((o) => o.recommended);
      const locList = topBlocking.map((i) => i.location || i.category).join('、');
      const diagnosis = stopLoss
        ? `⚠️ 建议止损：已尝试 ${w.round ?? 1} 轮 / 修复 ${w.repairAttempts ?? 0} 次，主定理核心仍未证出（${criticals} 致命）。对这类高难开放猜想继续点「拆小目标」或重跑大概率只会空耗 token——建议先看下方「成果含金量评估」里的已证部分引理、打包存 Git，再把范围收窄成一个可完整证完的子命题另开新研究。`
        : best?.whyRecommended
          ? `当前共 ${openIssues.length} 条未关闭审稿意见（${criticals} 致命 / ${majors} 主要${locList ? `，卡点：${locList}` : ''}）。建议优先选标「最推荐」的方案：${best.whyRecommended}`
          : topBlocking.length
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
        'You are a candid, rigorous mathematical research advisor inside MathLab Studio.',
        'The current research run has stopped or stalled. Give the user an honest, direct assessment in Chinese:',
        '1) Is there genuinely a concrete, realistic mathematical route left to prove/refute the full frozen statement, or is it a famous/hard open problem where further retries will just burn tokens?',
        '2) If the full statement is unlikely to be proved, evaluate what has ALREADY been proved so far: is it worth organizing into a publishable note/paper, or can we extract a crisp, narrowed, provable theorem statement to start a new study and finish cleanly?',
        '3) Propose 2 to 4 concrete next-step options if the user still wants to try.',
        'Return ONLY valid JSON matching: {"diagnosis":"brief Chinese diagnosis (1-2 sentences)","feasibility":"VIABLE|NARROW_SUBPROBLEM|STOP_AND_SALVAGE","honestVerdict":"像导师一样坦诚的中文判断：到底还有没有真实可行路线，还是应该止损","salvage":{"worthPublishing":"YES_AS_NOTE|NEEDS_NARROWING|NO_ARCHIVE_ONLY","summary":"目前已证出哪些有意义的结论/计算验证/障碍，以及它们本身能不能发表","narrowedTitle":"可选：若建议收窄成可证完的新题，给出简洁标题","narrowedStatement":"可选：给出完整、严谨、可独立证明的新命题陈述（英文数学陈述）"},"options":[{"badge":"2-5字标签","title":"简短中文标题","summary":"一句话说明AI具体会做什么、为什么值得一试","target":"repair|prove|plan","guidance":"直接发给下一步AI的具体数学指令（中文或中英数学混合）"}]}',
        'Ground every judgment in the actual open issues, round count, and proved lemmas below. Never hype or invent progress.',
      ].join('\n');
      const prompt = [
        chat.context(id),
        openIssues.length ? `OPEN REVIEW ISSUES:\n${openIssues.map((i) => `- [${i.severity}] ${i.location}: ${i.description}\n  Required: ${i.required_repair}`).join('\n')}` : '',
        'Give your candid feasibility verdict, salvage/publishability assessment, and concrete next-step options in JSON.',
      ].filter(Boolean).join('\n\n');
      const p = engine.registry.get(slot.provider);
      const res = await p.execute({ researchId: `suggest_${id}`, tag: `SUGGEST-${Date.now()}`, system, prompt, model: slot.model, effort: slot.effort, timeoutMs: 5 * 60_000 } as never);
      const raw = res.json ?? extractJson(res.text);
      const parsed = SuggestSchema.parse(raw);
      return c.json({
        diagnosis: parsed.diagnosis,
        feasibility: parsed.feasibility,
        honestVerdict: parsed.honestVerdict,
        salvage: parsed.salvage,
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
