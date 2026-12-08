/**
 * Honest, evidence-grounded significance / contribution caliber assessment.
 * Computed deterministically from database state, formal verification, final reviews,
 * and novelty-report.json — never inflated by an LLM.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ResearchEngine } from '../engine/orchestrator.ts';
import type { Row } from '../memory/db.ts';

export type SignificanceTier = 'S' | 'A' | 'B' | 'C' | 'D';

export interface TheoremNoveltySummary {
  claimId: string;
  classification: string;
  methodNovelty?: string;
  impliedBy?: string;
}

export interface SignificanceAssessment {
  tier: SignificanceTier;
  labelZh: string;
  labelEn: string;
  headlineZh: string;
  headlineEn: string;
  detailZh: string;
  detailEn: string;
  benchmarkZh: string;
  benchmarkEn: string;
  nextStepZh: string;
  nextStepEn: string;
  formalVerified: boolean;
  finalReviewPassed: boolean;
  noveltyAudited: boolean;
  reclassification: string | null;
  theorems: TheoremNoveltySummary[];
  provedPartialLemmas?: Array<{ id: string; statement: string }>;
  discoveredBarriers?: string[];
}

const NOVEL_CLASSES = new Set(['NOVEL', 'POSSIBLY_NOVEL', 'NEW', 'ORIGINAL']);
const KNOWN_CLASSES = new Set(['KNOWN', 'IMPLIED_BY_KNOWN_RESULT', 'SPECIAL_CASE_OF_KNOWN', 'DUPLICATE', 'REPLICATION', 'EXPOSITION']);

export function assessSignificance(engine: ResearchEngine, id: string): SignificanceAssessment {
  const r = engine.research(id);
  const w = engine.working(id);
  const cfg = engine.config(id);

  const finals = engine.store.all<Row>(
    "SELECT slot, verdict FROM reviews WHERE research_id = ? AND kind = 'final' AND artifact_hash = ?",
    id,
    w.manuscript?.hash ?? '-',
  );
  const policy = cfg.finalReviewers ?? null;
  const strictTriple = finals.length === 3 && finals.every((f) => f.verdict === 'PASS');
  const finalReviewPassed = policy
    ? policy.length > 0 && policy.every((slot) => finals.some((f) => f.slot === slot && f.verdict === 'PASS'))
    : strictTriple;
  const formalVerified = !!w.formal?.verified;

  let report: { theorems?: Array<Record<string, unknown>>; suggestedReclassification?: string } | null = null;
  const noveltyPath = join(r.workspace, 'novelty', 'novelty-report.json');
  if (existsSync(noveltyPath)) {
    try { report = JSON.parse(readFileSync(noveltyPath, 'utf8')); } catch { report = null; }
  }

  const theorems: TheoremNoveltySummary[] = Array.isArray(report?.theorems)
    ? report.theorems.map((t) => ({
      claimId: String(t.claimId ?? 'Untitled claim'),
      classification: String(t.classification ?? 'UNKNOWN').toUpperCase(),
      methodNovelty: typeof t.methodNovelty === 'string' ? t.methodNovelty : undefined,
      impliedBy: typeof t.impliedBy === 'string' ? t.impliedBy : undefined,
    }))
    : [];

  const classes = theorems.length
    ? theorems.map((t) => t.classification)
    : (w.novelty?.classes ?? []).map((c) => String(c).toUpperCase());
  const noveltyAudited = Boolean(w.novelty || report);
  const rawReclass = w.novelty?.reclassification ?? report?.suggestedReclassification ?? null;
  const reclassification = rawReclass && rawReclass !== 'NONE' ? String(rawReclass) : null;

  const novelCount = classes.filter((c) => NOVEL_CLASSES.has(c)).length;
  const knownCount = classes.filter((c) => KNOWN_CLASSES.has(c)).length;

  if (r.state === 'REFUTED') {
    return {
      tier: 'B',
      labelZh: 'B 级 · 证伪 / 反例结论',
      labelEn: 'Tier B · Refutation / Counterexample',
      headlineZh: '命题被成功证伪，提供了明确的反例或不可行性边界',
      headlineEn: 'Conjecture refuted with an explicit counterexample or obstruction',
      detailZh: '在数学研究里，证伪一个看起来合理但实际错误的猜想同样有价值，可以避免后续路线走弯路。',
      detailEn: 'Refuting a plausible false conjecture is a useful negative result that rules out dead ends.',
      benchmarkZh: '大致相当于反例短注（Counterexample Note）或研究排雷记录；若原猜想在公开文献中尚未被证伪，可进一步核查发表价值。',
      benchmarkEn: 'Comparable to a counterexample note or obstruction memo; check whether the refuted statement is open in the literature.',
      nextStepZh: '核实反例在独立脚本/Lean 中的可复现性，并据此收紧或修正原命题条件。',
      nextStepEn: 'Verify the counterexample independently and tighten the hypotheses of the original conjecture.',
      formalVerified, finalReviewPassed, noveltyAudited, reclassification, theorems,
    };
  }

  if (!finalReviewPassed || !noveltyAudited) {
    const candRow = engine.store.get<{ json: string }>('SELECT json FROM candidates WHERE research_id = ? ORDER BY rowid DESC LIMIT 1', id);
    const cand = candRow ? (() => { try { return JSON.parse(candRow.json) as any; } catch { return null; } })() : null;
    const provedPartialLemmas: Array<{ id: string; statement: string }> = Array.isArray(cand?.lemmas)
      ? cand.lemmas
        .filter((l: any) => String(l?.status ?? '').toLowerCase() === 'proved' && typeof l?.statement === 'string' && l.statement.trim().length > 10)
        .slice(0, 6)
        .map((l: any, idx: number) => ({ id: String(l.id ?? `L${idx + 1}`), statement: String(l.statement).trim().slice(0, 260) }))
      : [];
    const discoveredBarriers: string[] = Array.isArray(cand?.approachesTried)
      ? cand.approachesTried
        .filter((a: any) => a?.failed && typeof a?.outcome === 'string' && a.outcome.trim().length > 15)
        .slice(0, 3)
        .map((a: any) => String(a.outcome).trim().slice(0, 220))
      : [];
    const isStoppedPartial = ['STAGNATED', 'PARTIAL_RESULT', 'BUDGET_EXCEEDED'].includes(r.state);
    return {
      tier: 'D',
      labelZh: isStoppedPartial ? 'D 级 · 主定理未证出（仅有阶段性部分成果）' : 'D 级 · 阶段性草稿 / 未完成核查',
      labelEn: isStoppedPartial ? 'Tier D · Main Theorem Unproved (Partial Progress Only)' : 'Tier D · Draft / Unaudited',
      headlineZh: isStoppedPartial
        ? (provedPartialLemmas.length
          ? `主命题尚未证出，但已证出 ${provedPartialLemmas.length} 条局部引理/充分条件${discoveredBarriers.length ? `，并定位了 ${discoveredBarriers.length} 处关键障碍` : ''}`
          : '主命题尚未证出，目前停留在探索与障碍排查阶段')
        : (!finalReviewPassed ? '尚未通过终审，目前属于阶段性研究草稿' : '已通过终审，但尚未完成原创性核查'),
      headlineEn: isStoppedPartial
        ? (provedPartialLemmas.length
          ? `Main conjecture not proved yet, but ${provedPartialLemmas.length} partial lemma(s)/sufficient conditions were proved`
          : 'Main conjecture not proved yet; currently exploratory partial progress')
        : (!finalReviewPassed ? 'Not yet passed final review — working draft' : 'Final review passed, awaiting novelty audit'),
      detailZh: isStoppedPartial
        ? '不能作为原猜想的完整证明发表；已证出的局部引理与障碍分析可作为科研笔记存档，本身通常不足以直接投稿，除非从中提炼出一个独立且前人未覆盖的子定理重新立项。'
        : (!finalReviewPassed
          ? '证明或论文尚未走完终审闭环，暂时无法评估最终发表含金量。'
          : '数学推理已通过审稿，但还未对照文献库检查是否已被前人证明，不能判断原创度。'),
      detailEn: isStoppedPartial
        ? 'Cannot be published as a proof of the original conjecture. Proved partial lemmas and barriers are useful research notes, but typically need to be reframed as a standalone narrowed theorem and audited before publication.'
        : (!finalReviewPassed
          ? 'The proof/manuscript has not cleared final review yet, so significance cannot be certified.'
          : 'The argument passed review, but has not been audited against the literature for originality.'),
      benchmarkZh: isStoppedPartial
        ? '能不能发表：目前不能直接发表（主定理未证出，且局部引理未做独立原创性核查与 Lean 验证）。适合先存 Git 作为科研笔记或下一步收窄命题的跳板。'
        : '当前定位：过程性草稿 / 半成品记录。',
      benchmarkEn: isStoppedPartial
        ? 'Publishability: Not publishable as-is (main theorem unproved; partial lemmas unaudited). Archive to Git or spin off a narrowed subproblem.'
        : 'Current standing: work-in-progress draft.',
      nextStepZh: isStoppedPartial
        ? '如果已经连续多轮卡在主定理核心，不建议继续盲目点拆小目标烧额度；建议先存 Git 止损，再挑一条有价值的局部条件或子类另开新研究（把新命题设为可完整证完的定理）。'
        : (!finalReviewPassed ? '先补齐剩余审稿缺口并跑完终审。' : '运行原创性审核（Novelty Audit）确认哪些结论是新的。'),
      nextStepEn: isStoppedPartial
        ? 'If stuck for multiple rounds on a hard open conjecture, archive to Git and spin off a narrowed, provable subproblem as a new study.'
        : (!finalReviewPassed ? 'Close remaining review issues and complete final review.' : 'Run the novelty audit to separate known vs. new claims.'),
      formalVerified, finalReviewPassed, noveltyAudited, reclassification, theorems,
      provedPartialLemmas,
      discoveredBarriers,
    };
  }

  // Novelty audit ran + final review passed.
  if (!reclassification && novelCount > 0 && knownCount === 0 && formalVerified) {
    return {
      tier: 'S',
      labelZh: 'S 级 · 强形式化原创研究候选',
      labelEn: 'Tier S · Formally Verified Original Candidate',
      headlineZh: '主结论未见文献覆盖，且通过了 Lean 4 机器验证与终审',
      headlineEn: 'No prior match found in audited databases, plus Lean 4 verification and final review PASS',
      detailZh: '在当前检索范围内未发现等价前人结果，且证明已经过 Lean 4 内核验证，是平台能产出的最高可信度成果。',
      detailEn: 'No equivalent prior theorem was found within audited coverage, and the proof is machine-checked in Lean 4.',
      benchmarkZh: '大致具备 arXiv 预印本或专业数学期刊投稿候选潜力（仍须人类研究者做最终人工查重与同行评审）。',
      benchmarkEn: 'Candidate for an arXiv preprint or journal submission after human literature verification and peer review.',
      nextStepZh: '人工复核形式化命题与自然语言命题的对齐，并请领域同行再做一次独立查重后决定是否投稿。',
      nextStepEn: 'Manually check formal-to-natural alignment and perform an independent human literature check before submission.',
      formalVerified, finalReviewPassed, noveltyAudited, reclassification, theorems,
    };
  }

  if (!reclassification && novelCount > 0 && knownCount === 0) {
    return {
      tier: 'A',
      labelZh: 'A 级 · 潜在原创研究结果（未形式化）',
      labelEn: 'Tier A · Potential Original Result (Unformalized)',
      headlineZh: '主结论在检索范围内可能是新的，且通过了终审，但缺少 Lean 4 机器验证',
      headlineEn: 'Main claims appear potentially novel in audited coverage and passed review, but lack Lean 4 verification',
      detailZh: 'AI 终审认为论证完整，且未在检索文献中找到直接蕴含它的前人定理；但因为未经 Lean 4 验证，仍存在人工复核前不可忽略的细微漏洞风险。',
      detailEn: 'AI referees passed the argument and found no direct prior match, but without Lean 4 verification subtle gaps remain possible.',
      benchmarkZh: '大致相当于潜在的 arXiv 预印本 / 数学短文候选；补齐 Lean 验证或人类专家逐行核验后含金量会明显提升。',
      benchmarkEn: 'Comparable to a potential arXiv preprint or short research note; formal verification or expert line-by-line checking would substantially strengthen it.',
      nextStepZh: '建议补跑 Lean 4 形式化验证（或做完整人工逐行校对）并进行更广范围的文献查重。',
      nextStepEn: 'Add Lean 4 formal verification (or thorough human line-by-line checking) and broaden the literature search.',
      formalVerified, finalReviewPassed, noveltyAudited, reclassification, theorems,
    };
  }

  if (reclassification === 'ALTERNATIVE_PROOF' || (novelCount > 0 && knownCount > 0)) {
    const novelNames = theorems.filter((t) => NOVEL_CLASSES.has(t.classification)).map((t) => t.claimId);
    const knownNames = theorems.filter((t) => KNOWN_CLASSES.has(t.classification)).map((t) => t.claimId);
    return {
      tier: 'B',
      labelZh: 'B 级 · 新证法 / 局部新命题（短注或技术报告级）',
      labelEn: 'Tier B · Alternative Proof / Narrow New Proposition',
      headlineZh: novelNames.length
        ? `主体结论已由前人覆盖（${knownNames.length} 条已知），但给出了更清晰的自洽证法及 ${novelNames.length} 条局部潜在新命题`
        : '主体结论本身是已知的，主要价值在于给出了不同的自洽证法或整理',
      headlineEn: novelNames.length
        ? `Main result is implied by prior work (${knownNames.length} known), with a cleaner self-contained proof and ${novelNames.length} narrow possibly-novel proposition(s)`
        : 'Main result is known; contribution lies in an alternative self-contained proof',
      detailZh: formalVerified
        ? '证明已通过 Lean 4 验证，逻辑可靠性很高，但因为主体定理已被前人涵盖，原创度主要集中在局部命题或证法本身。'
        : '证明已通过终审，但未做 Lean 4 形式化；主体结论可由前人定理特化/推得，因此不适合把主定理包装成原创突破。',
      detailEn: formalVerified
        ? 'The proof is Lean-verified, so rigor is high, though originality is confined to the proof method or a narrow sub-claim.'
        : 'The argument passed review (without Lean formalization), but the main theorem follows from prior work and should not be framed as a new breakthrough.',
      benchmarkZh: '大致相当于：本科科研/课程项目报告、技术短注（Note）、或冲击更大开放问题前的热身引理；通常不足以单独投主流原创期刊。',
      benchmarkEn: 'Comparable to an undergraduate research / technical note, an expository verification, or a stepping-stone lemma — usually not sufficient on its own for an original research journal paper.',
      nextStepZh: '如果想大幅提高含金量，不要停留在前人定理的特例上，可以沿着这条工具去攻克前人尚未覆盖的剩余类/开放情形，并加上 Lean 4 形式化。',
      nextStepEn: 'To substantially raise impact, move beyond specializations of known families to attack genuinely uncovered cases or open regimes, and formalize in Lean 4.',
      formalVerified, finalReviewPassed, noveltyAudited, reclassification, theorems,
    };
  }

  return {
    tier: 'C',
    labelZh: 'C 级 · 已知结果复现 / 文献核验级',
    labelEn: 'Tier C · Replication / Exposition of Known Result',
    headlineZh: '主要结论均已被现有文献涵盖，属于复现、特化或整理性工作',
    headlineEn: 'Main claims are covered by existing literature — replication or exposition',
    detailZh: formalVerified
      ? '虽然结论已知，但完成了 Lean 4 形式化验证，仍有不错的工程化/形式化库（如 Mathlib 风格）参考价值。'
      : '结论已由前人给出且未形式化，主要价值在于把细节补全、验证无误，作为自己后续研究的可靠基石。',
    detailEn: formalVerified
      ? 'Although mathematically known, the Lean 4 formalization still has concrete formalization value.'
      : 'The result is known and unformalized; its main value is as a verified learning note or foundation for follow-up work.',
    benchmarkZh: '大致相当于：高质量学习复现笔记 / 文献验证记录，不适合作为原创研究论文投稿。',
    benchmarkEn: 'Comparable to a rigorous study/replication note — not suitable as an original research submission.',
    nextStepZh: '把这份已验证的结论沉淀到经验库，以此为基础转向真正尚未解决的开放子问题。',
    nextStepEn: 'Save the verified lemmas as building blocks and pivot to an open subproblem not covered by prior papers.',
    formalVerified, finalReviewPassed, noveltyAudited, reclassification, theorems,
  };
}

export function renderSignificanceMarkdown(s: SignificanceAssessment): string {
  const lines = [
    '## Contribution & Significance Assessment (成果含金量评估)',
    '',
    `- **Rating / 评级**: ${s.labelZh} (${s.labelEn})`,
    `- **Summary / 一句话定位**: ${s.headlineZh}`,
    `- **Caliber / 大致水平**: ${s.benchmarkZh}`,
    `- **Basis / 评估依据**: ${s.detailZh}`,
    `- **How to raise impact / 提升建议**: ${s.nextStepZh}`,
  ];
  if (s.theorems.length) {
    lines.push('', '### Claim-by-claim novelty breakdown (逐条结论原创度)', '');
    for (const t of s.theorems) {
      lines.push(`- **${t.claimId}** — \`${t.classification}\`${t.methodNovelty ? ` · ${t.methodNovelty}` : ''}`);
    }
  }
  if (s.provedPartialLemmas?.length) {
    lines.push('', '### Partial results proved so far (目前已证出的阶段性引理)', '');
    for (const l of s.provedPartialLemmas) lines.push(`- **${l.id}**: ${l.statement}`);
  }
  if (s.discoveredBarriers?.length) {
    lines.push('', '### Discovered mathematical barriers (已探明的主要障碍)', '');
    for (const b of s.discoveredBarriers) lines.push(`- ${b}`);
  }
  return lines.join('\n');
}
