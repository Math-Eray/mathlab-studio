/**
 * The research state machine's transition table. The orchestrator refuses any transition not
 * listed here, so no model output can move the research to a stage it has not earned.
 */
import type { ResearchState } from '../types.ts';

const ANY_INTERRUPT: ResearchState[] = ['PAUSED', 'WAITING_FOR_HUMAN', 'FAILED', 'BUDGET_EXCEEDED', 'STAGNATED'];

export const TRANSITIONS: Record<ResearchState, ResearchState[]> = {
  CREATED: ['PLANNING'],
  PLANNING: ['LITERATURE_RESEARCH'],
  LITERATURE_RESEARCH: ['WAITING_FOR_LITERATURE', 'FORMALIZING_PROBLEM'],
  WAITING_FOR_LITERATURE: ['FORMALIZING_PROBLEM'],
  FORMALIZING_PROBLEM: ['PARALLEL_PROVING', 'FORMAL_VERIFICATION'],
  PARALLEL_PROVING: ['CANDIDATE_SELECTION'],
  CANDIDATE_SELECTION: ['COUNTEREXAMPLE_SEARCH', 'PARALLEL_PROVING', 'PARTIAL_RESULT'],
  COUNTEREXAMPLE_SEARCH: ['ADVERSARIAL_REVIEW', 'REFUTED', 'CANDIDATE_SELECTION'],
  ADVERSARIAL_REVIEW: ['FORMAL_VERIFICATION', 'MANUSCRIPT_GENERATION', 'PROOF_REPAIR', 'REFUTED', 'PARTIAL_RESULT'],
  PROOF_REPAIR: ['COUNTEREXAMPLE_SEARCH', 'ADVERSARIAL_REVIEW', 'PARTIAL_RESULT', 'PARALLEL_PROVING', 'LEMMA_PROVING'], // → PARALLEL_PROVING only when an escalating solver strategy switches solvers; → LEMMA_PROVING only under the best-first scheduler (local repair)
  LEMMA_PROVING: ['LEMMA_REVIEW', 'LEMMA_PROVING', 'PROOF_REPAIR', 'PARTIAL_RESULT'],
  LEMMA_REVIEW: ['LEMMA_PROVING', 'FORMAL_VERIFICATION', 'MANUSCRIPT_GENERATION', 'PROOF_REPAIR', 'PARTIAL_RESULT'],
  FORMAL_VERIFICATION: ['MANUSCRIPT_GENERATION', 'FORMAL_VERIFICATION', 'PROOF_REPAIR', 'PARTIAL_RESULT'],
  MANUSCRIPT_GENERATION: ['FINAL_REVIEW'],
  FINAL_REVIEW: ['NOVELTY_AUDIT', 'MANUSCRIPT_GENERATION', 'PROOF_REPAIR', 'PARTIAL_RESULT'],
  NOVELTY_AUDIT: ['WAITING_FOR_HUMAN', 'READY_FOR_EXPORT', 'MANUSCRIPT_GENERATION'],
  WAITING_FOR_HUMAN: ['READY_FOR_EXPORT', 'PARTIAL_RESULT'], // plus resume to the parked state (checked separately)
  READY_FOR_EXPORT: ['COMPLETED'],
  PAUSED: [], // resumes only to its recorded resume_state
  COMPLETED: [], PARTIAL_RESULT: [], STAGNATED: [], REFUTED: [], FAILED: [], BUDGET_EXCEEDED: [],
};

export function canTransition(from: ResearchState, to: ResearchState, resumeState?: ResearchState | null): boolean {
  if ((from === 'PAUSED' || from === 'WAITING_FOR_HUMAN') && resumeState && to === resumeState) return true;
  if (ANY_INTERRUPT.includes(to) && !['COMPLETED', 'PARTIAL_RESULT', 'STAGNATED', 'REFUTED', 'FAILED', 'BUDGET_EXCEEDED'].includes(from)) return true;
  if (to === 'PARTIAL_RESULT' && (from === 'STAGNATED' || from === 'BUDGET_EXCEEDED')) return false;
  return TRANSITIONS[from].includes(to);
}

/** Display order for the workflow graph (spec §20.4). */
export const WORKFLOW_NODES: Array<{ id: ResearchState; label: string; group: string }> = [
  { id: 'PLANNING', label: 'Research Planner', group: 'plan' },
  { id: 'LITERATURE_RESEARCH', label: 'Literature Research', group: 'literature' },
  { id: 'WAITING_FOR_LITERATURE', label: 'Muse Handoff', group: 'literature' },
  { id: 'FORMALIZING_PROBLEM', label: 'Problem Formalization', group: 'formal' },
  { id: 'PARALLEL_PROVING', label: 'Proving', group: 'prove' },
  { id: 'CANDIDATE_SELECTION', label: 'Candidate Proofs', group: 'prove' },
  { id: 'COUNTEREXAMPLE_SEARCH', label: 'Counterexample Search', group: 'prove' },
  { id: 'ADVERSARIAL_REVIEW', label: 'Claude Review', group: 'review' },
  { id: 'PROOF_REPAIR', label: 'Proof Repair', group: 'review' },
  { id: 'LEMMA_PROVING', label: 'Lemma Proving', group: 'prove' },
  { id: 'LEMMA_REVIEW', label: 'Lemma Review', group: 'review' },
  { id: 'FORMAL_VERIFICATION', label: 'Formal Verification', group: 'formal' },
  { id: 'MANUSCRIPT_GENERATION', label: 'Manuscript', group: 'paper' },
  { id: 'FINAL_REVIEW', label: 'Final Review', group: 'review' },
  { id: 'NOVELTY_AUDIT', label: 'Novelty Audit', group: 'literature' },
  { id: 'WAITING_FOR_HUMAN', label: 'Human Approval', group: 'human' },
  { id: 'READY_FOR_EXPORT', label: 'Research Export', group: 'export' },
];
