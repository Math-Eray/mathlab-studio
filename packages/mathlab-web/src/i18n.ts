/**
 * UI text helpers. The interface is English-only; `t` fills `{name}` placeholders.
 * Model-generated content (proofs, reviews, papers) is shown as the model wrote it.
 */
export function t(en: string, vars?: Record<string, string | number>): string {
  let s = en;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

const STATE_LABELS: Record<string, string> = {
  CREATED: 'Created', PLANNING: 'Planning', LITERATURE_RESEARCH: 'Literature research', WAITING_FOR_LITERATURE: 'Waiting for literature',
  FORMALIZING_PROBLEM: 'Formalizing the statement', PARALLEL_PROVING: 'Parallel proving', CANDIDATE_SELECTION: 'Candidate selection',
  COUNTEREXAMPLE_SEARCH: 'Counterexample search', ADVERSARIAL_REVIEW: 'Adversarial review', PROOF_REPAIR: 'Proof repair',
  LEMMA_PROVING: 'Lemma proving', LEMMA_REVIEW: 'Lemma review', FORMAL_VERIFICATION: 'Lean verification', MANUSCRIPT_GENERATION: 'Writing the paper',
  FINAL_REVIEW: 'Final review', NOVELTY_AUDIT: 'Novelty audit', WAITING_FOR_HUMAN: 'Waiting for you', READY_FOR_EXPORT: 'Ready for export',
  COMPLETED: 'Completed', PARTIAL_RESULT: 'Partial result', STAGNATED: 'Stagnated', REFUTED: 'Refuted', PAUSED: 'Paused', FAILED: 'Failed',
  BUDGET_EXCEEDED: 'Budget exceeded',
};
/** Readable label for a research state; unknown states are shown as they are. */
export const stateLabel = (state: string): string => STATE_LABELS[state] ?? state;
