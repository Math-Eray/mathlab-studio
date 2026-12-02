/**
 * Research modes (Directive §23) — Phase 6. Every mode is a preset of the SAME research kernel's configuration; none is
 * a separate system. Modes the kernel cannot yet do differently are listed as unavailable with the reason, instead of
 * being shown as if they worked.
 */
export interface ResearchModePreset { id: string; en: string; descriptionEn: string; available: boolean; reason?: string; config: Record<string, unknown> }

export const RESEARCH_MODES: ResearchModePreset[] = [
  { id: 'quick-solve', en: 'Quick Solve', descriptionEn: 'One solver at a time, switching only when stuck; small round and call limits.', available: true,
    config: { mode: 'exploratory', solverStrategy: 'escalate', searchPolicy: 'v1-linear', budget: { maxRounds: 3, maxModelCalls: 40 } } },
  { id: 'deep-solve', en: 'Deep Solve', descriptionEn: 'Solvers in parallel; after a failed review the scheduler chooses between local repair, another route and a full repair; models routed by verification record.', available: true,
    config: { mode: 'exploratory', solverStrategy: 'parallel', searchPolicy: 'best-first', routingPolicy: 'calibrated' } },
  { id: 'formal-proof', en: 'Formal Proof', descriptionEn: 'A Lean proof is required; the formal statement is written independently twice and checked for equivalence, plus a blind back-translation.', available: true,
    config: { mode: 'strict-formal', formalAlignment: 'ai-reverse', independentFormalization: true, searchPolicy: 'best-first' } },
  { id: 'counterexample-search', en: 'Counterexample Search', descriptionEn: '', available: false, reason: 'no separate disproof-first workflow yet; every study already checks claimed counterexamples in the sandbox' , config: {} },
  { id: 'open-problem', en: 'Open Problem Research', descriptionEn: '', available: false, reason: 'long-horizon multi-session planning is not implemented', config: {} },
  { id: 'literature', en: 'Literature Research', descriptionEn: '', available: false, reason: 'literature search runs inside every study; a literature-only study is not implemented', config: {} },
  { id: 'conjecture-discovery', en: 'Conjecture Discovery', descriptionEn: '', available: false, reason: 'not implemented', config: {} },
  { id: 'paper-verification', en: 'Paper Verification', descriptionEn: '', available: false, reason: 'not implemented (needs PDF/claim extraction)', config: {} },
  { id: 'reproduction', en: 'Research Reproduction', descriptionEn: '', available: false, reason: 'exported packages can be checked with `mathlab verify-package`; re-running a study from a package is not implemented', config: {} },
  { id: 'autonomous', en: 'Autonomous Research', descriptionEn: '', available: false, reason: 'studies already run unattended within their budget; multi-study autonomy is not implemented', config: {} },
  { id: 'strategy-lab', en: 'Strategy Lab', descriptionEn: 'Evaluate and release research strategies (not a study): see the Strategy Lab page.', available: false, reason: 'not a study mode — use the Strategy Lab page / `mathlab strategy`', config: {} },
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
