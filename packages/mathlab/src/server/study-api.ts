import { StatementTranslations, writeStatementTranslations } from '../memory/statement-translations.ts';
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
  recommended?: boolean;
  whyRecommended?: string;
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
      engine.research(id);
      const b = z.object({ arxivId: z.string().trim(), hint: z.string().max(400).optional() }).parse(await c.req.json());
      const cleanId = b.arxivId.replace(/^arXiv:/i, '');
      if (!/^\d{4}\.\d{4,5}(?:v\d+)?$/.test(cleanId)) return fail(c, new Error('Invalid arXiv identifier'));
      const htmlUrl = `https://arxiv.org/html/${cleanId}`;
      const absUrl = `https://arxiv.org/abs/${cleanId}`;
      const stripHtml = (raw: string) => {
        // Focus on the actual LaTeXML paper body (<article>) and drop arXiv page chrome, TOC, and feedback modals.
        const art = /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(raw)?.[1] ?? raw;
        return art
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
          .replace(/<header[\s\S]*?<\/header>/gi, ' ')
          .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
          .replace(/<div[^>]*class="[^"]*ltx_TOC[^"]*"[^>]*>[\s\S]*?<\/div>/gi, ' ')
          .replace(/<math\b[^>]*>[\s\S]*?<annotation[^>]*encoding="application\/x-tex"[^>]*>([\s\S]*?)<\/annotation>[\s\S]*?<\/math>/gi, ' $$$1$$ ')
          .replace(/<annotation[^>]*encoding="application\/x-tex"[^>]*>([\s\S]*?)<\/annotation>/gi, ' $$$1$$ ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCharCode(parseInt(h, 16)))
          .replace(/\s+/g, ' ').trim();
      };
      let fullTextAvailable = false;
      let text = '';
      let sourceUrl = htmlUrl;
      const resHtml = await fetch(htmlUrl, { headers: { 'user-agent': 'MathLabStudio/1.0' }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
      if (resHtml?.ok) {
        const body = await resHtml.text();
        if (body.length > 1500 && !/HTML is not available/i.test(body)) {
          fullTextAvailable = true;
          text = stripHtml(body);
        }
      }
      if (!text) {
        sourceUrl = absUrl;
        const resAbs = await fetch(absUrl, { headers: { 'user-agent': 'MathLabStudio/1.0' }, signal: AbortSignal.timeout(15_000) });
        if (!resAbs.ok) return fail(c, new Error(`arXiv returned HTTP ${resAbs.status}`), 502);
        const absBody = await resAbs.text();
        const m = /<blockquote class="abstract[^>]*>([\s\S]*?)<\/blockquote>/i.exec(absBody);
        text = stripHtml(m?.[1] ?? absBody).replace(/^Abstract:\s*/i, '');
      }
      // Pull extra keywords from this study's latest open blocking review issue so we land on the exact section/equations.
      const topIssue = engine.store.get<{ location: string; description: string; required_repair: string }>(
        "SELECT location, description, required_repair FROM issues WHERE research_id = ? AND status = 'OPEN' ORDER BY CASE severity WHEN 'CRITICAL' THEN 0 WHEN 'MAJOR' THEN 1 ELSE 2 END LIMIT 1",
        id,
      );
      const hintText = [b.hint ?? '', topIssue?.location ?? '', topIssue?.description ?? '', topIssue?.required_repair ?? ''].join(' ');
      const WIN = 3400;
      let excerpt = text.slice(0, WIN);
      if (text.length > WIN) {
        const terms = [...new Set((hintText.match(/p_?\d|Section\s*\d(?:\.\d)?|Sec\.\s*\d(?:\.\d)?|Theorem\s*\d|Lemma\s*\d|Proposition\s*\d|equation|denominator|formula/gi) ?? []))].slice(0, 10);
        // Prefer body sections (after Abstract/Introduction when available).
        const bodyStart = Math.max(0, text.search(/\b(?:2|3)\s+[A-Z]|\bSection\s*[23]\b|\b3\.1\b/i));
        let bestPos = bodyStart; let bestScore = -1;
        for (let pos = bodyStart; pos < text.length; pos += 400) {
          const win = text.slice(pos, pos + WIN);
          const low = win.toLowerCase();
          let score = terms.reduce((s, t) => s + (low.includes(t.toLowerCase()) ? 3 : 0), 0);
          score += Math.min(8, (win.match(/\$\$|\$/g) ?? []).length / 4); // prefer equation-dense sections
          if (score > bestScore) { bestScore = score; bestPos = pos; }
        }
        excerpt = text.slice(bestPos, bestPos + WIN);
      }
      return c.json({ ok: true, arxivId: cleanId, url: sourceUrl, fullTextAvailable, excerpt });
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
        const recFix = !missingPaperIssue && idx === 0 && (criticals === 0 || (w.repairAttempts ?? 0) < 4);
        options.push({
          id: `issue_${idx}`,
          badge: recFix ? '最推荐 · 定向补缺' : issue.severity === 'CRITICAL' ? '核心卡点' : '关键缺口',
          title: `专门补全 ${loc}`,
          summary: issue.description.slice(0, 140) + (issue.description.length > 140 ? '…' : ''),
          target: 'repair',
          guidance: `集中攻克审稿指出的 ${issue.severity} 问题（${loc}）：${issue.required_repair || issue.description}. 不要泛泛重复已经证完的部分，直接给出这一块的严格推导或反例检验。`,
          source: 'local',
          recommended: recFix,
          whyRecommended: recFix ? (criticals === 0 ? `零致命漏洞，只剩 ${majors} 个主要缺口，定向修复最容易一次过审。` : '当前修复次数不多，直接针对唯一核心卡点定向补洞胜率最高。') : undefined,
        });
      }
      if (w.selectedCandidate) {
        const recFresh = !missingPaperIssue && !options.some((o) => o.recommended) && ((w.repairAttempts ?? 0) >= 4 || r.state === 'STAGNATED');
        options.push({
          id: 'fresh_prove',
          badge: recFresh ? '最推荐 · 换新思路' : '换思路',
          title: '跳出当前草稿，换新方法重新求证',
          summary: `当前草稿已经修了 ${w.repairAttempts ?? 0} 次仍未通过审稿，改开一轮新求证避免在旧路径里原地打转。`,
          target: 'prove',
          guidance: '放弃之前反复修不通的局部路径，从已有已验证引理出发，尝试新的数学工具（例如换用局部赋值/同余约束、结构归纳、或计算反例筛查）重新构造主证明。',
          source: 'local',
          recommended: recFresh,
          whyRecommended: recFresh ? '旧草稿已反复卡住，继续原地微调收益很低，换一条新思路（或顺便在右侧换更强模型）胜率更高。' : undefined,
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
      const best = options.find((o) => o.recommended);
      const locList = topBlocking.map((i) => i.location || i.category).join('、');
      const diagnosis = best?.whyRecommended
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
