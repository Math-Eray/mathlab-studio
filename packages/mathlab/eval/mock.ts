/**
 * Offline mock models for the evaluation harness (CI / `--mock`, the default). They are a deliberately
 * imperfect, deterministic "oracle" built from each problem's `reference` so that the three configurations
 * produce different numbers:
 *   - answer problems: correct for intro and med-01..03, wrong for med-04/05;
 *   - Lean problems: lean-02 and lean-04 fail on the first attempt (a `sorry`), then give the reference proof.
 * Mock output is labelled `provenance: 'mock'` everywhere and never measures a real model.
 */
import { MockProvider } from '../src/providers/mock.ts';
import { ProviderRegistry, defaultSlots, type MathlabSettings } from '../src/providers/registry.ts';
import type { AgentSlot } from '../src/types.ts';
import type { EvalProblem } from './lib.ts';

const WRONG = new Set(['med-04', 'med-05']);
const LEAN_FIRST_FAIL = new Set(['lean-02', 'lean-04']);

export const MOCK_SLOTS: AgentSlot[] = [
  { slot: 'planner', role: 'planner', provider: 'mock-claude', billing: 'subscription' },
  { slot: 'solver:gemini', role: 'solver', provider: 'mock-gemini', billing: 'subscription' },
  { slot: 'solver:gpt', role: 'solver', provider: 'mock-gpt', billing: 'subscription' },
  { slot: 'reviewer:claude', role: 'reviewer', provider: 'mock-claude', billing: 'subscription' },
  { slot: 'repairer:gemini', role: 'repairer', provider: 'mock-gemini', billing: 'subscription' },
  { slot: 'formalizer', role: 'formalizer', provider: 'mock-gpt', billing: 'subscription' },
  { slot: 'writer', role: 'writer', provider: 'mock-claude', billing: 'subscription' },
  { slot: 'final:gpt', role: 'final-reviewer', provider: 'mock-gpt', billing: 'subscription' },
  { slot: 'final:gemini', role: 'final-reviewer', provider: 'mock-gemini', billing: 'subscription' },
  { slot: 'final:claude', role: 'final-reviewer', provider: 'mock-claude', billing: 'subscription' },
  { slot: 'novelty', role: 'novelty', provider: 'mock-claude', billing: 'subscription' },
];

function problemFor(prompt: string, problems: EvalProblem[]): EvalProblem | undefined {
  return problems.find((p) => prompt.includes(p.statement));
}
const mockAnswer = (p: EvalProblem) => (WRONG.has(p.id) ? String(Number(p.reference.answer ?? '0') + 1) : p.reference.answer ?? '');

export function mockRegistry(problems: EvalProblem[]): ProviderRegistry {
  if (process.env.MATHLAB_TEST !== '1') throw new Error('mock models are for tests/CI only (MATHLAB_TEST=1)');
  const settings: MathlabSettings = { workspaceRoot: '/nonexistent', runMode: 'subscription', defaultSlots: defaultSlots() };
  const registry = new ProviderRegistry(settings);
  const leanCalls = new Map<string, number>();
  for (const id of ['mock-gpt', 'mock-gemini', 'mock-claude']) {
    registry.register(new MockProvider(id, (req) => {
      const node = (req.tag ?? '').split('-')[0]!;
      const p = problemFor(req.prompt, problems);
      if (node === 'EVAL_DIRECT') {
        if (!p) throw new Error('mock: unknown problem');
        if (p.acceptance.kind === 'answer') return { answer: mockAnswer(p), leanProof: '', explanation: 'mock' };
        const n = (leanCalls.get(p.id) ?? 0) + 1; leanCalls.set(p.id, n);
        const proof = LEAN_FIRST_FAIL.has(p.id) && n === 1 ? `${p.leanStatement} := by\n  sorry\n` : p.reference.leanProof ?? '';
        return { answer: '', leanProof: proof, explanation: 'mock' };
      }
      return harnessAnswer(node, p, req.prompt);
    }));
  }
  return registry;
}

function harnessAnswer(node: string, p: EvalProblem | undefined, prompt: string): unknown {
  const ans = p ? mockAnswer(p) : '';
  switch (node) {
    case 'PLANNING': return { restatement: p?.statement ?? 'problem', quantifiers: [], definitions: [], assumptions: [], domains: ['number theory'], subproblems: [], suggestedSkills: [], needsSymbolic: false, needsNumeric: false, needsLean: false, searchQueries: ['mock query'], terminationCriteria: ['answer found'], ambiguities: [] };
    case 'PARALLEL_PROVING': case 'PROOF_REPAIR':
      return { verdictOnStatement: 'PROVED', approachesTried: [{ approach: 'direct computation', outcome: 'works', failed: false }], assumptions: [], definitions: [], lemmas: [], proofSteps: [{ id: 'P1', claim: `the answer is ${ans}`, justification: 'direct computation', dependsOn: [], status: 'proved' }], counterexample: null, unresolvedObligations: [], hiddenAssumptionsFlagged: [], computationsRequested: [], knownLimitations: [], proofLatex: p?.acceptance.kind === 'lean' ? 'By the definitions, the claim follows.' : `A direct computation gives the value ${ans}.` };
    case 'LEMMA_PROVING': return { strategy: 'direct', status: 'proved', proof: 'mock lemma proof', usesAssumptions: [], counterexample: null, computations: [], notes: '' };
    case 'ADVERSARIAL_REVIEW': case 'FINAL_REVIEW': case 'LEMMA_REVIEW': return { verdict: 'PASS', issues: [], coverage: 'all steps', summary: 'mock pass' };
    case 'FORMAL_VERIFICATION': return { leanStatement: p?.leanStatement ?? '', leanProof: p?.reference.leanProof ?? '', alignmentNotes: '', usesMathlib: false };
    case 'MANUSCRIPT_GENERATION': return { title: 'Mock evaluation note', abstract: 'Mock.', latexBody: `\\section{Result}\\begin{theorem}${(p?.statement ?? 'The statement holds.').replace(/[#%&_]/g, ' ')}\\end{theorem}\\begin{proof}A direct computation gives the value ${ans}; every step is elementary and is spelled out here so that the structural gate of the manuscript is satisfied. We check the arithmetic carefully and conclude the stated result for all cases considered in the problem statement.\\end{proof}`, bibtex: '', claims: [{ id: 'T1', statement: 'main', status: 'reviewed' }] };
    case 'NOVELTY_AUDIT': return { theorems: [{ claimId: 'T1', classification: 'POSSIBLY_NOVEL', textSimilarity: '-', formulaSimilarity: '-', equivalenceAnalysis: '-', impliedBy: '-', methodNovelty: '-', matchedPapers: [] }], searchQueries: [], databases: [], coverage: 'mock', limitations: [], suggestedReclassification: 'NONE' };
    default: throw new Error(`mock: unexpected node ${node} (${prompt.slice(0, 60)})`);
  }
}

/** Offline literature search for mock runs. */
export const offlineSearch = async (queries: string[]) => ({ queries, databases: [{ name: 'offline', ok: true, count: 0 }], records: [] });
