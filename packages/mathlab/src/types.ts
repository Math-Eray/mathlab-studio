/**
 * MathLab research data model. Every model output crosses a zod schema before the engine
 * trusts it; anything that fails validation is an error event, never silently coerced.
 */
import { z } from 'zod';

export const RESEARCH_STATES = [
  'CREATED', 'PLANNING', 'LITERATURE_RESEARCH', 'WAITING_FOR_LITERATURE', 'FORMALIZING_PROBLEM',
  'PARALLEL_PROVING', 'CANDIDATE_SELECTION', 'COUNTEREXAMPLE_SEARCH', 'ADVERSARIAL_REVIEW',
  'PROOF_REPAIR', 'LEMMA_PROVING', 'LEMMA_REVIEW', 'FORMAL_VERIFICATION', 'MANUSCRIPT_GENERATION', 'FINAL_REVIEW', 'NOVELTY_AUDIT',
  'WAITING_FOR_HUMAN', 'READY_FOR_EXPORT', 'COMPLETED', 'PARTIAL_RESULT', 'STAGNATED', 'REFUTED',
  'PAUSED', 'FAILED', 'BUDGET_EXCEEDED',
] as const;
export type ResearchState = (typeof RESEARCH_STATES)[number];
export const TERMINAL_STATES: ReadonlySet<ResearchState> = new Set(['COMPLETED', 'PARTIAL_RESULT', 'STAGNATED', 'REFUTED', 'FAILED', 'BUDGET_EXCEEDED']);

export const ResearchMode = z.enum(['strict-formal', 'exploratory']);
export const RunMode = z.enum(['subscription', 'hybrid', 'api']);

/** Knowledge verification status (spec §11.3). Only VERIFIED/SOURCE_BACKED may be used as facts. */
export const KnowledgeStatus = z.enum(['VERIFIED', 'SOURCE_BACKED', 'MODEL_CLAIMED', 'HYPOTHESIS', 'REFUTED', 'UNKNOWN']);
export type KnowledgeStatus = z.infer<typeof KnowledgeStatus>;

export const Role = z.enum(['planner', 'solver', 'reviewer', 'repairer', 'formalizer', 'writer', 'final-reviewer', 'literature', 'novelty']);
export type Role = z.infer<typeof Role>;

/** Which provider + model + effort fills a role slot. Never hard-coded in the workflow. */
export const AgentSlot = z.object({
  slot: z.string(), // e.g. "solver:gpt", "solver:gemini", "reviewer:claude", "final:gpt"
  role: Role,
  provider: z.string(), // provider id in the registry
  model: z.string().optional(),
  effort: z.string().optional(),
  billing: z.enum(['subscription', 'api', 'manual']).default('subscription'),
});
export type AgentSlot = z.infer<typeof AgentSlot>;

export const Budget = z.object({
  maxRounds: z.number().int().positive().default(20),
  maxModelCalls: z.number().int().positive().default(200),
  maxRuntimeMinutes: z.number().positive().default(24 * 60),
  maxApiCostUsd: z.number().nonnegative().default(0),
  maxParallelSolvers: z.number().int().positive().default(2),
  maxParallelReviewers: z.number().int().positive().default(3),
  maxContextTokens: z.number().int().positive().default(60_000),
  maxToolExecutions: z.number().int().positive().default(500),
  maxRepairAttempts: z.number().int().positive().default(8),
  stagnationThreshold: z.number().int().positive().default(5),
  /** Escalating solver strategy: repairs of one solver's candidate before switching to the next solver. */
  escalateAfterRepairs: z.number().int().positive().default(3),
  /** Branch expansion budget (Phase 2b): research branches that may exist at once, main branch included. */
  maxBranches: z.number().int().positive().default(4),
  /** Repairs/reviews charged to one branch before it is exhausted (kernel-enforced, Phase 2b). */
  maxActionsPerBranch: z.number().int().positive().default(12),
  /** Lemma-level local repair (Phase 3a): attempts (strategies) per flagged lemma before falling back to a full repair. */
  maxLemmaAttempts: z.number().int().positive().default(3),
  paidApiFallback: z.literal(false).default(false), // fallback to paid API is never automatic
});
export type Budget = z.infer<typeof Budget>;

export const ResearchConfig = z.object({
  mode: ResearchMode.default('exploratory'),
  runMode: RunMode.default('subscription'),
  slots: z.array(AgentSlot),
  budget: Budget.default(Budget.parse({})),
  /** Axioms a Lean proof may depend on. Anything else fails verification. */
  trustedAxioms: z.array(z.string()).default(['propext', 'Classical.choice', 'Quot.sound']),
  requireHumanApproval: z.boolean().default(true),
  /**
   * How the solver slots are used. `parallel`: every solver works independently each round (original
   * behaviour). `escalate`: one solver at a time, in roster order; the engine switches to the next solver
   * only when the current one is stuck (no usable candidate, or its candidate still fails review after
   * `budget.escalateAfterRepairs` repairs). Never triggered by usage limits, sign-in or policy errors.
   */
  solverStrategy: z.enum(['parallel', 'escalate']).default('parallel'),
  /**
   * Final-review policy. Unset: the original rule (three final reviewers, all PASS = strict triple pass).
   * Set: exactly these final-reviewer slots review the frozen manuscript and ALL of them must PASS
   * (at least one; no majority vote; a missing reviewer is never a pass). Recorded in the manifest.
   */
  finalReviewers: z.array(z.string()).min(1).optional(),
  /**
   * Search policy (Phase 2b). `v1-linear`: the original behaviour (a route that fails review is repaired).
   * `best-first`: the scheduler scores the available actions on the research hypergraph (repair the failed route, or
   * review an unreviewed alternative route) and takes the best; every decision and its score terms are logged.
   */
  searchPolicy: z.enum(['v1-linear', 'best-first']).default('v1-linear'),
  /**
   * Model routing (Phase 3b): which of the configured solver slots does a task. `static` = roster order (v1). The other
   * policies use verification outcomes recorded across studies (never model confidence). Routing never moves work onto
   * a paid API slot and never routes around a usage limit (the research blocks as before).
   */
  routingPolicy: z.enum(['static', 'rule-based', 'calibrated', 'thompson']).default('static'),
  /**
   * Formal statement alignment (Phase 4b). `ai-reverse` (default): besides the AI comparison, a different model
   * translates the Lean statement back into mathematics WITHOUT seeing the original, and that back-translation is
   * compared with the original; both must say EQUIVALENT, else a person decides. `ai-single`: v1 (one comparison).
   * Either way the result is an AI judgement, labelled as such — never presented as a proof of equivalence.
   */
  formalAlignment: z.enum(['ai-single', 'ai-reverse']).default('ai-reverse'),
  /**
   * Phase 4b: a second, independent formalization by a different provider. Identical statements, or a Lean-checked
   * proof that the two are equivalent, strengthen the alignment; otherwise an AI cross-check decides and a mismatch
   * goes to a person. Off by default (one extra call, plus Lean time).
   */
  independentFormalization: z.boolean().default(false),
  /** For `rule-based`: domain (as named by the planner) → preferred solver slots, in order. */
  routingRules: z.record(z.string(), z.array(z.string())).default({}),
  /**
   * Evaluation-only ablation switches. Honoured ONLY when the process runs the evaluation harness
   * (MATHLAB_EVAL=1); a normal research ignores them, so they cannot be used to skip a gate.
   */
  ablations: z.object({ literature: z.boolean().default(true), adversarialReview: z.boolean().default(true) }).default({ literature: true, adversarialReview: true }),
});
export type ResearchConfig = z.infer<typeof ResearchConfig>;

export const ProblemInput = z.object({
  title: z.string().min(1),
  statement: z.string().min(1), // natural language / LaTeX, frozen at creation
  inputKind: z.enum(['natural', 'latex', 'pdf', 'draft', 'lean', 'oeis', 'arxiv', 'conjecture', 'domain']).default('natural'),
  attachments: z.array(z.string()).default([]),
});
export type ProblemInput = z.infer<typeof ProblemInput>;

// ─── Model outputs ──────────────────────────────────────────────────────────────

export const PlanOutput = z.object({
  restatement: z.string(),
  quantifiers: z.array(z.string()),
  definitions: z.array(z.object({ term: z.string(), meaning: z.string() })),
  assumptions: z.array(z.string()),
  domains: z.array(z.string()),
  subproblems: z.array(z.object({ id: z.string(), statement: z.string(), dependsOn: z.array(z.string()) })),
  suggestedSkills: z.array(z.string()),
  needsSymbolic: z.boolean(),
  needsNumeric: z.boolean(),
  needsLean: z.boolean(),
  searchQueries: z.array(z.string()),
  terminationCriteria: z.array(z.string()),
  ambiguities: z.array(z.string()),
});
export type PlanOutput = z.infer<typeof PlanOutput>;

export const ProofStep = z.object({
  id: z.string(),
  claim: z.string(),
  justification: z.string(),
  dependsOn: z.array(z.string()),
  status: z.enum(['proved', 'unproved', 'cited']),
});

export const CandidateOutput = z.object({
  verdictOnStatement: z.enum(['PROVED', 'DISPROVED', 'PARTIAL', 'NO_PROGRESS']),
  approachesTried: z.array(z.object({ approach: z.string(), outcome: z.string(), failed: z.boolean() })),
  assumptions: z.array(z.string()),
  definitions: z.array(z.string()),
  lemmas: z.array(z.object({ id: z.string(), statement: z.string(), proof: z.string(), status: z.enum(['proved', 'unproved', 'cited']) })),
  proofSteps: z.array(ProofStep),
  counterexample: z.string().nullable(),
  unresolvedObligations: z.array(z.string()),
  hiddenAssumptionsFlagged: z.array(z.string()),
  computationsRequested: z.array(z.object({ purpose: z.string(), sympy: z.string() })),
  knownLimitations: z.array(z.string()),
  proofLatex: z.string(),
});
export type CandidateOutput = z.infer<typeof CandidateOutput>;

export const Verdict = z.enum(['PASS', 'REVISE', 'REJECT', 'INCONCLUSIVE']);
export type Verdict = z.infer<typeof Verdict>;
export const Severity = z.enum(['CRITICAL', 'MAJOR', 'MINOR']);

export const ReviewIssue = z.object({
  id: z.string(),
  severity: Severity,
  category: z.enum(['definition', 'quantifier', 'missing-hypothesis', 'circular', 'hidden-assumption', 'misused-theorem', 'unproved-lemma', 'limit-interchange', 'division', 'edge-case', 'counterexample', 'overgeneralization', 'statement-substitution', 'unverifiable-citation', 'formal-alignment', 'exposition', 'other']),
  location: z.string(), // step/lemma id or manuscript section
  description: z.string(),
  evidence: z.string(),
  requiredRepair: z.string(),
});
export type ReviewIssue = z.infer<typeof ReviewIssue>;

export const ReviewOutput = z.object({
  verdict: Verdict,
  issues: z.array(ReviewIssue),
  coverage: z.string(), // what the reviewer actually checked
  summary: z.string(),
});
export type ReviewOutput = z.infer<typeof ReviewOutput>;

/** One lemma-level attempt (Phase 3a): a proof with a named strategy, or a counterexample search. */
export const LemmaAttemptOutput = z.object({
  strategy: z.string(),
  status: z.enum(['proved', 'disproved', 'stuck', 'no-counterexample']),
  proof: z.string(),
  usesAssumptions: z.array(z.string()),
  counterexample: z.string().nullable(),
  computations: z.array(z.object({ purpose: z.string(), sympy: z.string() })),
  notes: z.string(),
});
export type LemmaAttemptOutput = z.infer<typeof LemmaAttemptOutput>;

export const FormalizationOutput = z.object({
  leanStatement: z.string(), // `theorem main ... : <prop>` header without proof
  leanProof: z.string(), // full Lean file content
  alignmentNotes: z.string(),
  usesMathlib: z.boolean(),
});
export type FormalizationOutput = z.infer<typeof FormalizationOutput>;

/** Phase 4b: blind back-translation of a Lean statement (the translator never sees the original statement). */
export const ReverseTranslationOutput = z.object({
  translation: z.string(),
  quantifiers: z.array(z.string()),
  hypotheses: z.array(z.string()),
  conclusion: z.string(),
});

export const AlignmentOutput = z.object({
  aligned: z.boolean(),
  differences: z.array(z.string()),
  strengthRelation: z.enum(['EQUIVALENT', 'FORMAL_WEAKER', 'FORMAL_STRONGER', 'DIFFERENT', 'UNCLEAR']),
});

export const ManuscriptOutput = z.object({
  title: z.string(),
  abstract: z.string(),
  latexBody: z.string(), // body between \begin{document} … \end{document}
  bibtex: z.string(),
  claims: z.array(z.object({ id: z.string(), statement: z.string(), status: z.string() })),
});
export type ManuscriptOutput = z.infer<typeof ManuscriptOutput>;

export const NoveltyLevel = z.enum(['KNOWN', 'IMPLIED_BY_KNOWN_RESULT', 'POSSIBLY_NOVEL', 'INCONCLUSIVE']);
export const NoveltyOutput = z.object({
  theorems: z.array(z.object({
    claimId: z.string(),
    classification: NoveltyLevel,
    textSimilarity: z.string(),
    formulaSimilarity: z.string(),
    equivalenceAnalysis: z.string(),
    impliedBy: z.string(),
    methodNovelty: z.string(),
    matchedPapers: z.array(z.string()),
  })),
  searchQueries: z.array(z.string()),
  databases: z.array(z.string()),
  coverage: z.string(),
  limitations: z.array(z.string()),
  suggestedReclassification: z.enum(['NONE', 'REPLICATION_STUDY', 'ALTERNATIVE_PROOF', 'GENERALIZATION_ATTEMPT', 'EDUCATIONAL_RESULT']),
});
export type NoveltyOutput = z.infer<typeof NoveltyOutput>;

export const LiteratureRecord = z.object({
  paperId: z.string(),
  doi: z.string().nullable(),
  arxivId: z.string().nullable(),
  title: z.string(),
  authors: z.array(z.string()),
  publicationDate: z.string().nullable(),
  sourceUrl: z.string().nullable(),
  source: z.string(), // arxiv | openalex | crossref | semanticscholar | zbmath | oeis | muse-handoff | user
  accessStatus: z.enum(['FULL_TEXT', 'ABSTRACT_ONLY', 'NO_ACCESS']),
  abstract: z.string().nullable(),
  relevantTheorems: z.array(z.string()),
  location: z.string().nullable(), // exact page/section when known
  evidence: z.string().nullable(),
  relevance: z.number().min(0).max(1),
  verification: z.enum(['VERIFIED', 'UNVERIFIED', 'FAILED']),
});
export type LiteratureRecord = z.infer<typeof LiteratureRecord>;
