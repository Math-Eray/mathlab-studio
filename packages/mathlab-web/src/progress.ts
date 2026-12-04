/**
 * Human view of the research state machine: 15 internal states → 8 stages a person understands,
 * plus one plain-language sentence for "what is happening / what is blocking it / what to do".
 */
import { getLang } from './i18n';

export const L = (zh: string, en: string) => (getLang() === 'zh' ? zh : en);

export interface Stage { key: string; zh: string; en: string; zhHint: string; enHint: string; states: string[] }
export const STAGES: Stage[] = [
  { key: 'understand', zh: '理解问题', en: 'Understand', zhHint: '规划模型读题，固定定义、量词和假设，拆成小问题', enHint: 'Planner fixes definitions, quantifiers and hypotheses', states: ['CREATED', 'PLANNING'] },
  { key: 'literature', zh: '查文献', en: 'Literature', zhHint: '检索 arXiv、zbMATH 等数据库，并请 Muse 补充', enHint: 'Databases plus your Muse agent', states: ['LITERATURE_RESEARCH', 'WAITING_FOR_LITERATURE'] },
  { key: 'prove', zh: '写证明草稿', en: 'Draft proof', zhHint: '先写出候选证明初稿并粗查反例（尚未通过审稿）', enHint: 'Draft a candidate proof and check for counterexamples (unreviewed)', states: ['FORMALIZING_PROBLEM', 'PARALLEL_PROVING', 'CANDIDATE_SELECTION', 'COUNTEREXAMPLE_SEARCH'] },
  { key: 'review', zh: '审稿与修复', en: 'Review & repair', zhHint: '审稿模型严格挑错，未通过会持续修复或退回重写', enHint: 'Referee checks rigorously; failures trigger repair or rewrite', states: ['ADVERSARIAL_REVIEW', 'PROOF_REPAIR', 'LEMMA_PROVING', 'LEMMA_REVIEW'] },
  { key: 'lean', zh: 'Lean 验证', en: 'Lean', zhHint: '把证明写成 Lean 4，由内核机器检查', enHint: 'Machine-checked by the Lean kernel', states: ['FORMAL_VERIFICATION'] },
  { key: 'paper', zh: '论文与终审', en: 'Paper', zhHint: '写成论文，三个模型分别独立审稿', enHint: 'Written, then reviewed', states: ['MANUSCRIPT_GENERATION', 'FINAL_REVIEW'] },
  { key: 'novelty', zh: '原创性审核', en: 'Novelty', zhHint: '和已有文献比对，判断是否已知', enHint: 'Compared with known results', states: ['NOVELTY_AUDIT'] },
  { key: 'approve', zh: '你来确认', en: 'Approval', zhHint: '你确认后导出完整成果包', enHint: 'You approve the export', states: ['WAITING_FOR_HUMAN', 'READY_FOR_EXPORT', 'COMPLETED'] },
];
const stageOf = (state?: string | null) => STAGES.findIndex((s) => s.states.includes(state ?? ''));

export type StageStatus = 'done' | 'current' | 'blocked' | 'rework' | 'failed' | 'todo' | 'skipped';
export type Tone = 'run' | 'wait' | 'ok' | 'bad' | 'idle';

export interface Progress {
  stages: Array<{ stage: Stage; status: StageStatus; note?: string }>;
  currentIndex: number;
  fraction: number;           // 0..1 for the progress rail
  tone: Tone;
  headline: string;           // one sentence: what is happening / blocked
  detail?: string;            // why, in plain words
  action?: 'resume' | 'start' | 'handoff' | 'approve' | 'statement' | 'none';
  loops: string[];            // e.g. "修复 3 次"
}

const TERMINAL = new Set(['COMPLETED', 'PARTIAL_RESULT', 'STAGNATED', 'REFUTED', 'FAILED', 'BUDGET_EXCEEDED']);

export function computeProgress(r: { state: string; resume_state?: string | null; running?: boolean; status_note?: string | null; mode?: string; progress?: any; config?: any }): Progress {
  const p = r.progress ?? { visited: [], repairs: 0, finalRounds: 0, waiting: null, leanVerified: false };
  const parked = r.state === 'PAUSED' || r.state === 'WAITING_FOR_HUMAN';
  const effective = parked ? r.resume_state ?? r.state : r.state;
  // WAITING_FOR_HUMAN is also used for literature and handoff waits, so it does not show the approval step was reached.
  const visitedIdx = (p.visited as string[]).filter((s) => s !== 'WAITING_FOR_HUMAN').map(stageOf).filter((i) => i >= 0);
  const maxReached = Math.max(-1, ...visitedIdx);
  let cur = stageOf(effective);
  if (TERMINAL.has(r.state) && r.state !== 'COMPLETED') cur = stageOf(p.lastActive) >= 0 ? stageOf(p.lastActive) : Math.max(0, maxReached);
  if (r.state === 'COMPLETED') cur = STAGES.length - 1;
  if (cur < 0) cur = 0;
  const strict = (r.mode ?? r.config?.mode) === 'strict-formal';
  const leanVisited = (p.visited as string[]).includes('FORMAL_VERIFICATION');

  const tone: Tone = r.state === 'COMPLETED' ? 'ok' : r.state === 'REFUTED' || r.state === 'FAILED' ? 'bad'
    : parked || ['PARTIAL_RESULT', 'STAGNATED', 'BUDGET_EXCEEDED'].includes(r.state) ? 'wait' : r.running ? 'run' : r.state === 'CREATED' ? 'idle' : 'run';

  const stages = STAGES.map((stage, i) => {
    let status: StageStatus = 'todo';
    if (r.state === 'COMPLETED') status = 'done';
    else if (i < cur) status = stage.key === 'lean' && !leanVisited && !strict ? 'skipped' : 'done';
    else if (i === cur) status = r.state === 'REFUTED' || r.state === 'FAILED' ? 'failed' : tone === 'wait' ? 'blocked' : r.state === 'CREATED' && !r.running ? 'todo' : 'current';
    else if (i <= maxReached) status = 'rework'; // reached before, rejected and looped back
    let note: string | undefined;
    if (stage.key === 'review' && p.repairs) note = L(`修复 ${p.repairs} 次`, `${p.repairs} repairs`);
    if (stage.key === 'paper' && p.finalRounds > 1) note = L(`终审 ${p.finalRounds} 轮`, `${p.finalRounds} review rounds`);
    if (stage.key === 'lean' && p.leanVerified) note = L('内核已通过', 'kernel passed');
    if (stage.key === 'review' && r.state === 'REFUTED') note = L('找到反例', 'counterexample');
    return { stage, status, note };
  });
  const loops: string[] = [];
  if (cur < maxReached) loops.push(L(`从「${STAGES[maxReached]!.zh}」退回到「${STAGES[cur]!.zh}」`, `sent back from ${STAGES[maxReached]!.en} to ${STAGES[cur]!.en}`));

  const doneCount = stages.filter((s) => s.status === 'done' || s.status === 'skipped').length;
  const fraction = r.state === 'COMPLETED' ? 1 : Math.min(1, (doneCount + (stages[cur]?.status === 'current' ? 0.5 : 0)) / STAGES.length);
  const { headline, detail, action } = describe(r, p, cur);
  return { stages, currentIndex: cur, fraction, tone, headline, detail, action, loops };
}


const DOING: Record<string, [string, string]> = {
  CREATED: ['还没开始', 'Not started'],
  PLANNING: ['正在理解题目、拆解成小问题', 'Understanding and decomposing the problem'],
  LITERATURE_RESEARCH: ['正在检索文献数据库', 'Searching literature databases'],
  WAITING_FOR_LITERATURE: ['正在等 Muse 的文献报告', 'Waiting for the Muse literature report'],
  FORMALIZING_PROBLEM: ['正在把命题写成 Lean，并独立检查是否和原题一致', 'Writing the Lean statement and checking it matches'],
  PARALLEL_PROVING: ['正在写证明草稿', 'Drafting a candidate proof'],
  CANDIDATE_SELECTION: ['正在比较候选证明', 'Comparing candidate proofs'],
  COUNTEREXAMPLE_SEARCH: ['正在沙箱里做计算、找反例', 'Running sandboxed computations and counterexample search'],
  ADVERSARIAL_REVIEW: ['正在严格审稿、找错误', 'Refereeing the proof'],
  PROOF_REPAIR: ['正在针对审稿意见修复证明', 'Repairing the proof against the review'],
  LEMMA_PROVING: ['正在单独证明被指出问题的引理', 'Proving the flagged lemma on its own'],
  LEMMA_REVIEW: ['正在审查这个引理的新证明', 'Reviewing the new proof of the lemma'],
  FORMAL_VERIFICATION: ['正在写 Lean 证明并让内核检查', 'Writing the Lean proof and kernel-checking it'],
  MANUSCRIPT_GENERATION: ['正在撰写论文', 'Writing the paper'],
  FINAL_REVIEW: ['三个模型正在分别独立终审', 'Three models are reviewing independently'],
  NOVELTY_AUDIT: ['正在做原创性审核', 'Auditing novelty'],
  READY_FOR_EXPORT: ['正在导出成果包', 'Exporting the package'],
};

function describe(r: any, p: any, cur: number): { headline: string; detail?: string; action: Progress['action'] } {
  const w = p.waiting;
  const stage = STAGES[cur]!;
  const where = L(`「${stage.zh}」`, `“${stage.en}”`);
  if (r.state === 'COMPLETED') return { headline: L('研究完成，成果包已导出', 'Done — the research package is exported'), action: 'none' };
  if (r.state === 'REFUTED') return { headline: L('原命题被证伪：找到并验证了反例', 'The statement is false: a counterexample was verified'), detail: L('反例经过沙箱计算和审稿双重确认，部分成果包里有完整记录。', 'Confirmed by computation and the referee; see the partial package.'), action: 'none' };
  if (r.state === 'PARTIAL_RESULT') return { headline: L(`停在${where}，已导出部分成果`, `Stopped at ${where} with a partial package`), detail: L(`没有通过全部关卡${p.leanVerified ? '（Lean 验证已经通过，但三位终审没有全部给出通过）' : ''}。你可以在下面直接给 AI 指导并继续跑、打开对话讨论，或先把当前成果提交到 Git。`, `Not every gate passed${p.leanVerified ? ' (Lean passed, but not all three final reviews did)' : ''}. Give guidance to continue below, talk to the research, or commit the partial results to Git.`), action: 'none' };
  if (r.state === 'STAGNATED') return { headline: L(`在${where}连续几轮没有进展，已停止`, `No progress for several rounds at ${where}`), detail: L('已导出部分成果包。你可以在下面换一个数学方向继续跑，或先把现有进展提交到 Git。', 'A partial package was exported. Give a new direction to continue below, or commit the current progress to Git.'), action: 'none' };
  if (r.state === 'BUDGET_EXCEEDED') return { headline: L('用完了设定的预算，已停止', 'Budget used up'), detail: r.status_note ?? L('可以在下面追加额度继续，或先把阶段性成果提交到 Git。', 'Extend budget to continue below, or commit partial results to Git.'), action: 'none' };
  if (r.state === 'FAILED') return { headline: L('研究已取消或失败', 'Cancelled or failed'), detail: r.status_note ?? undefined, action: 'none' };
  if (r.state === 'CREATED') return { headline: L('准备好了，点「开始」让模型们开工', 'Ready — press Start'), action: 'start' };
  if (r.state === 'WAITING_FOR_HUMAN' && w?.kind === 'approval') return { headline: L('所有检查都完成了，等你确认导出', 'All checks done — waiting for your approval'), detail: L('看一下审稿和验证结果，满意就批准导出完整成果包。', 'Review the results, then approve the export.'), action: 'approve' };
  if (w?.kind === 'handoff' && /Formal statement|statement may not match/i.test(w.detail ?? '')) return { headline: L(`卡在${where}：需要你确认 Lean 命题是否和原题一致`, `Blocked at ${where}: confirm the Lean statement`), detail: w.detail, action: 'statement' };
  if (w?.kind === 'handoff') return { headline: L(`卡在${where}：在等${/muse/i.test(w.detail ?? '') ? ' Muse 回信' : '一个手动交接的回答'}`, `Blocked at ${where}: waiting for a handoff answer`), detail: /emailed to Muse/i.test(w.detail ?? '') ? L('请求已经发到你的 Muse 邮箱，收到回信会自动继续。', 'Emailed to your Muse; resumes automatically when it replies.') : L('把准备好的提示词交给对应应用，再把回答导入。', 'Run the prepared prompt and import the answer.'), action: 'handoff' };
  if (w?.kind === 'blocked' || r.state === 'PAUSED') {
    const note = String(w?.detail ?? r.status_note ?? '');
    const who = /codex|gpt/i.test(note) ? 'GPT' : /claude/i.test(note) ? 'Claude' : /antigravity|gemini|agy/i.test(note) ? 'Gemini' : /muse/i.test(note) ? 'Muse' : '';
    if (/USAGE_LIMIT|usage limit|session limit/i.test(note)) return { headline: L(`卡在${where}：${who || '某个模型'} 的订阅额度用完了`, `Blocked at ${where}: ${who || 'a model'} hit its usage limit`), detail: L(`${w?.resetsAt ? `预计 ${w.resetsAt} 恢复，` : ''}可以等恢复后点「继续」，也可以在下面换一个订阅。系统不会自己替换模型，也不会改用付费 API。`, `${w?.resetsAt ? `Resets ${w.resetsAt}. ` : ''}Resume after it resets, or switch subscription below. Nothing is substituted automatically and no paid API is used.`), action: 'resume' };
    if (/AUTH|sign in|log ?in/i.test(note)) return { headline: L(`卡在${where}：${who || '某个模型'} 需要重新登录`, `Blocked at ${where}: ${who || 'a model'} needs to sign in again`), detail: L('在终端里用官方 CLI 登录后点「继续」。', 'Sign in with the official CLI, then Resume.'), action: 'resume' };
    if (/paused by user/i.test(note)) return { headline: L(`你在${where}暂停了研究`, `You paused at ${where}`), action: 'resume' };
    return { headline: L(`停在${where}`, `Paused at ${where}`), detail: note || undefined, action: 'resume' };
  }
  const doing = DOING[r.state];
  if (r.state === 'ADVERSARIAL_REVIEW') {
    const rev = (r.config?.slots as Array<{ role?: string; model?: string; provider?: string }> | undefined)?.find((s) => s.role === 'reviewer');
    const who = rev?.model || rev?.provider;
    if (who) return { headline: L(`${who} 正在严格审稿、找错误`, `${who} is refereeing the proof`), action: 'none' };
  }
  return { headline: doing ? L(doing[0], doing[1]) : L(`正在进行${where}`, `Working on ${where}`), action: 'none' };
}
