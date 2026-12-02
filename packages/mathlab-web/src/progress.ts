/**
 * Human view of the research state machine: 15 internal states → 8 stages a person understands,
 * plus one plain-language sentence for "what is happening / what is blocking it / what to do".
 */

export interface Stage { key: string; en: string; enHint: string; states: string[] }
export const STAGES: Stage[] = [
  { key: 'understand', en: 'Understand', enHint: 'Claude fixes definitions, quantifiers and hypotheses', states: ['CREATED', 'PLANNING'] },
  { key: 'literature', en: 'Literature', enHint: 'Databases plus your Muse agent', states: ['LITERATURE_RESEARCH', 'WAITING_FOR_LITERATURE'] },
  { key: 'prove', en: 'Prove', enHint: 'Gemini and GPT work independently', states: ['FORMALIZING_PROBLEM', 'PARALLEL_PROVING', 'CANDIDATE_SELECTION', 'COUNTEREXAMPLE_SEARCH'] },
  { key: 'review', en: 'Review & repair', enHint: 'Claude hunts for errors; targeted repair', states: ['ADVERSARIAL_REVIEW', 'PROOF_REPAIR', 'LEMMA_PROVING', 'LEMMA_REVIEW'] },
  { key: 'lean', en: 'Lean check', enHint: 'Machine-checked by the Lean kernel', states: ['FORMAL_VERIFICATION'] },
  { key: 'paper', en: 'Paper & review', enHint: 'Three independent final reviews', states: ['MANUSCRIPT_GENERATION', 'FINAL_REVIEW'] },
  { key: 'novelty', en: 'Novelty', enHint: 'Compared with known results', states: ['NOVELTY_AUDIT'] },
  { key: 'approve', en: 'Your approval', enHint: 'You approve the export', states: ['WAITING_FOR_HUMAN', 'READY_FOR_EXPORT', 'COMPLETED'] },
];
const stageOf = (state?: string | null) => STAGES.findIndex((s) => s.states.includes(state ?? ''));

export type StageStatus = 'done' | 'current' | 'blocked' | 'failed' | 'todo' | 'skipped';
export type Tone = 'run' | 'wait' | 'ok' | 'bad' | 'idle';

export interface Progress {
  stages: Array<{ stage: Stage; status: StageStatus; note?: string }>;
  currentIndex: number;
  fraction: number;           // 0..1 for the progress rail
  tone: Tone;
  headline: string;           // one sentence: what is happening / blocked
  detail?: string;            // why, in plain words
  action?: 'resume' | 'start' | 'handoff' | 'approve' | 'statement' | 'none';
  loops: string[];            // e.g. "3 repairs"
}

const TERMINAL = new Set(['COMPLETED', 'PARTIAL_RESULT', 'STAGNATED', 'REFUTED', 'FAILED', 'BUDGET_EXCEEDED']);

export function computeProgress(r: { state: string; resume_state?: string | null; running?: boolean; status_note?: string | null; mode?: string; progress?: any; config?: any }): Progress {
  const p = r.progress ?? { visited: [], repairs: 0, finalRounds: 0, waiting: null, leanVerified: false };
  const parked = r.state === 'PAUSED' || r.state === 'WAITING_FOR_HUMAN';
  const effective = parked ? r.resume_state ?? r.state : r.state;
  const visitedIdx = (p.visited as string[]).map(stageOf).filter((i) => i >= 0);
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
    else if (i <= maxReached) status = 'done'; // reached before, now looping back
    let note: string | undefined;
    if (stage.key === 'review' && p.repairs) note = `${p.repairs} repair${p.repairs === 1 ? "" : "s"}`;
    if (stage.key === 'paper' && p.finalRounds > 1) note = `${p.finalRounds} review rounds`;
    if (stage.key === 'lean' && p.leanVerified) note = 'kernel passed';
    if (stage.key === 'review' && r.state === 'REFUTED') note = 'counterexample';
    return { stage, status, note };
  });
  const loops: string[] = [];
  if (cur < maxReached) loops.push(`sent back from ${STAGES[maxReached]!.en} to ${STAGES[cur]!.en}`);

  const doneCount = stages.filter((s) => s.status === 'done' || s.status === 'skipped').length;
  const fraction = r.state === 'COMPLETED' ? 1 : Math.min(1, (doneCount + (stages[cur]?.status === 'current' ? 0.5 : 0)) / STAGES.length);
  const { headline, detail, action } = describe(r, p, cur);
  return { stages, currentIndex: cur, fraction, tone, headline, detail, action, loops };
}


const DOING: Record<string, string> = {
  CREATED: 'Not started',
  PLANNING: 'Understanding and decomposing the problem',
  LITERATURE_RESEARCH: 'Searching literature databases',
  WAITING_FOR_LITERATURE: 'Waiting for the Muse literature report',
  FORMALIZING_PROBLEM: 'Writing the Lean statement and checking it matches',
  PARALLEL_PROVING: 'Gemini and GPT are proving independently',
  CANDIDATE_SELECTION: 'Comparing candidate proofs',
  COUNTEREXAMPLE_SEARCH: 'Running sandboxed computations and counterexample search',
  ADVERSARIAL_REVIEW: 'Claude is refereeing the proof',
  PROOF_REPAIR: 'Repairing the proof against the review',
  LEMMA_PROVING: 'Proving the flagged lemma on its own',
  LEMMA_REVIEW: 'Reviewing the new proof of the lemma',
  FORMAL_VERIFICATION: 'Writing the Lean proof and kernel-checking it',
  MANUSCRIPT_GENERATION: 'Writing the paper',
  FINAL_REVIEW: 'Three models are reviewing independently',
  NOVELTY_AUDIT: 'Auditing novelty',
  READY_FOR_EXPORT: 'Exporting the package',
};

function describe(r: any, p: any, cur: number): { headline: string; detail?: string; action: Progress['action'] } {
  const w = p.waiting;
  const stage = STAGES[cur]!;
  const where = `“${stage.en}”`;
  if (r.state === 'COMPLETED') return { headline: 'Done — the research package is exported', action: 'none' };
  if (r.state === 'REFUTED') return { headline: 'The statement is false: a counterexample was verified', detail: 'Confirmed by computation and the referee; see the partial package.', action: 'none' };
  if (r.state === 'PARTIAL_RESULT') return { headline: `Stopped at ${where} with a partial package`, detail: `Not every gate passed${p.leanVerified ? ' (Lean passed, but not all three final reviews did)' : ''}. The partial package lists what is verified; see Reviews for details.`, action: 'none' };
  if (r.state === 'STAGNATED') return { headline: `No progress for several rounds at ${where}`, detail: 'A partial package with the failed approaches was exported.', action: 'none' };
  if (r.state === 'BUDGET_EXCEEDED') return { headline: 'Budget used up', detail: r.status_note ?? undefined, action: 'none' };
  if (r.state === 'FAILED') return { headline: 'Cancelled or failed', detail: r.status_note ?? undefined, action: 'none' };
  if (r.state === 'CREATED') return { headline: 'Ready — press Start', action: 'start' };
  if (r.state === 'WAITING_FOR_HUMAN' && w?.kind === 'approval') return { headline: 'All checks done — waiting for your approval', detail: 'Review the results, then approve the export.', action: 'approve' };
  if (w?.kind === 'handoff' && /Formal statement|statement may not match/i.test(w.detail ?? '')) return { headline: `Blocked at ${where}: confirm the Lean statement`, detail: w.detail, action: 'statement' };
  if (w?.kind === 'handoff') return { headline: `Blocked at ${where}: waiting for a handoff answer`, detail: /emailed to Muse/i.test(w.detail ?? '') ? 'Emailed to your Muse; resumes automatically when it replies.' : 'Run the prepared prompt and import the answer.', action: 'handoff' };
  if (w?.kind === 'blocked' || r.state === 'PAUSED') {
    const note = String(w?.detail ?? r.status_note ?? '');
    const who = /codex|gpt/i.test(note) ? 'GPT' : /claude/i.test(note) ? 'Claude' : /antigravity|gemini|agy/i.test(note) ? 'Gemini' : /muse/i.test(note) ? 'Muse' : '';
    if (/USAGE_LIMIT|usage limit|session limit/i.test(note)) return { headline: `Blocked at ${where}: ${who || 'a model'} hit its usage limit`, detail: `${w?.resetsAt ? `Resets ${w.resetsAt}. ` : ''}Press Resume afterwards; nothing is substituted.`, action: 'resume' };
    if (/AUTH|sign in|log ?in/i.test(note)) return { headline: `Blocked at ${where}: ${who || 'a model'} needs to sign in again`, detail: 'Sign in with the official CLI, then Resume.', action: 'resume' };
    if (/paused by user/i.test(note)) return { headline: `You paused at ${where}`, action: 'resume' };
    return { headline: `Paused at ${where}`, detail: note || undefined, action: 'resume' };
  }
  const doing = DOING[r.state];
  return { headline: doing ?? `Working on ${where}`, action: 'none' };
}
