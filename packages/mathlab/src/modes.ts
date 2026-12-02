/**
 * Research modes (Directive §23) — Phase 6. Every mode is a preset of the SAME research kernel's configuration; none is
 * a separate system. Modes the kernel cannot yet do differently are listed as unavailable with the reason, instead of
 * being shown as if they worked.
 */
export interface ResearchModePreset { id: string; zh: string; en: string; descriptionZh: string; descriptionEn: string; available: boolean; reason?: string; config: Record<string, unknown> }

export const RESEARCH_MODES: ResearchModePreset[] = [
  { id: 'quick-solve', zh: '快速求解', en: 'Quick Solve', descriptionZh: '一个模型先做，卡住才换；轮数和调用上限较小。', descriptionEn: 'One solver at a time, switching only when stuck; small round and call limits.', available: true,
    config: { mode: 'exploratory', solverStrategy: 'escalate', searchPolicy: 'v1-linear', budget: { maxRounds: 3, maxModelCalls: 40 } } },
  { id: 'deep-solve', zh: '深度求解', en: 'Deep Solve', descriptionZh: '多个模型并行独立求解；审稿不过时由调度器在局部修补、换路线和整体修补之间选择；按验证记录选模型。', descriptionEn: 'Solvers in parallel; after a failed review the scheduler chooses between local repair, another route and a full repair; models routed by verification record.', available: true,
    config: { mode: 'exploratory', solverStrategy: 'parallel', searchPolicy: 'best-first', routingPolicy: 'calibrated' } },
  { id: 'formal-proof', zh: '形式化证明', en: 'Formal Proof', descriptionZh: '必须有 Lean 证明；形式化命题由两家模型独立写出并核对等价，盲反译核对含义。', descriptionEn: 'A Lean proof is required; the formal statement is written independently twice and checked for equivalence, plus a blind back-translation.', available: true,
    config: { mode: 'strict-formal', formalAlignment: 'ai-reverse', independentFormalization: true, searchPolicy: 'best-first' } },
  { id: 'counterexample-search', zh: '反例搜索', en: 'Counterexample Search', descriptionZh: '', descriptionEn: '', available: false, reason: 'no separate disproof-first workflow yet; every study already checks claimed counterexamples in the sandbox' , config: {} },
  { id: 'open-problem', zh: '开放问题研究', en: 'Open Problem Research', descriptionZh: '', descriptionEn: '', available: false, reason: 'long-horizon multi-session planning is not implemented', config: {} },
  { id: 'literature', zh: '文献研究', en: 'Literature Research', descriptionZh: '', descriptionEn: '', available: false, reason: 'literature search runs inside every study; a literature-only study is not implemented', config: {} },
  { id: 'conjecture-discovery', zh: '猜想发现', en: 'Conjecture Discovery', descriptionZh: '', descriptionEn: '', available: false, reason: 'not implemented', config: {} },
  { id: 'paper-verification', zh: '论文审查', en: 'Paper Verification', descriptionZh: '', descriptionEn: '', available: false, reason: 'not implemented (needs PDF/claim extraction)', config: {} },
  { id: 'reproduction', zh: '研究复现', en: 'Research Reproduction', descriptionZh: '', descriptionEn: '', available: false, reason: 'exported packages can be checked with `mathlab verify-package`; re-running a study from a package is not implemented', config: {} },
  { id: 'autonomous', zh: '自主研究', en: 'Autonomous Research', descriptionZh: '', descriptionEn: '', available: false, reason: 'studies already run unattended within their budget; multi-study autonomy is not implemented', config: {} },
  { id: 'strategy-lab', zh: '策略实验室', en: 'Strategy Lab', descriptionZh: '评测并发布研究策略（不是一次研究）：见“策略实验室”页面。', descriptionEn: 'Evaluate and release research strategies (not a study): see the Strategy Lab page.', available: false, reason: 'not a study mode — use the Strategy Lab page / `mathlab strategy`', config: {} },
];

/** Preset config under the request's explicit fields (explicit wins; budgets merge). */
export function applyMode(id: string | undefined, explicit: Record<string, unknown>): Record<string, unknown> {
  const defined = Object.fromEntries(Object.entries(explicit).filter(([, v]) => v !== undefined));
  if (!id) return defined;
  const m = RESEARCH_MODES.find((x) => x.id === id);
  if (!m) throw new Error(`unknown research mode ${id}`);
  if (!m.available) throw new Error(`research mode "${m.en}" is not available: ${m.reason}`);
  const budget = { ...(m.config.budget as object ?? {}), ...((explicit.budget as object) ?? {}) };
  return { ...m.config, ...defined, budget };
}
