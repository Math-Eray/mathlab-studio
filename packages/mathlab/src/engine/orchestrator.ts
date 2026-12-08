/**
 * MathLab Research Orchestrator — a deterministic state machine (spec §4–§10, §14–§18).
 *
 * Models produce structured artefacts; only this code decides transitions, using the table in
 * states.ts. Every model call goes through `callModel`, which gives each node: input/output
 * schemas, timeout, retry policy, error classification, an idempotency key (a crashed run resumes
 * without re-calling models for nodes that already finished), usage/budget accounting, an append-only
 * event record and cancellation.
 */
import { EventEmitter } from 'node:events';
import { ExperienceLibrary } from '../experience/library.ts';
import { experienceContextItems } from '../experience/service.ts';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { MemoryStore, type Row } from '../memory/db.ts';
import { ProofGraph } from '../memory/proof-graph.ts';
import { Retriever } from '../memory/retrieval.ts';
import { ContextBuilder } from '../context/manager.ts';
import { ProviderRegistry } from '../providers/registry.ts';
import { ManualHandoffProvider } from '../providers/handoff.ts';
import { ProviderError, type ExecuteResult } from '../providers/types.ts';
import { SYSTEM } from './prompts.ts';
import { canTransition } from './states.ts';
import { ActionLedger, ENGINE_POLICY_VERSION } from './actions.ts';
import { ResearchGraphRecorder } from './research-graph.ts';
import { BestFirstPolicy, decide } from './scheduler.ts';
import { BranchManager, BranchBudgetExceeded } from './branches.ts';
import { StrategyMemory, suspectsFalse, COUNTEREXAMPLE_STRATEGY } from './strategies.ts';
import { ModelOutcomes, route, type RoutingTask, type ModelOutcome } from './routing.ts';
import { candidateGateIssues, originalSolvedGate } from './firewall.ts';
import { checkEquivalence } from '../tools/lean-equivalence.ts';
import { verificationCertificate } from '../export/certificate.ts';
import { buildNodeContext, ContextOverflow } from '../context/math-context.ts';
import { canonicalStatement } from '../memory/hypergraph.ts';
import { runPython } from '../tools/python.ts';
import { verifyLean, THEOREM_NAME } from '../tools/lean.ts';
import { summarizeLeanFailure } from '../tools/lean-diagnostics.ts';
import { tryLeanAutomation, automationSummary } from '../tools/lean-automation.ts';
import { mathlibStatus, MATHLIB } from '../tools/mathlib.ts';
import { searchAll } from '../literature/clients.ts';
import { fetchArxivExcerpt } from '../literature/arxiv-text.ts';
import { matchSkills } from '../skills.ts';
import { verifyCitations } from '../literature/citations.ts';
import { writeManuscript, exportPackage, manuscriptProblems, compilePdf, renderManuscriptTex, manuscriptLeanFacts } from '../export/package.ts';
import { applyReviewRules, checkManuscriptMechanics, generatedSectionProblems, quotedStatementProblems, MechanicalCheckError, MECHANICAL_REVIEW_RULE, RESOLVED_ISSUE_RULE, type AdjustedIssue, type ResolvedIssue } from './mechanical.ts';
import {
  AlignmentOutput, ReverseTranslationOutput, CandidateOutput, FormalizationOutput, LemmaAttemptOutput, LiteratureRecord, ManuscriptOutput, NoveltyOutput, PlanOutput, ProblemInput, ResearchConfig, ReviewOutput,
  TERMINAL_STATES, type AgentSlot, type ResearchState,
} from '../types.ts';
import { canonicalJson, extractJson, newId, nowIso, parseWith, sha256 } from '../util/core.ts';

export interface Working {
  round: number; branchId: string; mainNodeId: string;
  plan?: z.infer<typeof PlanOutput>;
  candidatesThisRound: string[]; selectedCandidate?: string;
  repairAttempts: number; repairsWithoutProgress?: number; formalAttempts: number; stagnation: number; lastLeanErrors: string[];
  formal?: { statement: string; hash: string; aligned: boolean; usesMathlib: boolean; verified?: boolean; report?: unknown; alignment?: { checks: Array<{ check: string; equivalent: boolean; detail: string }>; basis: string } };
  manuscript?: { version: number; hash: string; dir: string; citationProblems: number; pdf?: boolean };
  novelty?: { classes: string[]; reclassification: string };
  skippedSlots: Record<string, string>;
  literatureWaived?: boolean;
  waiting?: { kind: 'handoff' | 'approval' | 'statement' | 'blocked'; detail: string; remedy?: string; handoffs?: Array<{ slot: string; provider: string; handoffId: string; promptPath: string }>; resetsAt?: string };
  startedAt: string; modelCalls: number; toolExecutions: number; costUsd: number; contextTokensMax: number;
  verifiedLemmas: number; lastIssueSignature?: string; nextActions: string[]; roundOpen?: boolean; manuscriptRevisions?: number;
  /** Set when the study continues a repository project (recovery) — the report is shown to models as untrusted history. */
  recovery?: { projectKey: string; repo: string; branch: string; commit: string; reportDir: string; objective: string; mode: string };
  /** Prior work found for a discovered problem (others' progress), shown to models as untrusted literature context. */
  priorWork?: { dossier: string; sources: string[] };
  firstResearchTarget?: { target: string; criterion: string };
  /** Escalating solver strategy: index into the solver slots, repairs spent on the current solver, switches so far. */
  activeSolver?: number; repairsThisSolver?: number; escalations?: number;
  /**
   * Phase 3a local repair: the referee's objections all point at these lemmas of the failed route. They are proved and
   * reviewed one at a time (strategy by strategy); the rest of the candidate is kept and the result merged back.
   */
  lemmaWork?: {
    failedRoute: string; localRoute: string; candidate: string; review: string; slot: string; branch: string;
    queue: string[]; attempts: number; suspectFalse: boolean; issues: Record<string, string[]>;
    current?: { node: string; strategy: string; proof: string; usesAssumptions: string[] };
    lastSlot?: string;
    patched: Record<string, { proof: string; strategy: string; review: string }>;
  };
}

type HandoffRef = { slot: string; provider: string; handoffId: string; promptPath: string };
class NodeBlocked extends Error {
  constructor(readonly kind: 'handoff' | 'blocked', message: string, readonly extra: { remedy?: string; handoffs?: HandoffRef[]; resetsAt?: string } = {}) { super(message); }
}
class BudgetStop extends Error { constructor(readonly state: 'BUDGET_EXCEEDED' | 'STAGNATED', message: string) { super(message); } }

export interface EngineOptions {
  /** Literature database search (default: live arXiv/OpenAlex/zbMATH/Semantic Scholar). Injectable for offline tests. */
  search?: typeof searchAll;
  verifyCitations?: typeof verifyCitations;
  /** Experience visible to models: 'clean-eval' excludes all externally imported knowledge (benchmark isolation). */
  memoryProfile?: 'default' | 'clean-eval';
}

export interface ResearchRow { id: string; title: string; statement: string; statement_hash: string; input_kind: string; config_json: string; state: ResearchState; resume_state: ResearchState | null; round: number; workspace: string; status_note: string | null; created_at: string; updated_at: string }

const FINAL_STATES_OK = new Set<ResearchState>(['COMPLETED']);

export class ResearchEngine extends EventEmitter {
  readonly retriever: Retriever;
  private running = new Map<string, AbortController>();
  private pauseRequested = new Set<string>();

  constructor(readonly store: MemoryStore, readonly registry: ProviderRegistry, readonly workspaceRoot: string, readonly opts: EngineOptions = {}) {
    super();
    this.retriever = new Retriever(store);
    this.actions = new ActionLedger(store);
    this.experience = new ExperienceLibrary(store);
  }
  readonly experience: ExperienceLibrary;
  readonly actions: ActionLedger;

  // ─── Lifecycle ────────────────────────────────────────────────────────────────
  create(problemIn: z.input<typeof ProblemInput>, configIn: z.input<typeof ResearchConfig>): string {
    const problem = ProblemInput.parse(problemIn);
    const config = ResearchConfig.parse(configIn);
    const id = newId('res');
    const ws = join(this.workspaceRoot, id);
    for (const d of ['problem', 'literature', 'memory', 'branches', 'proofs', 'formalization', 'experiments', 'reviews', 'manuscripts', 'novelty', 'checkpoints', 'logs', 'exports', 'handoff']) mkdirSync(join(ws, d), { recursive: true });
    const statementHash = sha256(problem.statement);
    const original = { researchId: id, ...problem, statementHash, frozenAt: nowIso() };
    writeFileSync(join(ws, 'problem', 'original-problem.json'), JSON.stringify(original, null, 2), { flag: 'wx' });
    const ts = nowIso();
    this.store.tx(() => {
      this.store.insert('research', { id, title: problem.title, statement: problem.statement, statement_hash: statementHash, input_kind: problem.inputKind, config_json: JSON.stringify(config), state: 'CREATED', resume_state: null, round: 0, workspace: ws, status_note: null, created_at: ts, updated_at: ts });
      const branchId = newId('br');
      this.store.insert('branches', { id: branchId, research_id: id, parent_id: null, kind: 'main', statement: problem.statement, statement_hash: statementHash, status: 'ACTIVE', note: 'original statement', created_at: ts });
      const graph = new ProofGraph(this.store, id);
      const mainNodeId = graph.addNode({ kind: 'THEOREM', label: 'Main theorem', statement: problem.statement, status: 'NOT_STARTED', branchId });
      const w: Working = { round: 0, branchId, mainNodeId, candidatesThisRound: [], repairAttempts: 0, formalAttempts: 0, stagnation: 0, lastLeanErrors: [], skippedSlots: {}, startedAt: ts, modelCalls: 0, toolExecutions: 0, costUsd: 0, contextTokensMax: 0, verifiedLemmas: 0, nextActions: ['Start research'] };
      this.store.saveWorking(id, w);
      this.store.insert('artifacts', { id: newId('art'), research_id: id, kind: 'original-problem', path: join(ws, 'problem', 'original-problem.json'), sha256: sha256(JSON.stringify(original, null, 2)), version: 1, immutable: 1, created_at: ts });
    });
    this.event(id, 'research.created', { title: problem.title, statementHash, mode: config.mode, runMode: config.runMode });
    return id;
  }

  research(id: string): ResearchRow {
    const r = this.store.get<ResearchRow>('SELECT * FROM research WHERE id = ?', id);
    if (!r) throw new Error(`unknown research ${id}`);
    return r;
  }
  config(id: string): ResearchConfig { return ResearchConfig.parse(JSON.parse(this.research(id).config_json)); }
  /** Working memory with the atomic counters overlaid (counters are authoritative). */
  working(id: string): Working {
    const w = this.store.loadWorking<Working>(id)!;
    const c = this.store.counters(id);
    return { ...w, modelCalls: c.modelCalls ?? 0, toolExecutions: c.toolExecutions ?? 0, costUsd: c.costUsd ?? 0, contextTokensMax: c.contextTokensMax ?? 0 };
  }
  runningIds(): string[] { return [...this.running.keys()]; }
  /** The user changes which model/effort fills each role. Only while not running; logged; never automatic. */
  updateSlots(id: string, slots: unknown): void {
    // Allowed while running: the engine reads the roster at every model call, so a change applies from the next call.
    const running = this.isRunning(id);
    const cfg = ResearchConfig.parse({ ...this.config(id), slots });
    const before = this.config(id).slots.map((s) => `${s.slot}=${s.provider}/${s.model ?? ''}/${s.effort ?? ''}`);
    this.store.run('UPDATE research SET config_json = ?, updated_at = ? WHERE id = ?', JSON.stringify(cfg), nowIso(), id);
    this.event(id, 'config.slots_changed', { by: 'user', whileRunning: running, before, after: cfg.slots.map((s) => `${s.slot}=${s.provider}/${s.model ?? ''}/${s.effort ?? ''}`) });
  }
  isRunning(id: string): boolean { return this.running.has(id) || this.store.leaseHolder(id) !== null; }

  /** Run until a terminal, waiting or paused state. Safe to call after a crash: finished nodes are replayed from cache. */
  async run(id: string): Promise<ResearchState> {
    if (this.running.has(id)) throw new Error('research is already running');
    if (!this.store.acquireLease(id, process.pid)) throw new Error(`research is already running in another process (pid ${this.store.leaseHolder(id)})`);
    const ctl = new AbortController();
    this.running.set(id, ctl);
    const hb = setInterval(() => this.store.heartbeat(id, process.pid), 10_000);
    hb.unref();
    this.pauseRequested.delete(id);
    this.event(id, 'run.started', { state: this.research(id).state });
    try {
      for (;;) {
        const r = this.research(id);
        if (TERMINAL_STATES.has(r.state) || r.state === 'PAUSED' || r.state === 'WAITING_FOR_HUMAN' || r.state === 'WAITING_FOR_LITERATURE' && this.working(id).waiting) return r.state;
        if (this.pauseRequested.has(id) || this.store.counters(id).pauseRequested) { this.store.run("DELETE FROM counters WHERE research_id = ? AND key = 'pauseRequested'", id); this.transition(id, 'PAUSED', 'paused by user', r.state); return 'PAUSED'; }
        try {
          this.checkBudget(id);
          const next = await this.step(id, r.state, ctl.signal);
          this.transition(id, next);
          this.store.checkpoint(id, next, this.working(id).round, this.working(id));
          if (TERMINAL_STATES.has(next) && next !== 'COMPLETED') await this.exportPartial(id, next === 'REFUTED' ? 'refuted' : undefined);
        } catch (e) {
          if (e instanceof NodeBlocked) {
            const w = this.working(id);
            w.waiting = { kind: e.kind, detail: e.message, remedy: e.extra.remedy, handoffs: e.extra.handoffs, resetsAt: e.extra.resetsAt };
            this.store.saveWorking(id, w);
            this.transition(id, e.kind === 'handoff' ? 'WAITING_FOR_HUMAN' : 'PAUSED', e.message, r.state);
            return this.research(id).state;
          }
          if (e instanceof BudgetStop) { this.transition(id, e.state, e.message); await this.exportPartial(id); return e.state; }
          if (ctl.signal.aborted) {
            if (this.pauseRequested.has(id)) { this.transition(id, 'PAUSED', 'paused by user', r.state); return 'PAUSED'; }
            this.transition(id, 'FAILED', 'cancelled by user'); await this.exportPartial(id); return 'FAILED';
          }
          this.event(id, 'run.error', { state: r.state, error: (e as Error).message, stack: (e as Error).stack?.split('\n').slice(0, 4) });
          this.transition(id, 'PAUSED', `error in ${r.state}: ${(e as Error).message}`, r.state);
          return 'PAUSED';
        }
      }
    } finally {
      clearInterval(hb);
      this.store.releaseLease(id, process.pid);
      this.running.delete(id);
      this.event(id, 'run.stopped', { state: this.research(id).state });
    }
  }

  pause(id: string): void {
    if (!this.running.has(id) && this.store.leaseHolder(id) !== null) { this.store.run("INSERT INTO counters (research_id, key, value) VALUES (?, 'pauseRequested', 1) ON CONFLICT(research_id, key) DO UPDATE SET value = 1", id); this.event(id, 'pause.requested', { by: process.pid }); return; }
    this.pauseRequested.add(id); this.running.get(id)?.abort(); if (!this.running.has(id)) { const r = this.research(id); if (!TERMINAL_STATES.has(r.state) && r.state !== 'PAUSED') this.transition(id, 'PAUSED', 'paused by user', r.state); } }
  async cancel(id: string): Promise<void> {
    const ctl = this.running.get(id);
    if (ctl) { ctl.abort(); return; }
    const r = this.research(id);
    if (!TERMINAL_STATES.has(r.state)) { this.transition(id, 'FAILED', 'cancelled by user'); await this.exportPartial(id); }
  }
  /** Resume a PAUSED/WAITING research at the state it was parked in. */
  async resume(id: string): Promise<ResearchState> {
    const r = this.research(id);
    if ((r.state === 'PAUSED' || r.state === 'WAITING_FOR_HUMAN') && r.resume_state) {
      const w = this.working(id);
      for (const h of w.waiting?.handoffs ?? []) {
        if (h.provider === 'muse-email') this.store.run('INSERT INTO meta (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v = excluded.v',
          `muse-replay:${id}:${h.slot}`, h.handoffId);
      }
      delete w.waiting; this.store.saveWorking(id, w);
      this.transition(id, r.resume_state, 'resumed');
    }
    return this.run(id);
  }

  /**
   * User-initiated continuation from a recoverable stopped state (PARTIAL_RESULT, STAGNATED,
   * BUDGET_EXCEEDED, FAILED, or PAUSED). Optionally records new researcher guidance, extends
   * exhausted budgets, resets stagnation, and transitions to the chosen next stage.
   * Never alters the frozen statement or verification labels.
   */
  prepareContinue(id: string, opts: { target?: 'repair' | 'prove' | 'plan' | 'manuscript' | 'lean'; guidance?: string; extraRepairs?: number; extraRounds?: number } = {}): { state: ResearchState; guidanceId?: string } {
    if (this.isRunning(id)) throw new Error('research is already running');
    const r = this.research(id);
    const recoverable: ResearchState[] = ['PARTIAL_RESULT', 'STAGNATED', 'BUDGET_EXCEEDED', 'FAILED', 'PAUSED'];
    if (!recoverable.includes(r.state)) throw new Error(`cannot continue from state ${r.state}`);
    const w = this.working(id) as Working & { guidance?: Array<{ id: string; text: string; at: string }> };
    const cfg = this.config(id);

    let guidanceId: string | undefined;
    const text = opts.guidance?.trim();
    if (text) {
      const g = { id: newId('gd'), text: text.slice(0, 4000), at: nowIso() };
      w.guidance = [...(w.guidance ?? []), g].slice(-12);
      guidanceId = g.id;
      this.event(id, 'guidance.added', { id: g.id, text: g.text.slice(0, 300) });
    }

    let next: ResearchState;
    if (opts.target === 'manuscript') {
      if (!w.selectedCandidate) throw new Error('no reviewed proof candidate exists yet');
      cfg.mode = 'exploratory';
      if (w.plan) w.plan.needsLean = false;
      next = 'MANUSCRIPT_GENERATION';
    } else if (opts.target === 'lean') {
      if (!w.selectedCandidate) throw new Error('no reviewed proof candidate exists yet');
      w.formalAttempts = 0;
      next = w.formal?.aligned ? 'FORMAL_VERIFICATION' : 'FORMALIZING_PROBLEM';
    } else if (opts.target === 'plan') {
      next = 'PLANNING';
      w.roundOpen = false; w.candidatesThisRound = [];
    } else if (opts.target === 'prove') {
      next = 'PARALLEL_PROVING';
      w.roundOpen = false; w.candidatesThisRound = [];
    } else if (opts.target === 'repair') {
      next = w.selectedCandidate ? 'PROOF_REPAIR' : 'PARALLEL_PROVING';
      if (next === 'PARALLEL_PROVING') { w.roundOpen = false; w.candidatesThisRound = []; }
    } else if (r.state === 'PAUSED' && r.resume_state) {
      next = r.resume_state;
    } else {
      next = w.selectedCandidate ? 'PROOF_REPAIR' : 'PARALLEL_PROVING';
    }

    const extraRepairs = Math.max(1, Math.min(50, opts.extraRepairs ?? 5));
    const extraRounds = Math.max(1, Math.min(50, opts.extraRounds ?? 5));
    if (next === 'PROOF_REPAIR') cfg.searchPolicy = 'best-first';
    if (next === 'PROOF_REPAIR' || w.repairAttempts >= cfg.budget.maxRepairAttempts) {
      cfg.budget.maxRepairAttempts = Math.max(cfg.budget.maxRepairAttempts, w.repairAttempts) + extraRepairs;
    }
    if (w.round >= cfg.budget.maxRounds) cfg.budget.maxRounds = w.round + extraRounds;
    if (w.modelCalls >= cfg.budget.maxModelCalls) cfg.budget.maxModelCalls = w.modelCalls + 50;
    if (w.toolExecutions >= cfg.budget.maxToolExecutions) cfg.budget.maxToolExecutions = w.toolExecutions + 100;
    const elapsedMin = Math.ceil((Date.now() - Date.parse(w.startedAt)) / 60_000);
    if (elapsedMin >= cfg.budget.maxRuntimeMinutes) cfg.budget.maxRuntimeMinutes = elapsedMin + 360;

    w.stagnation = 0;
    w.repairsWithoutProgress = 0;
    w.repairsThisSolver = 0;
    delete w.waiting;
    this.store.saveWorking(id, w);
    const note = text ? `continued by user with guidance (${opts.target ?? 'auto'})` : `continued by user (${opts.target ?? 'auto'})`;
    this.store.run('UPDATE research SET config_json = ?, state = ?, resume_state = NULL, status_note = ?, updated_at = ? WHERE id = ?', JSON.stringify(cfg), next, note, nowIso(), id);
    this.event(id, 'run.continued', { from: r.state, to: next, target: opts.target ?? 'auto', guidanceId: guidanceId ?? null, maxRepairAttempts: cfg.budget.maxRepairAttempts, maxRounds: cfg.budget.maxRounds });
    this.event(id, 'state.transition', { from: r.state, to: next, note, resumeState: null });
    return { state: next, guidanceId };
  }

  async continueResearch(id: string, opts: { target?: 'repair' | 'prove' | 'plan'; guidance?: string; extraRepairs?: number; extraRounds?: number } = {}): Promise<ResearchState> {
    this.prepareContinue(id, opts);
    return this.run(id);
  }

  /**
   * Upgrade an already-proved study for formal Zenodo publication:
   * reuses the existing reviewed proof (`w.selectedCandidate`) and fills in whatever is missing
   * (Lean 4 formalization & kernel check, and/or regenerated manuscript + PDF + final review).
   */
  preparePublishUpgrade(id: string): { state: ResearchState; steps: string[] } {
    if (this.isRunning(id)) throw new Error('research is already running');
    const r = this.research(id);
    const w = this.working(id);
    const cfg = this.config(id);
    if (!w.selectedCandidate) throw new Error('需要先有通过审稿的证明草稿，才能补齐形式化与论文。 / No proved candidate exists yet to upgrade.');
    const allowed: ResearchState[] = ['COMPLETED', 'READY_FOR_EXPORT', 'WAITING_FOR_HUMAN', 'PARTIAL_RESULT', 'PAUSED'];
    if (!allowed.includes(r.state)) throw new Error(`当前状态 ${r.state} 暂不支持一键完善。 / Cannot upgrade from state ${r.state}.`);

    const steps: string[] = [];
    let next: ResearchState;
    if (!w.formal?.verified) {
      cfg.mode = 'strict-formal';
      w.formalAttempts = 0;
      w.lastLeanErrors = [];
      next = w.formal?.aligned ? 'FORMAL_VERIFICATION' : 'FORMALIZING_PROBLEM';
      steps.push('Lean 4 formalization & kernel verification', 'Regenerate manuscript & PDF with Lean certificate', 'Final review');
    } else {
      next = 'MANUSCRIPT_GENERATION';
      steps.push('Regenerate final manuscript & PDF', 'Final review');
    }

    cfg.budget.maxModelCalls = Math.max(cfg.budget.maxModelCalls, w.modelCalls) + 40;
    cfg.budget.maxToolExecutions = Math.max(cfg.budget.maxToolExecutions, w.toolExecutions) + 80;
    const elapsedMin = Math.ceil((Date.now() - Date.parse(w.startedAt)) / 60_000);
    if (elapsedMin >= cfg.budget.maxRuntimeMinutes) cfg.budget.maxRuntimeMinutes = elapsedMin + 360;

    w.stagnation = 0;
    w.repairsWithoutProgress = 0;
    delete w.waiting;
    this.store.saveWorking(id, w);
    const note = `upgrading study for Zenodo publication (${steps[0]})`;
    this.store.run('UPDATE research SET config_json = ?, state = ?, resume_state = NULL, status_note = ?, updated_at = ? WHERE id = ?', JSON.stringify(cfg), next, note, nowIso(), id);
    this.event(id, 'run.upgrade_for_publish', { from: r.state, to: next, steps });
    this.event(id, 'state.transition', { from: r.state, to: next, note, resumeState: null });
    return { state: next, steps };
  }

  /** Human actions (spec §6, §16, §23): import handoff answers, approve/reject, skip a blocked slot, confirm statement, or waive Lean in exploratory mode. */
  async humanAction(id: string, a: { type: 'import-handoff'; provider: string; handoffId: string; answer: string; reportedModel?: string } | { type: 'approve' | 'reject'; note?: string } | { type: 'skip-slot'; slot: string; reason: string } | { type: 'waive-literature'; reason: string } | { type: 'confirm-statement'; leanStatement?: string } | { type: 'skip-formal'; reason?: string }): Promise<void> {
    const r = this.research(id); const w = this.working(id);
    this.event(id, 'human.action', { ...a, answer: 'answer' in a ? `[${a.answer.length} chars]` : undefined });
    if (a.type === 'import-handoff') {
      const p = this.registry.get(a.provider);
      if (!(p instanceof ManualHandoffProvider)) throw new Error(`${a.provider} is not a handoff provider`);
      p.importResponse(id, a.handoffId, a.answer, a.reportedModel);
      if (a.provider === 'muse-email' && r.resume_state) {
        const h = w.waiting?.handoffs?.find((entry) => entry.handoffId === a.handoffId && entry.provider === 'muse-email');
        if (h) this.store.run('INSERT INTO meta (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v = excluded.v',
          `muse-replay:${id}:${h.slot}`, h.handoffId);
      }
      if (w.waiting?.handoffs) w.waiting.handoffs = w.waiting.handoffs.filter((h) => h.handoffId !== a.handoffId);
      this.store.saveWorking(id, w);
      return;
    }
    if (a.type === 'skip-slot') { w.skippedSlots[a.slot] = a.reason; this.store.saveWorking(id, w); return; }
    if (a.type === 'waive-literature') { w.literatureWaived = true; this.store.saveWorking(id, w); return; }
    if (a.type === 'confirm-statement') {
      const human = { checks: [...(w.formal?.alignment?.checks ?? []), { check: 'human-confirmation', equivalent: true, detail: `confirmed at ${nowIso()}` }], basis: 'confirmed by a person' };
      if (a.leanStatement && w.formal) { w.formal = { ...w.formal, statement: a.leanStatement, hash: sha256(a.leanStatement), aligned: true, alignment: human }; }
      else if (w.formal) { w.formal.aligned = true; w.formal.alignment = human; }
      this.store.saveWorking(id, w); return;
    }
    if (a.type === 'skip-formal') {
      if (this.config(id).mode === 'strict-formal') throw new Error('cannot skip Lean formalization in strict-formal mode');
      if (w.plan) w.plan.needsLean = false;
      delete w.waiting;
      this.store.saveWorking(id, w);
      return;
    }
    if (r.state !== 'WAITING_FOR_HUMAN' || w.waiting?.kind !== 'approval') throw new Error('nothing is waiting for approval');
    delete w.waiting; this.store.saveWorking(id, w);
    if (a.type === 'approve') this.transition(id, 'READY_FOR_EXPORT', `approved by user${a.note ? `: ${a.note}` : ''}`);
    else { this.transition(id, 'PARTIAL_RESULT', `rejected by user${a.note ? `: ${a.note}` : ''}`); await this.exportPartial(id); }
  }

  // ─── State handlers ──────────────────────────────────────────────────────────
  private async step(id: string, state: ResearchState, signal: AbortSignal): Promise<ResearchState> {
    switch (state) {
      case 'CREATED': return 'PLANNING';
      case 'PLANNING': return this.planning(id, signal);
      case 'LITERATURE_RESEARCH': return this.literature(id, signal);
      case 'WAITING_FOR_LITERATURE': return this.literatureImport(id, signal);
      case 'FORMALIZING_PROBLEM': return this.formalizeProblem(id, signal);
      case 'PARALLEL_PROVING': return this.parallelProving(id, signal);
      case 'CANDIDATE_SELECTION': return this.selectCandidate(id);
      case 'COUNTEREXAMPLE_SEARCH': return this.counterexampleSearch(id, signal);
      case 'ADVERSARIAL_REVIEW': return this.adversarialReview(id, signal);
      case 'PROOF_REPAIR': return this.repair(id, signal);
      case 'LEMMA_PROVING': return this.lemmaProving(id, signal);
      case 'LEMMA_REVIEW': return this.lemmaReview(id, signal);
      case 'FORMAL_VERIFICATION': return this.formalVerification(id, signal);
      case 'MANUSCRIPT_GENERATION': return this.manuscript(id, signal);
      case 'FINAL_REVIEW': return this.finalReview(id, signal);
      case 'NOVELTY_AUDIT': return this.noveltyAudit(id, signal);
      case 'READY_FOR_EXPORT': { await exportPackage(this, id, { partial: false }); return 'COMPLETED'; }
      default: throw new Error(`no handler for state ${state}`);
    }
  }

  private async planning(id: string, signal: AbortSignal): Promise<ResearchState> {
    const r = this.research(id); const w = this.working(id);
    const ctx = this.baseContext(id, 'Produce the research plan for the ORIGINAL RESEARCH STATEMENT.');
    const { value } = await this.callModel(id, 'PLANNING', this.slot(id, 'planner'), SYSTEM.planner!, ctx, PlanOutput, signal);
    w.plan = value;
    const graph = new ProofGraph(this.store, id);
    for (const d of value.definitions) graph.addEdge(w.mainNodeId, graph.addNode({ kind: 'DEFINITION', label: d.term, statement: d.meaning, status: 'SOURCE_BACKED', branchId: w.branchId, payload: { from: 'problem statement (planner reading)' } }), 'USES');
    for (const a of value.assumptions) graph.addEdge(w.mainNodeId, graph.addNode({ kind: 'ASSUMPTION', label: 'Hypothesis', statement: a, status: 'SOURCE_BACKED', branchId: w.branchId, payload: { from: 'problem statement' } }), 'DEPENDS_ON');
    const rec = this.graph(id); rec.ensure(r, value, w.branchId); rec.plan(value, w.branchId);
    w.nextActions = ['Literature research'];
    this.store.saveWorking(id, w);
    writeFileSync(join(r.workspace, 'problem', 'research-plan.json'), JSON.stringify(value, null, 2));
    return 'LITERATURE_RESEARCH';
  }

  private async literature(id: string, signal: AbortSignal): Promise<ResearchState> {
    const r = this.research(id); const w = this.working(id);
    if (!this.ablations(id).literature) { this.event(id, 'ablation.skipped', { node: 'LITERATURE_RESEARCH' }); return 'FORMALIZING_PROBLEM'; }
    const queries = (w.plan?.searchQueries ?? [r.title]).slice(0, 4);
    const key = this.idemKey(id, 'LITERATURE_DB', canonicalJson(queries));
    let report = this.cachedOutput<Awaited<ReturnType<typeof searchAll>>>(key);
    if (!report) {
      report = await this.tool(id, 'LITERATURE_DB', { queries }, () => (this.opts.search ?? searchAll)(queries, { perSource: 5, signal }));
      this.recordToolRun(id, 'LITERATURE_DB', key, report);
      for (const rec of report.records) this.store.addLiterature(id, rec, rec);
    }
    writeFileSync(join(r.workspace, 'literature', 'database-search.json'), JSON.stringify(report, null, 2));
    this.event(id, 'literature.database', { queries, databases: report.databases, records: report.records.length });
    // Automatically fetch full-text arXiv excerpts for papers explicitly cited in the statement or prior work (best-effort, non-blocking).
    if (!this.opts.search) {
      const textPool = [r.statement, w.priorWork?.dossier ?? ''].join(' ');
      const citedIds = new Set<string>([...textPool.matchAll(/arXiv:(\d{4}\.\d{4,5}(?:v\d+)?)/gi)].map((m) => m[1]!));
      for (const lr of this.store.all<{ arxiv_id: string | null }>('SELECT arxiv_id FROM literature WHERE research_id = ? AND arxiv_id IS NOT NULL LIMIT 3', id)) {
        if (lr.arxiv_id && /^\d{4}\.\d{4,5}(?:v\d+)?$/.test(lr.arxiv_id)) citedIds.add(lr.arxiv_id);
      }
      const fetchedBlocks: string[] = [];
      for (const aid of [...citedIds].slice(0, 2)) {
        const res = await fetchArxivExcerpt(aid, textPool, { maxChars: 2800, signal }).catch(() => null);
        if (res?.fullTextAvailable && res.excerpt) {
          writeFileSync(join(r.workspace, 'literature', `arxiv-${aid}.txt`), res.excerpt);
          fetchedBlocks.push(`Full-text excerpt from ${res.url} (arXiv:${aid}):\n${res.excerpt}`);
        }
      }
      if (fetchedBlocks.length) {
        w.priorWork = {
          dossier: [...fetchedBlocks, w.priorWork?.dossier].filter(Boolean).join('\n\n'),
          sources: [...new Set([...(w.priorWork?.sources ?? []), ...[...citedIds].slice(0, 2).map((a) => `arXiv:${a}`)])],
        };
        this.store.saveWorking(id, w);
      }
    }
    // Muse (or another literature slot) runs on top of the database layer, never instead of it.
    if (this.slotOrNull(id, 'literature') && !w.literatureWaived) return 'WAITING_FOR_LITERATURE';
    return 'FORMALIZING_PROBLEM';
  }

  private async literatureImport(id: string, signal: AbortSignal): Promise<ResearchState> {
    const w = this.working(id); const slot = this.slotOrNull(id, 'literature');
    if (!slot || w.literatureWaived || w.skippedSlots[slot.slot]) return 'FORMALIZING_PROBLEM';
    const ctx = this.baseContext(id, 'Find the most relevant existing literature: known proofs, equivalent or stronger theorems, known counterexamples, related open problems.');
    for (const h of this.retriever.literatureForContext(this.research(id).title, id, 15)) ctx.add('literature', { text: `${h.title}\n${h.text}`, source: h.id, untrusted: true });
    // Lenient on wording (Muse/other agents describe access in prose); strict on what we store.
    const access = (v: unknown) => { const s = String(v ?? '').toLowerCase(); return /no access|not access|unavailable|paywall/.test(s) ? 'NO_ACCESS' : /full|read in full|section read|open access/.test(s) ? 'FULL_TEXT' : /abstract/.test(s) ? 'ABSTRACT_ONLY' : 'ABSTRACT_ONLY'; };
    const LitReport = z.object({ records: z.array(LiteratureRecord.partial().extend({ title: z.string(), accessStatus: z.preprocess(access, z.enum(['FULL_TEXT', 'ABSTRACT_ONLY', 'NO_ACCESS'])).optional(), relevance: z.preprocess((v) => (typeof v === 'number' ? Math.max(0, Math.min(1, v)) : undefined), z.number().optional()), verification: z.any().optional() })), summary: z.string().optional() });
    const { value, result } = await this.callModel(id, 'LITERATURE_MUSE', slot, SYSTEM.literature!, ctx, LitReport, signal, { lenient: true });
    let n = 0;
    for (const rec of value.records) {
      // Anything a model or Muse reports stays UNVERIFIED until its identifier resolves.
      this.store.addLiterature(id, { paperId: rec.paperId ?? `muse:${sha256(rec.title).slice(0, 10)}`, title: rec.title, doi: rec.doi ?? null, arxivId: rec.arxivId ?? null, source: result.provenance === 'manual-handoff' ? 'muse-handoff' : slot.provider, verification: 'UNVERIFIED', accessStatus: rec.accessStatus ?? 'ABSTRACT_ONLY', abstract: rec.abstract ?? null }, rec);
      n++;
    }
    this.event(id, 'literature.imported', { records: n, provenance: result.provenance });
    return 'FORMALIZING_PROBLEM';
  }

  private async formalizeProblem(id: string, signal: AbortSignal): Promise<ResearchState> {
    const cfg = this.config(id); const w = this.working(id);
    const wantLean = cfg.mode === 'strict-formal' || !!w.plan?.needsLean;
    if (w.formal?.aligned && w.selectedCandidate) return 'FORMAL_VERIFICATION';
    if (!wantLean || w.formal?.aligned) return 'PARALLEL_PROVING';
    const formalizer = this.slot(id, 'formalizer');
    const StatementOnly = z.object({ leanStatement: z.string(), usesMathlib: z.boolean(), notes: z.string() });
    const ctx = this.baseContext(id, `Write ONLY the Lean 4 theorem statement (no proof) for the ORIGINAL RESEARCH STATEMENT, starting with \`theorem ${THEOREM_NAME}\` and ending right before \`:=\`. It must be faithful: same quantifiers, domains and hypotheses. ${mathlibStatus().ready ? `Mathlib ${MATHLIB.tag} is available (set usesMathlib true if the statement needs it).` : 'Mathlib is NOT available: the statement must use the Lean 4 core library only.'}`);
    const { value } = await this.callModel(id, 'FORMALIZE_STATEMENT', formalizer, SYSTEM.formalizer!, ctx, StatementOnly, signal);
    const stripMainProof = (src: string) => {
      const idx = src.search(new RegExp(`\\btheorem\\s+${THEOREM_NAME}\\b`));
      if (idx < 0) return src.replace(/\s*:=\s*(?:by\b|sorry\b)[\s\S]*$/, '').trim();
      // Only strip an actual proof body (`:= by ...` or `:= sorry`), never `:=` inside `let ... :=` in the theorem type.
      const tail = src.slice(idx).replace(/\s*:=\s*(?:by\b|sorry\b)[\s\S]*$/, '').trim();
      return (src.slice(0, idx) + tail).trim();
    };
    let statement = stripMainProof(value.leanStatement);
    let usesMathlib = value.usesMathlib;
    // Independent alignment check: a different slot, fresh session, sees only the two statements.
    const aligner = this.slot(id, 'reviewer');
    const runAlign = async (stmt: string) => {
      const actx = new ContextBuilder(this.config(id).budget.maxContextTokens)
        .add('statement', this.research(id).statement)
        .add('task', `Compare the natural-language statement above with this Lean 4 statement and decide whether they are mathematically equivalent:\n\n\`\`\`lean\n${stmt}\n\`\`\``);
      return (await this.callModel(id, 'STATEMENT_ALIGNMENT', aligner, SYSTEM.aligner!, actx, AlignmentOutput, signal)).value;
    };
    let al = await runAlign(statement);
    if (!al.aligned || al.strengthRelation !== 'EQUIVALENT') {
      // Auto-retry formalization once with the aligner's critique so the user is not forced to hand-edit Lean.
      const retryCtx = this.baseContext(id, `Rewrite ONLY the Lean 4 theorem statement (no proof, ending before \`:=\`) for the ORIGINAL RESEARCH STATEMENT, starting with \`theorem ${THEOREM_NAME}\`. Avoid \`let ... :=\` inside the theorem type (put helper \`def\`s BEFORE \`theorem ${THEOREM_NAME}\`). Fix these alignment issues from the previous attempt:\n- ${al.differences.join('\n- ') || al.strengthRelation}`);
      const retry = (await this.callModel(id, 'FORMALIZE_STATEMENT', formalizer, SYSTEM.formalizer!, retryCtx, StatementOnly, signal, { salt: 'retry-1' })).value;
      statement = stripMainProof(retry.leanStatement);
      usesMathlib = retry.usesMathlib;
      al = await runAlign(statement);
    }
    const checks: Array<{ check: string; equivalent: boolean; detail: string }> = [{ check: 'ai-comparison', equivalent: al.aligned && al.strengthRelation === 'EQUIVALENT', detail: `${al.strengthRelation}${al.differences.length ? `: ${al.differences.join('; ')}` : ''}` }];
    const other = (avoid: string[]) => this.slotsFor(id, 'solver').find((s) => !avoid.includes(s.provider)) ?? this.slotsFor(id, 'solver')[0] ?? formalizer;
    // Phase 4b: blind back-translation by a different model, compared with the original.
    let reverse: z.infer<typeof ReverseTranslationOutput> | undefined;
    if (cfg.formalAlignment === 'ai-reverse' && checks[0]!.equivalent) {
      const translator = other([formalizer.provider, aligner.provider]);
      const rctx = new ContextBuilder(cfg.budget.maxContextTokens).add('task', `Translate this Lean 4 statement into precise mathematics:\n\n\`\`\`lean\n${statement}\n\`\`\``);
      reverse = (await this.callModel(id, 'REVERSE_TRANSLATION', translator, SYSTEM['reverse-translator']!, rctx, ReverseTranslationOutput, signal, { freshSession: true })).value;
      const cctx = new ContextBuilder(cfg.budget.maxContextTokens).add('statement', this.research(id).statement)
        .add('task', `A reviewer who saw ONLY the Lean statement translated it as follows. Decide whether this translation states the same mathematics as the ORIGINAL STATEMENT above (quantifier domains, hypotheses, conclusion).\n\nTranslation: ${reverse.translation}\nQuantifiers: ${reverse.quantifiers.join('; ')}\nHypotheses: ${reverse.hypotheses.join('; ')}\nConclusion: ${reverse.conclusion}`);
      const { value: ra } = await this.callModel(id, 'REVERSE_ALIGNMENT', aligner, SYSTEM.aligner!, cctx, AlignmentOutput, signal, { freshSession: true });
      checks.push({ check: 'blind-back-translation', equivalent: ra.aligned && ra.strengthRelation === 'EQUIVALENT', detail: `${ra.strengthRelation}${ra.differences.length ? `: ${ra.differences.join('; ')}` : ''}` });
    }
    // Phase 4b: independent second formalization; identical or Lean-proved equivalent strengthens, else an AI cross-check.
    let independent: { statement: string; status: string; tactic?: string } | undefined;
    if (cfg.independentFormalization && checks.every((c) => c.equivalent)) {
      const second = other([formalizer.provider]);
      const { value: v2 } = await this.callModel(id, 'FORMALIZE_STATEMENT_2', second, SYSTEM.formalizer!, ctx, StatementOnly, signal, { freshSession: true });
      const statement2 = stripMainProof(v2.leanStatement);
      const ml = mathlibStatus(); const useMl = (usesMathlib || v2.usesMathlib) && ml.ready;
      this.bumpTool(id);
      const eq = await this.tool(id, 'LEAN_EQUIVALENCE', { a: sha256(statement), b: sha256(statement2) }, () => checkEquivalence(statement, statement2, { workDir: join(this.research(id).workspace, 'formalization', 'equivalence'), trustedAxioms: cfg.trustedAxioms, allowMathlib: useMl, mathlib: ml, signal, imports: useMl ? 'import Mathlib' : undefined }), { output: (x) => ({ status: x.status, tactic: x.tactic ?? null }), ok: (x) => x.status === 'IDENTICAL' || x.status === 'PROVED_EQUIVALENT', evidence: 'formal' });
      independent = { statement: statement2, status: eq.status, tactic: eq.tactic };
      if (eq.status === 'IDENTICAL' || eq.status === 'PROVED_EQUIVALENT') checks.push({ check: 'independent-formalization', equivalent: true, detail: eq.status === 'IDENTICAL' ? 'identical statement' : `Lean proved the two statements equivalent (${eq.tactic})` });
      else {
        const xctx = new ContextBuilder(cfg.budget.maxContextTokens).add('statement', this.research(id).statement).add('task', `Two formalizations of the ORIGINAL STATEMENT were written independently. Decide whether the two Lean statements are mathematically equivalent.\n\nA:\n\`\`\`lean\n${statement}\n\`\`\`\nB:\n\`\`\`lean\n${statement2}\n\`\`\``);
        const { value: xa } = await this.callModel(id, 'FORMAL_CROSS_CHECK', aligner, SYSTEM.aligner!, xctx, AlignmentOutput, signal, { freshSession: true });
        checks.push({ check: 'independent-formalization', equivalent: xa.aligned && xa.strengthRelation === 'EQUIVALENT', detail: `Lean: ${eq.status}; AI cross-check: ${xa.strengthRelation}${xa.differences.length ? `: ${xa.differences.join('; ')}` : ''}` });
      }
    }
    const aligned = checks.every((c) => c.equivalent);
    w.formal = { statement, hash: sha256(statement), aligned, usesMathlib, alignment: { checks, basis: 'AI judgement (no person has confirmed the formal statement)' } };
    this.store.saveWorking(id, w);
    writeFileSync(join(this.research(id).workspace, 'formalization', 'statement.json'), JSON.stringify({ statement, alignment: al, checks, reverseTranslation: reverse ?? null, independent: independent ?? null, lockedAt: aligned ? nowIso() : null }, null, 2));
    this.event(id, 'formal.alignment', { aligned, checks });
    if (!aligned) {
      const failed = checks.filter((c) => !c.equivalent);
      throw new NodeBlocked('handoff', `Formal statement may not match the original — ${failed.map((c) => `${c.check}: ${c.detail}`).join(' | ')}`, { remedy: 'Inspect the Lean statement in Verification Center, edit or confirm it (confirm-statement), then resume.' });
    }
    return w.selectedCandidate ? 'FORMAL_VERIFICATION' : 'PARALLEL_PROVING';
  }

  private async parallelProving(id: string, signal: AbortSignal): Promise<ResearchState> {
    const w = this.working(id); const cfg = this.config(id);
    // A resumed round (after a handoff/limit pause) keeps its number so finished solver calls replay from cache.
    if (!w.roundOpen) { w.round += 1; w.candidatesThisRound = []; w.roundOpen = true; this.store.saveWorking(id, w); }
    this.store.run('UPDATE research SET round = ? WHERE id = ?', w.round, id);
    const available = this.slotsFor(id, 'solver').filter((s) => !w.skippedSlots[s.slot]);
    if (cfg.solverStrategy === 'escalate' && w.activeSolver === undefined && cfg.routingPolicy !== 'static' && available.length > 1) {
      const routed = this.routeSlot(id, 'PARALLEL_PROVING', available);
      w.activeSolver = Math.max(0, available.findIndex((s) => s.slot === routed)); this.store.saveWorking(id, w);
    }
    // Escalating strategy: only the active solver works; others are used only after it got stuck.
    const solvers = cfg.solverStrategy === 'escalate' ? available.slice((w.activeSolver ?? 0) % Math.max(1, available.length)).slice(0, 1) : available.slice(0, cfg.budget.maxParallelSolvers);
    if (!solvers.length) throw new NodeBlocked('blocked', 'No solver slot is available', { remedy: 'Configure at least one solver in Settings.' });
    const firstLemma = w.plan?.subproblems.find((subproblem) => !subproblem.dependsOn.length);
    const objective = (w.round === 1 ? w.firstResearchTarget : undefined) ?? {
      target: w.round === 1 ? firstLemma?.statement ?? this.research(id).statement : `Try a different route to: ${this.research(id).statement}`,
      criterion: 'Return a derivation, a runnable check, or an explicit failed attempt with its exact obstruction.',
    };
    const ctxFor = () => {
      // Independent first round: NO other model's candidates, reviews or confidence are included.
      const ctx = this.baseContext(id, w.round === 1 ? 'Work independently on a concrete route toward the ORIGINAL STATEMENT. Start with the named subgoal and carry through an actual proof step or counterexample check.' : `Round ${w.round}. Previous rounds did not produce an accepted proof. Use a genuinely different route from the failed ones listed.`);
      ctx.add('dependencies', { text: `First target: ${objective.target}\nAcceptance criterion: ${objective.criterion} Report the main theorem as partial if the remaining steps are open.`, source: 'proof-objective', untrusted: true });
      this.addKnowledgeAndFailures(id, ctx);
      return ctx;
    };
    const results = await Promise.allSettled(solvers.map((s) => this.callModel(id, 'PARALLEL_PROVING', s, SYSTEM.solver!, ctxFor(), CandidateOutput, signal, { objective })));
    const blocked: NodeBlocked[] = [];
    w.candidatesThisRound = [];
    results.forEach((res, i) => {
      const s = solvers[i]!;
      if (res.status === 'fulfilled') w.candidatesThisRound.push(this.candidateFor(id, s, res.value.value, res.value.result));
      else if (res.reason instanceof NodeBlocked) blocked.push(res.reason);
      else throw res.reason;
    });
    this.store.saveWorking(id, w);
    if (blocked.length) {
      // Independence requires every configured solver; finished ones are cached and will not re-run.
      throw new NodeBlocked(blocked.some((b) => b.kind === 'blocked') ? 'blocked' : 'handoff', blocked.map((b) => b.message).join(' | '), { handoffs: blocked.flatMap((b) => b.extra.handoffs ?? []), remedy: blocked.map((b) => b.extra.remedy).filter(Boolean).join(' ') || 'Import the handoff answers or skip the blocked slot, then resume.', resetsAt: blocked.find((b) => b.extra.resetsAt)?.extra.resetsAt });
    }
    w.roundOpen = false; this.store.saveWorking(id, w);
    return 'CANDIDATE_SELECTION';
  }

  /** Re-use the stored candidate when a replayed node returns the identical artefact (no duplicates after resume). */
  private candidateFor(id: string, slot: AgentSlot, c: z.infer<typeof CandidateOutput>, result: ExecuteResult): string {
    const w = this.working(id);
    const hit = this.store.get<Row>('SELECT id FROM candidates WHERE research_id = ? AND round = ? AND slot = ? AND artifact_hash = ?', id, w.round, slot.slot, sha256(canonicalJson(c)));
    return hit ? String(hit.id) : this.saveCandidate(id, slot, c, result);
  }

  private selectCandidate(id: string): ResearchState {
    const w = this.working(id);
    const cands = w.candidatesThisRound.map((c) => this.store.get<Row>('SELECT * FROM candidates WHERE id = ?', c)!).map((row) => ({ row, c: JSON.parse(String(row.json)) as z.infer<typeof CandidateOutput> }));
    for (const { c, row } of cands) for (const a of c.approachesTried.filter((x) => x.failed)) this.store.addFailure({ researchId: id, branchId: w.branchId, kind: 'approach', description: a.approach, reason: a.outcome, verificationStatus: 'MODEL_CLAIMED', related: [String(row.id)] });
    const disproof = cands.find(({ c }) => c.verdictOnStatement === 'DISPROVED' && c.counterexample);
    const score = (c: z.infer<typeof CandidateOutput>) => (c.verdictOnStatement === 'PROVED' ? 100 : c.verdictOnStatement === 'PARTIAL' ? 40 : 0) - 5 * c.unresolvedObligations.length - 3 * c.lemmas.filter((l) => l.status === 'unproved').length;
    const ranked = cands.filter(({ c }) => c.verdictOnStatement === 'PROVED' || c.verdictOnStatement === 'PARTIAL').sort((a, b) => score(b.c) - score(a.c));
    const pick = disproof ?? ranked[0];
    if (!pick) {
      w.stagnation += 1; this.store.saveWorking(id, w);
      this.event(id, 'selection.none', { round: w.round, stagnation: w.stagnation });
      this.escalateSolver(id, 'no usable candidate this round');
      if (w.round >= this.config(id).budget.maxRounds) return 'PARTIAL_RESULT';
      return 'PARALLEL_PROVING';
    }
    w.selectedCandidate = String(pick.row.id);
    this.store.run('UPDATE candidates SET status = ? WHERE id = ?', 'SELECTED', w.selectedCandidate);
    this.store.saveWorking(id, w);
    this.event(id, 'selection.picked', { candidate: w.selectedCandidate, verdict: pick.c.verdictOnStatement, others: cands.length - 1 });
    return 'COUNTEREXAMPLE_SEARCH';
  }

  private async counterexampleSearch(id: string, signal: AbortSignal): Promise<ResearchState> {
    const w = this.working(id);
    const row = this.store.get<Row>('SELECT * FROM candidates WHERE id = ?', w.selectedCandidate)!;
    const c = JSON.parse(String(row.json)) as z.infer<typeof CandidateOutput>;
    const evidence: Array<{ purpose: string; ok: boolean; stdout: string; isolation: string; codeHash: string }> = [];
    for (const comp of c.computationsRequested.slice(0, 6)) {
      const key = this.idemKey(id, 'SYMPY', `${row.id}|${sha256(comp.sympy)}`);
      let run = this.cachedOutput<Awaited<ReturnType<typeof runPython>>>(key);
      if (!run) { this.bumpTool(id); run = await this.tool(id, 'SYMPY', { codeHash: sha256(comp.sympy), purpose: comp.purpose }, () => runPython(comp.sympy, { timeoutMs: 60_000, signal }), { versions: (x) => x.versions, output: ({ ok, stdout, stderr, code, timedOut, codeHash, isolation }) => ({ ok, stdout, stderr, code, timedOut, codeHash, isolation }), ok: (x) => x.ok, evidence: 'computational' }); this.recordToolRun(id, 'SYMPY', key, run); }
      evidence.push({ purpose: comp.purpose, ok: run.ok, stdout: run.stdout.slice(0, 4000), isolation: run.isolation, codeHash: run.codeHash });
    }
    writeFileSync(join(this.research(id).workspace, 'experiments', `${row.id}.json`), JSON.stringify(evidence, null, 2));
    this.event(id, 'tools.evidence', { candidate: row.id, runs: evidence.map((e) => ({ purpose: e.purpose, ok: e.ok })) });
    if (c.verdictOnStatement === 'DISPROVED') {
      const confirmed = evidence.some((e) => e.ok && /COUNTEREXAMPLE_CONFIRMED/.test(e.stdout));
      if (!confirmed) {
        this.store.addFailure({ researchId: id, branchId: w.branchId, kind: 'counterexample', description: `claimed counterexample: ${c.counterexample}`, reason: 'sandboxed computation did not confirm it', verificationStatus: 'REFUTED' });
        // Treat as no progress for this candidate; try the next one or a new round.
        w.candidatesThisRound = w.candidatesThisRound.filter((x) => x !== row.id); this.store.saveWorking(id, w);
        return 'CANDIDATE_SELECTION';
      }
      // A computed counterexample still goes through the adversarial reviewer (does it really violate the ORIGINAL statement?).
    }
    return 'ADVERSARIAL_REVIEW';
  }

  private async adversarialReview(id: string, signal: AbortSignal): Promise<ResearchState> {
    const w = this.working(id); const cfg = this.config(id);
    const row = this.store.get<Row>('SELECT * FROM candidates WHERE id = ?', w.selectedCandidate)!;
    const c = JSON.parse(String(row.json)) as z.infer<typeof CandidateOutput>;
    if (!this.ablations(id).adversarialReview) {
      // Evaluation ablation only: no referee. A claimed disproof is never accepted without one.
      this.store.run('UPDATE candidates SET status = ? WHERE id = ?', 'REVIEW_SKIPPED_ABLATION', row.id);
      this.event(id, 'ablation.skipped', { node: 'ADVERSARIAL_REVIEW', candidate: row.id });
      if (c.verdictOnStatement === 'DISPROVED') return 'PARTIAL_RESULT';
      return cfg.mode === 'strict-formal' || !!w.formal?.aligned ? 'FORMAL_VERIFICATION' : 'MANUSCRIPT_GENERATION';
    }
    const evidencePath = join(this.research(id).workspace, 'experiments', `${row.id}.json`);
    const ctx = this.baseContext(id, c.verdictOnStatement === 'DISPROVED'
      ? 'Referee this claimed COUNTEREXAMPLE: does it satisfy every hypothesis of the ORIGINAL statement and violate its conclusion? Verdict PASS means the counterexample is valid.'
      : 'Referee this candidate proof of the ORIGINAL statement. Find every error.');
    ctx.add('dependencies', { text: `Candidate ${row.id} (artifact hash ${row.artifact_hash}):\n${JSON.stringify({ lemmas: c.lemmas, proofSteps: c.proofSteps, assumptions: c.assumptions, counterexample: c.counterexample, unresolvedObligations: c.unresolvedObligations, proofLatex: c.proofLatex }, null, 1)}`, source: String(row.id), untrusted: true });
    if (existsSync(evidencePath)) ctx.add('dependencies', { text: `Sandboxed computation results (exact, but only evidence for the computed cases):\n${readFileSync(evidencePath, 'utf8').slice(0, 6000)}`, source: 'experiments' });
    // D-011: the adversarial referee is the correctness gate — a re-raised objection keeps blocking, so no
    // resolved-issue dedup here (it applies to final review only).
    const { value: raw, result } = await this.callModel(id, 'ADVERSARIAL_REVIEW', this.slot(id, 'reviewer'), SYSTEM.reviewer!, ctx, ReviewOutput, signal, { freshSession: true, objective: { target: `Candidate ${row.id}`, criterion: 'Check whether the submitted evidence establishes the frozen statement and name any blocking gap' } });
    const ruled = applyReviewRules(raw, { resolved: [], mechanicalVerified: false, sim: Retriever.similarity });
    // Phase 4a semantic firewall: the research graph must agree before a PROVED candidate is accepted (closes S-8).
    const fw = c.verdictOnStatement === 'PROVED' ? candidateGateIssues(this.graph(id), String(row.id)) : [];
    if (fw.length) {
      ruled.issues.push(...fw); ruled.adjustments.push(`semantic firewall: ${fw.map((i) => `${i.category} at ${i.location}`).join('; ')}`);
      if (ruled.verdict === 'PASS') ruled.verdict = 'REVISE';
      this.event(id, 'firewall.blocked', { candidate: row.id, issues: fw.map((i) => ({ category: i.category, location: i.location, description: i.description })) });
    }
    const verdict = ruled.verdict;
    const value = { ...raw, issues: ruled.issues.filter((i) => !i.duplicateOf) };
    const reviewId = this.saveReview(id, 'adversarial', this.slot(id, 'reviewer'), result, 'candidate', String(row.id), String(row.artifact_hash), verdict, raw, ruled.issues, ruled.adjustments);
    const graph = new ProofGraph(this.store, id);

    if (c.verdictOnStatement === 'DISPROVED') {
      if (verdict === 'PASS') {
        const ce = graph.addNode({ kind: 'COUNTEREXAMPLE', label: 'Counterexample', statement: c.counterexample ?? '', status: 'VERIFIED', branchId: w.branchId, payload: { candidate: row.id, review: reviewId, computation: 'COUNTEREXAMPLE_CONFIRMED' } });
        graph.refute(w.mainNodeId, ce);
        this.graph(id).refuted(String(row.id), c.counterexample ?? '', reviewId);
        this.store.run('UPDATE branches SET status = ? WHERE id = ?', 'REFUTED', w.branchId);
        return 'REFUTED';
      }
      this.store.addFailure({ researchId: id, branchId: w.branchId, kind: 'counterexample', description: `claimed counterexample: ${c.counterexample}`, reason: `referee: ${value.summary}`, verificationStatus: 'REFUTED' });
      return 'PROOF_REPAIR';
    }

    if (verdict === 'PASS') {
      for (const n of graph.nodes(w.branchId)) if (n.kind === 'LEMMA' || n.kind === 'PROOF_STEP' || n.kind === 'THEOREM') if (n.status !== 'VERIFIED' && n.status !== 'SUPERSEDED') graph.setStatus(n.id, 'VERIFYING', { reviewedBy: reviewId });
      this.store.run('UPDATE candidates SET status = ? WHERE id = ?', 'REVIEW_PASSED', row.id);
      this.graph(id).reviewPassed(String(row.id), reviewId);
      this.recordOutcome(id, String(row.slot), row.parent_candidate ? 'PROOF_REPAIR' : 'PARALLEL_PROVING', 'verified', reviewId);
      w.stagnation = 0; this.store.saveWorking(id, w); // substantive progress
      const wantLean = cfg.mode === 'strict-formal' || (!!w.formal?.aligned);
      return wantLean ? 'FORMAL_VERIFICATION' : 'MANUSCRIPT_GENERATION';
    }
    // REVISE / REJECT / INCONCLUSIVE → failure memory + dependency invalidation + targeted repair.
    for (const issue of value.issues.filter((i) => i.severity !== 'MINOR')) {
      this.store.addFailure({ researchId: id, branchId: w.branchId, kind: issue.category === 'counterexample' ? 'counterexample' : 'step', description: `${issue.location}: ${issue.description}`, reason: issue.evidence || issue.description, verificationStatus: 'MODEL_CLAIMED', retryConditions: issue.requiredRepair, related: [String(row.id), reviewId] });
      const node = graph.nodes(w.branchId).find((n) => n.label === issue.location || JSON.parse(n.payload_json).localId === issue.location);
      if (node) { graph.setStatus(node.id, 'ERROR', { issue: issue.id, review: reviewId }); graph.invalidateDependents(node.id); }
    }
    this.store.run('UPDATE candidates SET status = ? WHERE id = ?', `REVIEW_${verdict}`, row.id);
    this.graph(id).reviewFailed(String(row.id), reviewId, value.issues.filter((i) => i.severity !== 'MINOR'));
    this.recordOutcome(id, String(row.slot), row.parent_candidate ? 'PROOF_REPAIR' : 'PARALLEL_PROVING', 'rejected', reviewId);
    const sig = sha256(value.issues.filter((i) => i.severity !== 'MINOR').map((i) => `${i.location}|${i.category}`).sort().join(','));
    if (sig === w.lastIssueSignature) w.stagnation += 1; else w.stagnation = Math.max(0, w.stagnation - 1);
    w.lastIssueSignature = sig; this.store.saveWorking(id, w);
    return 'PROOF_REPAIR';
  }

  private async repair(id: string, signal: AbortSignal): Promise<ResearchState> {
    if (this.config(id).searchPolicy === 'best-first') { const next = this.scheduleAfterFailure(id); if (next) return next; }
    const w = this.working(id); const cfg = this.config(id);
    if (w.repairAttempts >= cfg.budget.maxRepairAttempts) {
      this.event(id, 'repair.exhausted', { attempts: w.repairAttempts });
      return 'PARTIAL_RESULT';
    }
    if (cfg.solverStrategy === 'escalate' && (w.repairsThisSolver ?? 0) >= cfg.budget.escalateAfterRepairs && this.escalateSolver(id, `candidate still failing after ${w.repairsThisSolver} repairs`)) {
      const fresh = this.working(id);
      this.store.run('UPDATE candidates SET status = ? WHERE id = ?', 'ABANDONED_ESCALATED', fresh.selectedCandidate);
      fresh.roundOpen = false; this.store.saveWorking(id, fresh);
      return 'PARALLEL_PROVING';
    }
    if ((w.repairsWithoutProgress ?? 0) >= 3) {
      throw new BudgetStop('STAGNATED', 'Three full-proof repairs without verified progress. Check the unresolved obligations and supply a specific lemma, runnable certificate, or Lean proof before continuing.');
    }
    const row = this.store.get<Row>('SELECT * FROM candidates WHERE id = ?', w.selectedCandidate)!;
    const prev = CandidateOutput.parse(JSON.parse(String(row.json)));
    const blocking = this.store.get<Row>(`SELECT i.* FROM issues i JOIN reviews v ON v.id = i.review_id
      WHERE i.research_id = ? AND i.status = 'OPEN' AND i.severity <> 'MINOR'
        AND ((v.kind = 'adversarial' AND v.artifact_id = ?) OR (v.kind = 'final' AND v.artifact_hash = ?))
      ORDER BY v.created_at DESC, CASE i.severity WHEN 'CRITICAL' THEN 0 ELSE 1 END, i.rowid ASC LIMIT 1`, id, row.id, w.manuscript?.hash ?? '');
    const target = blocking ? `${blocking.location}: ${blocking.description}` : prev.unresolvedObligations[0] ?? w.lastLeanErrors.at(-1);
    if (!target) throw new BudgetStop('STAGNATED', 'No specific blocking obligation is recorded for this candidate. Replan around a named subgoal before continuing.');
    const criterion = blocking
      ? String(blocking.required_repair || blocking.description)
      : 'Discharge this obligation with a derivation, runnable check, or accepted Lean code.';
    const objective = { target, criterion };
    const ctx = this.baseContext(id, [
      `Repair only the selected obligation in candidate ${row.id}. Preserve the other steps and unresolved obligations in the returned candidate.`,
      'Attempt a concrete derivation, a runnable check with explicit coverage, or a counterexample. Show the actual work.',
      'If the attempt fails, return NO_PROGRESS and record the method, the exact point it failed, and what would unblock it in approachesTried and knownLimitations.',
      'For a counterexample, include a SymPy check printing COUNTEREXAMPLE_CONFIRMED.',
    ].join('\n'));
    ctx.add('dependencies', { text: `Current candidate:\n${String(row.json).slice(0, 30_000)}`, source: String(row.id), untrusted: true });
    ctx.add('issues', { text: `Target: ${target}\nEvidence: ${blocking?.evidence ?? ''}\nRequired repair: ${criterion}`, source: String(blocking?.id ?? row.id), untrusted: true });
    this.addKnowledgeAndFailures(id, ctx, target);
    const repairer = this.slotOrNull(id, 'repairer') ?? this.slotsFor(id, 'solver')[0]!;
    const { value, result } = await this.callModel(id, 'PROOF_REPAIR', repairer, SYSTEM.repairer!, ctx, CandidateOutput, signal, { objective });
    w.repairAttempts += 1;
    w.repairsWithoutProgress = (w.repairsWithoutProgress ?? 0) + 1;
    w.repairsThisSolver = (w.repairsThisSolver ?? 0) + 1;
    this.store.saveWorking(id, w);
    const proofContent = ({ approachesTried, knownLimitations, ...content }: CandidateOutput) => canonicalJson(content);
    const unchanged = proofContent(prev) === proofContent(value);
    if (unchanged || value.verdictOnStatement === 'NO_PROGRESS') {
      const failed = value.approachesTried.filter((attempt) => attempt.failed).at(-1);
      const reason = failed?.outcome || value.knownLimitations[0] || 'No new proof or evidence was returned.';
      this.store.addFailure({ researchId: id, branchId: w.branchId, kind: 'approach', description: `${target}: ${failed?.approach ?? 'targeted repair'}`, reason, verificationStatus: 'MODEL_CLAIMED', related: [String(row.id)] });
      this.event(id, 'repair.attempt', { ...objective, candidate: row.id, outcome: 'blocked', reason, tokens: result.tokens });
      throw new BudgetStop('STAGNATED', `Repair stopped at ${target.slice(0, 250)}. Review was skipped because the attempt produced no new evidence.`);
    }
    const cid = this.saveCandidate(id, repairer, value, result, String(row.id));
    this.event(id, 'repair.attempt', { ...objective, candidate: cid, outcome: 'submitted-for-check', tokens: result.tokens });
    // A new candidate gets a fresh formalization budget.
    w.selectedCandidate = cid; w.formalAttempts = 0; w.lastLeanErrors = []; w.manuscriptRevisions = 0; this.store.saveWorking(id, w);
    return value.computationsRequested.length || value.verdictOnStatement === 'DISPROVED' ? 'COUNTEREXAMPLE_SEARCH' : 'ADVERSARIAL_REVIEW';
  }

  private async formalVerification(id: string, signal: AbortSignal): Promise<ResearchState> {
    const w = this.working(id); const cfg = this.config(id);
    if (!w.formal?.aligned) {
      if (cfg.mode === 'strict-formal') throw new NodeBlocked('handoff', 'Strict Formal Mode requires an aligned, locked Lean statement', { remedy: 'Confirm the formal statement in Verification Center.' });
      return 'MANUSCRIPT_GENERATION';
    }
    w.formalAttempts += 1; this.store.saveWorking(id, w);
    const row = this.store.get<Row>('SELECT * FROM candidates WHERE id = ?', w.selectedCandidate)!;
    const mathlib = mathlibStatus();
    const ctx = this.baseContext(id, `Write a complete Lean 4 file proving EXACTLY this locked statement (copy it verbatim, then \`:=\` and the proof):\n\n\`\`\`lean\n${w.formal.statement}\n\`\`\`\n\nFollow the reviewed natural-language proof below where useful.\n${mathlib.ready ? `Mathlib ${MATHLIB.tag} is available: you may \`import Mathlib\` (or specific Mathlib modules) and must then set usesMathlib to true.` : 'Mathlib is NOT available: use the Lean 4 core library and Std only.'}`);
    ctx.add('dependencies', { text: String(row.json).slice(0, 20_000), source: String(row.id), untrusted: true });
    if (w.lastLeanErrors.length) ctx.add('issues', `Previous Lean attempt failed (structured summary):\n${w.lastLeanErrors.slice(-1)[0]!.slice(0, 6000)}`);
    const { value } = await this.callModel(id, 'FORMAL_VERIFICATION', this.slot(id, 'formalizer'), SYSTEM.formalizer!, ctx, FormalizationOutput, signal, { salt: String(w.formalAttempts), objective: { target: w.formal.statement, criterion: 'Compile against the locked statement and pass Lean kernel and axiom checks' } });
    this.bumpTool(id);
    const projectDir = join(this.research(id).workspace, 'formalization', `attempt-${w.formalAttempts}`);
    const allowMathlib = w.formal.usesMathlib || value.usesMathlib;
    const leanOpts = { trustedAxioms: cfg.trustedAxioms, allowMathlib, mathlib, signal };
    let report = await this.tool(id, 'LEAN_VERIFY', { fileHash: sha256(value.leanProof), statementHash: sha256(w.formal!.statement) }, () => verifyLean(projectDir, value.leanProof, w.formal!.statement, leanOpts), { versions: (x) => ({ lean: x.leanVersion, toolchain: x.toolchain, mathlib: x.mathlib ?? null }), output: ({ durationMs: _d, verifiedAt: _v, ...rest }) => rest, ok: (x) => x.ok, evidence: 'formal' });
    let source = value.leanProof;
    mkdirSync(projectDir, { recursive: true }); // verifyLean returns before creating it when the guard or the toolchain check fails
    // A compile failure first gets the automatic tactics (no model call); only then is the model asked again.
    let automationNote = '';
    if (!report.ok && report.stage === 'compile') {
      this.bumpTool(id);
      const auto = await this.tool(id, 'LEAN_AUTOMATION', { fileHash: sha256(value.leanProof) }, () => tryLeanAutomation(projectDir, value.leanProof, w.formal!.statement, leanOpts), { versions: (x) => (x.ok ? { lean: x.report.leanVersion, toolchain: x.report.toolchain } : null), output: (x) => ({ ok: x.ok, attempts: x.attempts.map((a) => ({ tactic: a.tactic, outcome: a.outcome })), proofHash: x.ok ? sha256(x.proof) : null }), ok: (x) => x.ok, evidence: 'formal' });
      this.event(id, 'lean.automation', { attempt: w.formalAttempts, ok: auto.ok, attempts: auto.attempts.map((a) => ({ tactic: a.tactic, outcome: a.outcome })) });
      writeFileSync(join(projectDir, 'automation.json'), JSON.stringify(auto, null, 2));
      if (auto.ok) { report = auto.report; source = auto.proof; } else automationNote = automationSummary(auto.attempts);
    }
    writeFileSync(join(projectDir, 'formal-verification.json'), JSON.stringify(report, null, 2));
    this.event(id, 'lean.result', { attempt: w.formalAttempts, ok: report.ok, stage: report.stage, axioms: report.axioms, guard: report.guardIssues, mathlib: report.mathlib ?? null });
    if (report.ok || ['compile', 'axioms', 'guard', 'statement-lock'].includes(report.stage)) this.recordOutcome(id, this.slot(id, 'formalizer').slot, 'FORMAL_VERIFICATION', report.ok ? 'verified' : 'rejected', `lean:${report.fileHash}`); // a missing toolchain is not the model's fault
    const graph = new ProofGraph(this.store, id);
    if (report.ok) {
      const vr = graph.addNode({ kind: 'VERIFICATION_RESULT', label: `Lean ${report.leanVersion.split(',')[0]}`, statement: w.formal.statement, status: 'VERIFIED', branchId: w.branchId, payload: { fileHash: report.fileHash, axioms: report.axioms, projectDir } });
      graph.addEdge(w.mainNodeId, vr, 'VERIFIED_BY');
      graph.setStatus(w.mainNodeId, 'VERIFIED', { lean: projectDir });
      this.graph(id).formalVerified(report, projectDir);
      writeFileSync(join(projectDir, 'verification-certificate.json'), JSON.stringify(verificationCertificate(this.research(id), w, report, cfg.trustedAxioms), null, 2));
      w.formal.verified = true; w.formal.report = { ...report, projectDir, source };
      w.verifiedLemmas += 1; w.stagnation = 0; w.repairsWithoutProgress = 0;
      this.store.addKnowledge({ scope: 'project', researchId: id, kind: 'formal', title: this.research(id).title, content: w.formal.statement, status: 'VERIFIED', source: 'lean-kernel', provenance: { fileHash: report.fileHash, axioms: report.axioms, toolchain: report.toolchain, mathlib: report.mathlib ?? null } });
      this.store.saveWorking(id, w);
      return 'MANUSCRIPT_GENERATION';
    }
    if (report.stage === 'toolchain') {
      // Missing Lean/Mathlib is an installation problem: do not spend more model calls on it.
      w.lastLeanErrors.push(`toolchain: ${report.compileOutput}`); w.formalAttempts -= 1; this.store.saveWorking(id, w);
      if (cfg.mode === 'strict-formal') throw new NodeBlocked('blocked', `Lean check unavailable: ${report.compileOutput.slice(0, 300)}`, { remedy: allowMathlib ? 'Run `npm run mathlab -- lean setup-mathlib`, then resume.' : 'Install Lean with elan (https://lean-lang.org/install/), then resume.' });
      return 'MANUSCRIPT_GENERATION'; // exploratory: the manuscript is labelled UNFORMALIZED
    }
    const err = `${report.stage}: ${summarizeLeanFailure(report, source)}${automationNote ? `\n${automationNote}` : ''}`;
    if (w.lastLeanErrors.slice(-2).some((e) => e.slice(0, 300) === err.slice(0, 300))) { w.stagnation += 1; this.event(id, 'stagnation.signal', { reason: 'same Lean error repeated' }); }
    w.lastLeanErrors.push(err); this.store.saveWorking(id, w);
    if (w.formalAttempts < 3) return 'FORMAL_VERIFICATION';
    if (cfg.mode === 'strict-formal') return 'PARTIAL_RESULT';
    return 'MANUSCRIPT_GENERATION'; // exploratory: proceed, manuscript is labelled UNFORMALIZED
  }

  private async manuscript(id: string, signal: AbortSignal): Promise<ResearchState> {
    const w = this.working(id); const r = this.research(id);
    const row = this.store.get<Row>('SELECT * FROM candidates WHERE id = ?', w.selectedCandidate)!;
    if ((JSON.parse(String(row.json)) as z.infer<typeof CandidateOutput>).verdictOnStatement === 'PROVED') {
      const gate = originalSolvedGate(this.graph(id));
      // Evaluation-only ablation without adversarial review: nothing can establish the route, so the gate is recorded as
      // skipped (ablations are honoured only under MATHLAB_EVAL=1 and cannot be used by a normal research).
      if (!gate.ok && !this.ablations(id).adversarialReview) this.event(id, 'firewall.final_gate_skipped', { reason: gate.reason, ablation: 'adversarialReview' });
      else if (!gate.ok) { this.event(id, 'firewall.final_gate', { candidate: row.id, reason: gate.reason }); throw new NodeBlocked('blocked', `Semantic firewall: ${gate.reason}`, { remedy: 'Inspect the research graph (Verification Center); repair the proof or record the result as partial.' }); }
    }
    const ctx = this.baseContext(id, 'Write the paper body for the reviewed result. State the verification status exactly as given. Do not add results that are not in the candidate.');
    ctx.add('dependencies', { text: String(row.json).slice(0, 20_000), source: String(row.id), untrusted: true });
    ctx.add('verified', `Formal verification: ${w.formal?.verified ? `PASSED (Lean, statement hash ${w.formal.hash.slice(0, 12)})` : 'NOT COMPLETED — the result is UNFORMALIZED'}`);
    const prevFinal = this.store.all<Row>("SELECT i.* FROM issues i JOIN reviews v ON v.id = i.review_id WHERE i.research_id = ? AND v.kind = 'final' AND i.status = 'OPEN'", id);
    for (const i of prevFinal) ctx.add('issues', `[${i.id}] ${i.severity} at ${i.location}: ${i.description} → ${i.required_repair}`);
    if ((w.manuscript?.citationProblems ?? 0) > 0 && w.manuscript?.dir && existsSync(join(w.manuscript.dir, 'citations.json'))) {
      try {
        const prevCites = JSON.parse(readFileSync(join(w.manuscript.dir, 'citations.json'), 'utf8')) as Array<{ key?: string; title?: string; status?: string; detail?: string }>;
        const bad = prevCites.filter((c) => c.status !== 'VERIFIED');
        if (bad.length) {
          ctx.add('issues', `Previous manuscript failed automatic citation verification on: ${bad.map((c) => `${c.key} "${c.title ?? ''}" [${c.status}: ${c.detail ?? ''}]`).join('; ')}. Either add a verified DOI/arXiv ID from the literature context, or REMOVE these unverified entries from references.bib (and do not \\cite{} them; mention them informally in prose if needed).`);
        }
      } catch { /* ignore */ }
    }
    if (w.novelty?.reclassification && w.novelty.reclassification !== 'NONE') ctx.add('issues', `Novelty audit found the main result is known. Reframe the paper as: ${w.novelty.reclassification}. Do not claim originality.`);
    for (const h of this.retriever.literatureForContext(`${r.title} ${r.statement}`, id, 12)) ctx.add('literature', { text: `${h.title} [${h.status}] ${h.text.slice(0, 600)}`, source: h.id, untrusted: true });
    ctx.add('task', 'Output rules: latexBody is the body only (no preamble, no \\usepackage, no comments about the preamble); it MUST contain the theorem in a theorem environment and its complete proof in a proof environment. Put all mathematics inside $...$ (also in the title and abstract). The engine adds the verification box, a Lean appendix and the AI-usage disclosure itself — do not describe them.');
    const prevVersion = w.manuscript?.version ?? 0; let version = prevVersion;
    let m: Awaited<ReturnType<typeof writeManuscript>> | undefined; let citations: Awaited<ReturnType<typeof verifyCitations>> = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      const { value } = await this.callModel(id, 'MANUSCRIPT_GENERATION', this.slot(id, 'writer'), SYSTEM.writer!, ctx, ManuscriptOutput, signal, { salt: `${prevVersion}-${attempt}` });
      const problems = manuscriptProblems(value.latexBody);
      if (problems.length) { this.event(id, 'manuscript.rejected', { problems }); ctx.add('issues', `Your previous manuscript was rejected by the structural gate: ${problems.join('; ')}.`); continue; }
      citations = await this.tool(id, 'CITATION_CHECK', { bibtexHash: sha256(value.bibtex) }, () => (this.opts.verifyCitations ?? verifyCitations)(value.bibtex, signal)).catch((e) => [{ key: '*', status: 'ERROR' as const, detail: (e as Error).message }]);
      const tex = renderManuscriptTex(this, id, value, citations);
      const mech = this.mechanicsInput(id, tex);
      const generated = generatedSectionProblems(mech);
      if (generated.length) { this.event(id, 'mechanical.check_failed', { stage: 'manuscript', problems: generated }); throw new MechanicalCheckError(generated); }
      const quoted = quotedStatementProblems(mech);
      if (quoted.length) { this.event(id, 'manuscript.rejected', { problems: quoted }); ctx.add('issues', `Your previous manuscript was rejected by the mechanical statement check (Lean code quoted in the paper must match the Lean file verbatim; quote it exactly or not at all): ${quoted.join('; ')}.`); continue; }
      version += 1;
      m = await this.tool(id, 'MANUSCRIPT_BUILD', { version, texHash: sha256(tex) }, () => writeManuscript(this, id, version, value, citations, tex), { output: (x) => ({ hash: x.hash, pdf: x.pdf, pdfAttempted: x.pdfAttempted, infraFailure: x.infraFailure ?? false }), ok: (x) => x.pdf || !x.pdfAttempted });
      if (m.pdf || !m.pdfAttempted) break;
      if (m.infraFailure) { this.event(id, 'manuscript.pdf_infra_failure', { version, log: m.log.slice(-800) }); break; }
      this.event(id, 'manuscript.compile_failed', { version, log: m.log.slice(-1500) });
      ctx.add('issues', `Manuscript v${version} did not compile with LaTeX. Fix these errors:\n${m.log.slice(-1500)}`);
    }
    if (!m) throw new Error('writer did not produce a structurally valid manuscript after 3 attempts');
    for (const i of prevFinal) this.store.run("UPDATE issues SET status = 'ADDRESSED', resolved_by = ? WHERE id = ?", `manuscript-v${version}`, i.id);
    w.manuscript = { version, hash: m.hash, dir: m.dir, citationProblems: citations.filter((c) => c.status !== 'VERIFIED').length, pdf: m.pdf };
    this.store.saveWorking(id, w);
    this.event(id, 'manuscript.frozen', { version, hash: m.hash, pdf: m.pdf, citations: citations.map((c) => ({ key: c.key, status: c.status })) });
    return 'FINAL_REVIEW';
  }

  private async finalReview(id: string, signal: AbortSignal): Promise<ResearchState> {
    const w = this.working(id); const cfg = this.config(id); const r = this.research(id);
    const m = w.manuscript!;
    const tex = readFileSync(join(m.dir, 'paper.tex'), 'utf8');
    if (sha256(tex) !== m.hash) throw new Error('frozen manuscript changed on disk — refusing to review a different artefact');
    if (!m.pdf && !existsSync(join(m.dir, 'paper.pdf'))) {
      const c = await this.tool(id, 'LATEX_COMPILE', { hash: m.hash }, () => compilePdf(m.dir), { output: (x) => ({ pdf: x.pdf }), ok: (x) => !!x.pdf }); // same .tex, same hash
      if (c.pdf) { m.pdf = true; w.manuscript = m; this.store.saveWorking(id, w); this.event(id, 'manuscript.pdf_rebuilt', { version: m.version, hash: m.hash }); }
    }
    // Mechanical gate: no reviewer is called on a manuscript whose generated sections or quoted Lean statements do not match the Lean run.
    const mechProblems = checkManuscriptMechanics(this.mechanicsInput(id, tex));
    if (mechProblems.length) { this.event(id, 'mechanical.check_failed', { stage: 'final-review', manuscriptHash: m.hash, problems: mechProblems }); throw new MechanicalCheckError(mechProblems); }
    this.event(id, 'mechanical.check_passed', { manuscriptHash: m.hash, leanVerified: !!w.formal?.verified });
    const resolved = this.resolvedIssues(id, 'final');
    const policy = cfg.finalReviewers; // undefined → original strict triple rule
    const configured = this.slotsFor(id, 'final-reviewer');
    if (policy) {
      const missing = policy.filter((p) => !configured.some((s) => s.slot === p));
      if (missing.length) throw new NodeBlocked('blocked', `final-review policy names slot(s) not in the roster: ${missing.join(', ')}`, { remedy: 'Add the slot(s) to the roster or change the final-review setting, then resume.' });
    }
    const slots = (policy ? configured.filter((s) => policy.includes(s.slot)) : configured).slice(0, policy ? policy.length : cfg.budget.maxParallelReviewers);
    const results = await Promise.allSettled(slots.map((s) => {
      // Isolated context: manuscript + statements only. No other reviewer's verdict, no authorship, no confidence.
      const ctx = new ContextBuilder(cfg.budget.maxContextTokens)
        .add('statement', r.statement)
        .add('task', `Referee the frozen manuscript with SHA-256 ${m.hash}. Report every issue with its exact location.\n${MECHANICAL_REVIEW_RULE}${/originality claim withdrawn/i.test(tex) ? '\nThe manuscript is a known-result note. Flag any new or original research claim that contradicts the disclosure.' : ''}`)
        .add('dependencies', { text: tex, source: `manuscript-v${m.version}`, untrusted: true });
      if (w.formal) ctx.add('dependencies', { text: `Lean statement (${w.formal.verified ? 'kernel-checked' : 'NOT verified'}):\n${w.formal.statement}`, source: 'formal-statement' });
      this.addResolvedIssues(ctx, resolved);
      return this.callModel(id, 'FINAL_REVIEW', s, SYSTEM['final-reviewer']!, ctx, ReviewOutput, signal, { freshSession: true, salt: m.hash });
    }));
    const blocked: NodeBlocked[] = []; const verdicts: Array<{ slot: string; verdict: string; issues: z.infer<typeof ReviewOutput>['issues'] }> = [];
    results.forEach((res, i) => {
      const s = slots[i]!;
      if (res.status === 'fulfilled') {
        const ruled = applyReviewRules(res.value.value, { resolved, mechanicalVerified: true, sim: Retriever.similarity });
        const v = ruled.verdict;
        // Same manuscript hash for every review is enforced by recording the hash we sent.
        const exists = this.store.get<Row>("SELECT id FROM reviews WHERE research_id = ? AND kind = 'final' AND slot = ? AND artifact_hash = ?", id, s.slot, m.hash);
        if (!exists) this.saveReview(id, 'final', s, res.value.result, 'manuscript', `v${m.version}`, m.hash, v, res.value.value, ruled.issues, ruled.adjustments);
        verdicts.push({ slot: s.slot, verdict: v, issues: ruled.issues.filter((i) => !i.duplicateOf) });
      } else if (res.reason instanceof NodeBlocked) blocked.push(res.reason);
      else throw res.reason;
    });
    if (blocked.length) throw new NodeBlocked(blocked.some((b) => b.kind === 'blocked') ? 'blocked' : 'handoff', `Final review incomplete: ${blocked.map((b) => b.message).join(' | ')}`, { handoffs: blocked.flatMap((b) => b.extra.handoffs ?? []), remedy: 'A missing reviewer is never treated as PASS. Import the handoff answer(s) or restore the provider, then resume.' });
    writeFileSync(join(r.workspace, 'reviews', `final-v${m.version}.json`), JSON.stringify({ manuscriptHash: m.hash, verdicts }, null, 2));
    // No majority vote under either policy: every required reviewer must PASS on this hash.
    const allPass = policy ? verdicts.length === policy.length && verdicts.every((v) => v.verdict === 'PASS') : verdicts.length === 3 && verdicts.every((v) => v.verdict === 'PASS');
    const formalOk = cfg.mode !== 'strict-formal' || !!w.formal?.verified;
    const citationsOk = m.citationProblems === 0;
    this.event(id, 'final.decision', { allPass, passedPolicy: allPass, policy: policy ?? 'triple', formalOk, citationsOk, verdicts: verdicts.map((v) => `${v.slot}:${v.verdict}`), reviewers: verdicts.length });
    if (allPass && formalOk && citationsOk) return 'NOVELTY_AUDIT';
    if (!policy && verdicts.length < 3 && verdicts.every((v) => v.verdict === 'PASS') && formalOk && citationsOk) {
      // Fewer than three reviewers (user skipped one): never a strict pass; continue but record it.
      this.event(id, 'final.degraded', { reviewers: verdicts.length, note: 'strict triple-review condition NOT met' });
      return 'NOVELTY_AUDIT';
    }
    const mathIssue = verdicts.some((v) => v.issues.some((i) => i.severity !== 'MINOR' && i.category !== 'exposition' && i.category !== 'unverifiable-citation'));
    const finalRounds = this.store.get<{ n: number }>("SELECT count(DISTINCT artifact_hash) AS n FROM reviews WHERE research_id = ? AND kind = 'final'", id)!.n;
    // Prevent runaway manuscript <-> final-review quota burn when all referees already PASSED and only citation verification failed.
    if (allPass && formalOk && !citationsOk && finalRounds >= 2) {
      this.event(id, 'final.citations_waived', { finalRounds, citationProblems: m.citationProblems, note: 'all referees passed; proceeding after citation retry to prevent quota loop' });
      return 'NOVELTY_AUDIT';
    }
    const maxFinalRounds = Math.min(cfg.budget.maxRepairAttempts + 2, 3);
    if (finalRounds >= maxFinalRounds) { this.event(id, 'final.rounds_exhausted', { finalRounds, maxFinalRounds }); return 'PARTIAL_RESULT'; }
    // The proof itself already passed adversarial review (and Lean, if run): first treat final-review
    // findings as manuscript defects; only if they persist after two revisions reopen the proof.
    const proofAccepted = !!w.formal?.verified || this.store.get<Row>('SELECT status FROM candidates WHERE id = ?', w.selectedCandidate)?.status === 'REVIEW_PASSED';
    if (mathIssue && proofAccepted && (w.manuscriptRevisions ?? 0) < 2) { w.manuscriptRevisions = (w.manuscriptRevisions ?? 0) + 1; this.store.saveWorking(id, w); return 'MANUSCRIPT_GENERATION'; }
    return mathIssue ? 'PROOF_REPAIR' : 'MANUSCRIPT_GENERATION';
  }

  private async noveltyAudit(id: string, signal: AbortSignal): Promise<ResearchState> {
    const w = this.working(id); const r = this.research(id); const cfg = this.config(id);
    const queries = [r.title, ...(w.plan?.searchQueries ?? []).slice(0, 2)];
    const key = this.idemKey(id, 'NOVELTY_DB', canonicalJson(queries));
    let report = this.cachedOutput<Awaited<ReturnType<typeof searchAll>>>(key);
    if (!report) { report = await this.tool(id, 'NOVELTY_DB', { queries }, () => (this.opts.search ?? searchAll)(queries, { perSource: 6, signal })); this.recordToolRun(id, 'NOVELTY_DB', key, report); for (const rec of report.records) this.store.addLiterature(id, rec, rec); }
    const tex = readFileSync(join(w.manuscript!.dir, 'paper.tex'), 'utf8');
    const ctx = new ContextBuilder(cfg.budget.maxContextTokens)
      .add('statement', r.statement)
      .add('task', 'Audit the novelty of each main claim of this manuscript against the literature below and your knowledge.')
      .add('dependencies', { text: tex.slice(0, 40_000), source: `manuscript-v${w.manuscript!.version}`, untrusted: true });
    for (const rec of report.records.slice(0, 25)) ctx.add('literature', { text: `${rec.title} (${rec.doi ?? rec.arxivId ?? rec.paperId}; ${rec.publicationDate ?? 'n.d.'})\n${(rec.abstract ?? '').slice(0, 700)}`, source: rec.paperId, untrusted: true });
    const slot = this.slotOrNull(id, 'novelty');
    if (!slot || w.skippedSlots[slot.slot]) throw new NodeBlocked('handoff', 'No novelty auditor is configured', { remedy: 'Configure the novelty slot (Muse handoff by default).' });
    const { value, result } = await this.callModel(id, 'NOVELTY_AUDIT', slot, SYSTEM.novelty!, ctx, NoveltyOutput, signal, { salt: w.manuscript!.hash });
    const out = { ...value, databaseSearch: report.databases, provenance: result.provenance, reportedModel: result.reportedModel, manuscriptHash: w.manuscript!.hash, disclaimer: 'A novelty audit can only report what its searches covered; it cannot prove that no one has obtained the result before.' };
    writeFileSync(join(r.workspace, 'novelty', 'novelty-report.json'), JSON.stringify(out, null, 2));
    const known = value.theorems.some((t) => t.classification === 'KNOWN' || t.classification === 'IMPLIED_BY_KNOWN_RESULT');
    w.novelty = { classes: value.theorems.map((t) => `${t.claimId}:${t.classification}`), reclassification: known ? (value.suggestedReclassification === 'NONE' ? 'REPLICATION_STUDY' : value.suggestedReclassification) : 'NONE' };
    this.store.saveWorking(id, w);
    if (known && !/originality claim withdrawn/i.test(tex) && w.novelty.reclassification !== 'NONE' && !tex.toLowerCase().includes(w.novelty.reclassification.replace(/_/g, ' ').toLowerCase())) {
      this.event(id, 'novelty.known', { reclassification: w.novelty.reclassification });
      return 'MANUSCRIPT_GENERATION'; // paper changes → final review runs again on the new hash
    }
    if (cfg.requireHumanApproval) {
      w.waiting = { kind: 'approval', detail: 'All configured checks finished. Review the package and approve or reject the export.' };
      this.store.saveWorking(id, w);
      return 'WAITING_FOR_HUMAN';
    }
    return 'READY_FOR_EXPORT';
  }

  // ─── Node execution ──────────────────────────────────────────────────────────
  private async callModel<T>(id: string, node: string, slot: AgentSlot, system: string, ctx: ContextBuilder, schema: z.ZodType<T>, signal: AbortSignal, opts: { freshSession?: boolean; lenient?: boolean; salt?: string; objective?: { target: string; criterion: string } } = {}): Promise<{ value: T; result: ExecuteResult }> {
    const cfg = this.config(id); const w = this.working(id);
    const built = ctx.build();
    this.store.maxCounter(id, 'contextTokensMax', built.tokens);
    const replayKey = `muse-replay:${id}:${slot.slot}`;
    const pinned = slot.provider === 'muse-email' ? this.store.get<{ v: string }>('SELECT v FROM meta WHERE k = ?', replayKey)?.v : undefined;
    const tag = `${node}-${slot.slot}`.replace(/[^a-zA-Z0-9_.-]/g, '_');
    const savedPath = pinned && pinned.slice(0, -13) === tag && /-[a-f0-9]{12}$/.test(pinned) ? join(this.research(id).workspace, 'handoff', `${pinned}.request.json`) : null;
    const saved = savedPath && existsSync(savedPath) ? JSON.parse(readFileSync(savedPath, 'utf8')) as { system: string; prompt: string } : null;
    if (saved) system = saved.system;
    const initialPrompt = saved?.prompt ?? built.prompt;
    const clearReplay = () => { if (pinned) this.store.run('DELETE FROM meta WHERE k = ? AND v = ?', replayKey, pinned); };
    const inputHash = sha256(`${system}\n${initialPrompt}`);
    const key = this.idemKey(id, `${node}:${slot.slot}`, `${inputHash}|${opts.salt ?? ''}|${w.round}`);
    const cached = this.store.get<Row>("SELECT * FROM node_runs WHERE idem_key = ? AND status = 'SUCCEEDED'", key);
    if (cached) { clearReplay(); this.event(id, 'node.replayed', { node, slot: slot.slot, key }, node); const o = JSON.parse(String(cached.output_json)); return { value: o.value as T, result: o.result as ExecuteResult }; }

    let provider;
    try { provider = await this.registry.assertSlotAllowed(slot, cfg.runMode); }
    catch (e) { throw new NodeBlocked('blocked', `${slot.slot}: ${(e as Error).message}`, { remedy: (e as ProviderError).extra?.remedy }); }
    const runId = newId('run');
    const existing = this.store.get<Row>('SELECT * FROM node_runs WHERE idem_key = ?', key);
    if (!existing) this.store.insert('node_runs', { id: runId, research_id: id, node, idem_key: key, status: 'RUNNING', attempt: 0, slot: slot.slot, provider: slot.provider, model: slot.model ?? null, effort: slot.effort ?? null, input_hash: inputHash, started_at: nowIso() });
    const rid = existing ? String(existing.id) : runId;
    const jsonSchema = z.toJSONSchema(schema as z.ZodType, { target: 'draft-7' }) as Record<string, unknown>;
    let prompt = initialPrompt; let lastErr = '';
    for (let attempt = 1; attempt <= 3; attempt++) {
      if ((this.store.counters(id).modelCalls ?? 0) >= cfg.budget.maxModelCalls) throw new BudgetStop('BUDGET_EXCEEDED', `model call budget (${cfg.budget.maxModelCalls}) reached`);
      this.store.incr(id, 'modelCalls', 1);
      // A retry may run on another subscription (the user switched the slot): the run row names the one actually used.
      this.store.run('UPDATE node_runs SET attempt = ?, status = ?, provider = ?, model = ?, effort = ? WHERE id = ?', attempt, 'RUNNING', slot.provider, slot.model ?? null, slot.effort ?? null, rid);
      this.event(id, 'node.started', { node, slot: slot.slot, provider: slot.provider, model: slot.model, effort: slot.effort, attempt, contextTokens: built.tokens, omitted: built.omitted.length, objective: opts.objective }, node);
      const aid = this.actions.begin({ researchId: id, kind: 'model', name: node, statementHash: this.research(id).statement_hash, executor: { slot: slot.slot, role: slot.role, provider: slot.provider }, model: slot.model ?? null, policyVersion: `${ENGINE_POLICY_VERSION}+system:${sha256(system).slice(0, 12)}`, contextHash: sha256(`${system}\n${prompt}`), idemKey: key, attempt, input: { tag: `${node}-${slot.slot}`, objective: opts.objective ?? null, effort: slot.effort ?? null, contextTokens: built.tokens, omitted: built.omitted.length } });
      try {
        const result = await provider.execute({
          system, prompt, jsonSchema, model: slot.model, effort: slot.effort, timeoutMs: 45 * 60_000, signal, researchId: id, tag: `${node}-${slot.slot}`,
          onEvent: (e) => {
            if (e.type === 'usage' && e.status) this.saveQuotaSnapshot(slot.provider, e.status as unknown as Record<string, unknown>);
            this.emit('agent', { researchId: id, node, slot: slot.slot, event: e });
          },
        });
        if (result.usage) this.saveQuotaSnapshot(slot.provider, result.usage as unknown as Record<string, unknown>);
        this.store.recordUsage({ researchId: id, provider: slot.provider, model: result.reportedModel ?? slot.model, slot: slot.slot, tokens: result.tokens, costUsd: result.costUsd, limitStatus: result.usage?.state, billing: slot.billing });
        const totalCost = this.store.incr(id, 'costUsd', result.costUsd);
        if (cfg.budget.maxApiCostUsd >= 0 && totalCost > cfg.budget.maxApiCostUsd && result.costUsd > 0) throw new BudgetStop('BUDGET_EXCEEDED', `API cost budget $${cfg.budget.maxApiCostUsd} exceeded`);
        let raw: unknown = result.json;
        if (raw === undefined) { try { raw = extractJson(result.text); } catch (e) { raw = undefined; lastErr = (e as Error).message; } }
        const parsed = raw === undefined ? { ok: false as const, error: lastErr } : parseWith(schema, raw);
        const resources = { tokens: result.tokens, costUsd: result.costUsd, durationMs: result.durationMs };
        if (!parsed.ok) {
          clearReplay();
          lastErr = parsed.error;
          this.actions.end(aid, { state: 'FAILED', output: { rawText: result.text.slice(0, 20_000) }, reportedModel: result.reportedModel ?? null, resources, failureKind: 'SCHEMA', failure: lastErr });
          this.event(id, 'node.invalid_output', { node, slot: slot.slot, attempt, error: lastErr }, node);
          if (['PARALLEL_PROVING', 'PROOF_REPAIR', 'LEMMA_PROVING', 'FORMAL_VERIFICATION'].includes(node)) this.recordOutcome(id, slot.slot, node as RoutingTask, 'invalid', aid);
          if (opts.lenient && raw && typeof raw === 'object') { /* fallthrough to retry */ }
          prompt = `${built.prompt}\n\n## FORMAT CORRECTION\nYour previous answer did not match the required JSON schema (${lastErr}). Answer again with one valid JSON object only.`;
          continue;
        }
        this.store.run('UPDATE node_runs SET status = ?, output_json = ?, finished_at = ?, tokens = ?, cost_usd = ?, session_id = ?, model = ?, duration_ms = ? WHERE id = ?', 'SUCCEEDED', JSON.stringify({ value: parsed.value, result: { ...result, text: result.text.slice(0, 2000) } }), nowIso(), result.tokens, result.costUsd, result.sessionId ?? null, result.reportedModel ?? slot.model ?? null, result.durationMs, rid);
        clearReplay();
        this.actions.end(aid, { state: 'SUCCEEDED', output: parsed.value, reportedModel: result.reportedModel ?? slot.model ?? null, resources, evidenceLevel: 'model-claim' });
        this.event(id, 'node.succeeded', { node, slot: slot.slot, reportedModel: result.reportedModel, tokens: result.tokens, durationMs: result.durationMs, provenance: result.provenance, sessionId: result.sessionId }, node);
        return { value: parsed.value, result };
      } catch (e) {
        const pe0 = e instanceof ProviderError ? e : null;
        this.actions.end(aid, { state: e instanceof BudgetStop ? 'BLOCKED' : pe0?.kind === 'CANCELLED' ? 'CANCELLED' : pe0 && ['USAGE_LIMIT', 'AUTH', 'POLICY', 'NOT_INSTALLED', 'CONFIG', 'HANDOFF_PENDING'].includes(pe0.kind) ? 'BLOCKED' : 'FAILED', failureKind: e instanceof BudgetStop ? e.state : pe0?.kind ?? 'UNKNOWN', failure: (e as Error).message });
        if (e instanceof BudgetStop) throw e;
        const pe = e instanceof ProviderError ? e : new ProviderError('UNKNOWN', (e as Error).message);
        this.store.run('UPDATE node_runs SET status = ?, error_class = ?, error = ?, finished_at = ? WHERE id = ?', 'FAILED', pe.kind, pe.message.slice(0, 2000), nowIso(), rid);
        this.event(id, 'node.failed', { node, slot: slot.slot, kind: pe.kind, error: pe.message.slice(0, 800), resetsAt: pe.extra.resetsAt, attempt }, node);
        if (pe.kind === 'CANCELLED') throw e;
        if (pe.kind === 'HANDOFF_PENDING') {
          const hp = provider as ManualHandoffProvider;
          const paths = hp.paths({ system, prompt, researchId: id, tag: `${node}-${slot.slot}` });
          throw new NodeBlocked('handoff', slot.provider === 'muse-email' ? pe.message : `${slot.slot}: waiting for manual handoff (${slot.provider})`, { handoffs: [{ slot: slot.slot, provider: slot.provider, handoffId: paths.id, promptPath: paths.prompt }], remedy: 'Run the prepared prompt in the official client and import the answer.' });
        }
        if (pe.kind === 'USAGE_LIMIT' || pe.kind === 'AUTH' || pe.kind === 'POLICY' || pe.kind === 'NOT_INSTALLED' || pe.kind === 'CONFIG') {
          if (pe.kind === 'USAGE_LIMIT') this.saveQuotaSnapshot(slot.provider, { state: 'limited', detail: pe.message.slice(0, 300), resetsAt: pe.extra.resetsAt, observedAt: nowIso() });
          throw new NodeBlocked('blocked', `${slot.slot} (${slot.provider}) ${pe.kind}: ${pe.message.slice(0, 400)}`, { remedy: pe.extra.remedy ?? (pe.kind === 'USAGE_LIMIT' ? `Wait until the plan resets${pe.extra.resetsAt ? ` (${pe.extra.resetsAt})` : ''} and resume. Paid API fallback is disabled.` : undefined), resetsAt: pe.extra.resetsAt });
        }
        if (!pe.retryable || attempt === 3) throw e;
        await new Promise((res) => setTimeout(res, 2000 * attempt));
      }
    }
    throw new Error(`${node}/${slot.slot}: model output never matched the schema: ${lastErr}`);
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────────
  transition(id: string, to: ResearchState, note?: string, resumeState?: ResearchState): void {
    const r = this.research(id);
    if (r.state === to) return;
    if (!canTransition(r.state, to, r.resume_state)) throw new Error(`illegal transition ${r.state} → ${to}`);
    const keepResume = to === 'PAUSED' || to === 'WAITING_FOR_HUMAN' ? (resumeState ?? r.state) : null;
    this.store.run('UPDATE research SET state = ?, resume_state = ?, status_note = ?, updated_at = ? WHERE id = ?', to, keepResume, note ?? null, nowIso(), id);
    this.event(id, 'state.transition', { from: r.state, to, note, resumeState: keepResume });
  }

  event(id: string, type: string, payload: unknown, node?: string): void {
    const seq = this.store.appendEvent(id, type, payload, node);
    this.emit('event', { researchId: id, seq, type, payload, node, ts: nowIso() });
  }

  /** Persist observed provider quota/rate-limit snapshots (5h & 7d windows) across server restarts. */
  saveQuotaSnapshot(providerId: string, snap: Record<string, unknown>): void {
    try {
      const key = `quota:${providerId}`;
      const prevRow = this.store.get<{ v: string }>('SELECT v FROM meta WHERE k = ?', key);
      const prev = prevRow ? (JSON.parse(prevRow.v) as Record<string, any>) : {};
      const mergedWindows = { ...(prev.windows ?? {}), ...((snap.windows as Record<string, unknown>) ?? {}) };
      const merged = { ...prev, ...snap, windows: mergedWindows, observedAt: snap.observedAt ?? nowIso() };
      this.store.run('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', key, JSON.stringify(merged));
    } catch { /* non-fatal */ }
  }

  private checkBudget(id: string): void {
    const cfg = this.config(id); const w = this.working(id);
    if (w.round > cfg.budget.maxRounds) throw new BudgetStop('BUDGET_EXCEEDED', `maximum research rounds (${cfg.budget.maxRounds}) reached`);
    if (Date.now() - Date.parse(w.startedAt) > cfg.budget.maxRuntimeMinutes * 60_000) throw new BudgetStop('BUDGET_EXCEEDED', `maximum runtime (${cfg.budget.maxRuntimeMinutes} min) reached`);
    if (w.toolExecutions > cfg.budget.maxToolExecutions) throw new BudgetStop('BUDGET_EXCEEDED', 'maximum tool executions reached');
    if (w.stagnation >= cfg.budget.stagnationThreshold) throw new BudgetStop('STAGNATED', `no substantive progress for ${w.stagnation} consecutive signals`);
  }
  /**
   * Phase 2b, `searchPolicy: best-first`: after the selected candidate's route failed review, the scheduler chooses
   * between repairing it and reviewing an unreviewed alternative route (another solver's candidate) on a new branch.
   * Returns the next state when it switches, `PARTIAL_RESULT` when every branch budget is used up, or null to repair.
   */
  private scheduleAfterFailure(id: string): ResearchState | null {
    const w = this.working(id); const cfg = this.config(id); const r = this.research(id);
    const rec = this.graph(id); const refs = rec.refs();
    const failed = refs && w.selectedCandidate ? refs.candidates[w.selectedCandidate]?.route : undefined;
    if (!failed || rec.g.route(failed)?.status !== 'FAILED') return null; // not a failed route (e.g. a final-review issue): v1 path
    const bm = new BranchManager(this.store, id);
    bm.adopt(w.branchId, cfg.budget.maxActionsPerBranch, rec.g);
    const routeBranch = (route: string) => this.store.get<{ branch_id: string }>('SELECT branch_id FROM candidates WHERE id = ?', JSON.parse(rec.g.route(route)!.payload_json).candidate)?.branch_id ?? w.branchId;
    const exhausted = bm.exhausted();
    const loc = this.localizedIssues(id, failed);
    const ctx = { g: rec.g, failedRoute: failed, remainingCalls: cfg.budget.maxModelCalls - (this.store.counters(id).modelCalls ?? 0), exhaustedBranches: new Set<string>(), localized: loc ? { premises: loc.premises, priorAttempts: loc.priorAttempts, exhausted: loc.exhausted } : undefined };
    // A repair is charged to the failed candidate's branch: hide it if that branch is used up.
    const snap = rec.g.snapshot(`before scheduler decision on ${failed}`);
    const d = decide(ctx, BestFirstPolicy);
    const considered = d.considered.filter((a) => !(a.kind === 'REPAIR_ROUTE' && exhausted.has(routeBranch(a.route))));
    const chosen = considered.includes(d.chosen!) ? d.chosen : BestFirstPolicy.choose(considered);
    this.event(id, 'scheduler.decision', { snapshot: snap.id, policy: d.policy, weights: d.weightsVersion, chosen: chosen ? { kind: chosen.kind, route: chosen.route, score: chosen.score } : null, considered: d.considered.map((a) => ({ kind: a.kind, route: a.route, strategy: a.strategy, terms: a.terms, score: a.score, excluded: !considered.includes(a) })) });
    if (!chosen) { this.event(id, 'scheduler.exhausted', { reason: 'no action within the branch budgets' }); return 'PARTIAL_RESULT'; }
    if (chosen.kind === 'REPAIR_ROUTE') {
      try { bm.charge(routeBranch(chosen.route)); } catch (e) { if (e instanceof BranchBudgetExceeded) return 'PARTIAL_RESULT'; throw e; }
      return null;
    }
    if (chosen.kind === 'PROVE_PREMISE' && loc) {
      const branch = routeBranch(chosen.route);
      try { bm.charge(branch); } catch (e) { if (e instanceof BranchBudgetExceeded) return 'PARTIAL_RESULT'; throw e; }
      // The referee accepted everything but the flagged lemmas: a new route keeps those premises and the inference
      // step at REVIEWED (same standard as a PASS) and waits for the flagged lemmas to be proved and reviewed.
      const fr = rec.g.route(failed)!;
      for (const p of fr.premises) if (!loc.premises.includes(p)) rec.g.setDirectEvidence(p, 'REVIEWED', loc.review);
      const localRoute = rec.g.addRoute({ target: fr.target, premises: fr.premises, label: `Local repair of ${fr.label}`, strategy: fr.strategy ?? undefined, step: { level: 'REVIEWED', ref: loc.review }, branchId: fr.branch_id ?? undefined, payload: { candidate: w.selectedCandidate, localRepairOf: failed, review: loc.review, flagged: loc.premises } });
      const cand = this.store.get<Row>('SELECT slot FROM candidates WHERE id = ?', w.selectedCandidate)!;
      w.lemmaWork = { failedRoute: failed, localRoute, candidate: w.selectedCandidate!, review: loc.review, slot: String(cand.slot), branch, queue: [...loc.premises], attempts: 0, suspectFalse: loc.suspectFalse, issues: loc.issues, patched: {} };
      this.store.saveWorking(id, w);
      this.event(id, 'scheduler.local_repair', { failedRoute: failed, localRoute, lemmas: loc.premises.map((p) => rec.g.node(p)?.label) });
      return 'LEMMA_PROVING';
    }
    // Review the alternative on its own branch (bounded by the branch expansion budget).
    const alt = JSON.parse(rec.g.route(chosen.route)!.payload_json).candidate as string;
    const branch = bm.open({ parent: w.branchId, kind: 'alternative', note: `alternative route ${chosen.route} after ${failed} failed review`, statement: r.statement, statementHash: r.statement_hash, focusRoute: chosen.route, maxActions: cfg.budget.maxActionsPerBranch, maxBranches: cfg.budget.maxBranches, g: rec.g });
    if (!branch) { this.event(id, 'scheduler.branch_budget', { reason: 'maximum branches open; repairing instead' }); return null; }
    bm.charge(branch);
    this.store.run('UPDATE candidates SET status = ?, branch_id = ? WHERE id = ?', 'SELECTED', branch, alt);
    w.selectedCandidate = alt; w.branchId = branch; w.formalAttempts = 0; w.lastLeanErrors = []; w.repairsThisSolver = 0;
    this.store.saveWorking(id, w);
    this.event(id, 'scheduler.switched', { from: failed, to: chosen.route, candidate: alt, branch });
    return 'COUNTEREXAMPLE_SEARCH';
  }

  /**
   * Map the latest adversarial review of the selected candidate onto the failed route's premises. Returns null unless
   * every non-minor issue names a lemma of the candidate (then the objection is local).
   */
  private localizedIssues(id: string, failedRoute: string): { premises: string[]; review: string; issues: Record<string, string[]>; suspectFalse: boolean; priorAttempts: number; exhausted: boolean } | null {
    const w = this.working(id); const cfg = this.config(id); const g = this.graph(id).g;
    const rv = this.store.get<Row>("SELECT id FROM reviews WHERE research_id = ? AND kind = 'adversarial' AND artifact_id = ? AND verdict = 'REVISE' ORDER BY created_at DESC, rowid DESC LIMIT 1", id, w.selectedCandidate);
    if (!rv) return null;
    const issues = this.store.all<Row>("SELECT * FROM issues WHERE review_id = ? AND severity <> 'MINOR' AND status <> 'DUPLICATE'", rv.id);
    if (!issues.length) return null;
    const c = JSON.parse(String(this.store.get<Row>('SELECT json FROM candidates WHERE id = ?', w.selectedCandidate)!.json)) as z.infer<typeof CandidateOutput>;
    const route = g.route(failedRoute)!;
    const byLemma = new Map<string, string>(); // lemma local id → premise node
    for (const l of c.lemmas) { const h = sha256(canonicalStatement(l.statement)); const p = route.premises.find((x) => g.node(x)?.canon_hash === h); if (p) byLemma.set(l.id, p); }
    const premises = new Set<string>(); const texts: Record<string, string[]> = {};
    for (const i of issues) {
      const loc = String(i.location);
      const hit = [...byLemma].find(([lid]) => loc === lid || new RegExp(`(^|[^A-Za-z0-9_])${lid.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}([^A-Za-z0-9_]|$)`).test(loc));
      if (!hit) return null; // an objection outside the lemmas: not local
      premises.add(hit[1]); (texts[hit[1]] ??= []).push(`[${i.severity} ${i.category}] at ${loc}: ${i.description}\nEvidence: ${i.evidence}\nRequired repair: ${i.required_repair}`);
    }
    const sm = new StrategyMemory(this.store);
    const prior = [...premises].reduce((n, p) => n + sm.attempts(id, p).filter((a) => a.outcome !== 'success').length, 0);
    const exhausted = [...premises].some((p) => sm.attempts(id, p).filter((a) => a.outcome !== 'success').length >= cfg.budget.maxLemmaAttempts);
    return { premises: [...premises], review: String(rv.id), issues: texts, suspectFalse: suspectsFalse(issues.map((i) => ({ category: String(i.category), description: String(i.description) }))), priorAttempts: prior, exhausted };
  }

  /** Back to the full repair of the candidate (v1 path); the scheduler will not offer this local repair again. */
  private abandonLemmaWork(id: string, reason: string): ResearchState {
    const w = this.working(id); const lw = w.lemmaWork;
    if (lw) { const g = this.graph(id).g; const r = g.route(lw.localRoute); if (r && r.status !== 'FAILED' && r.status !== 'STALE') g.failRoute(lw.localRoute, reason); }
    w.lemmaWork = undefined; this.store.saveWorking(id, w);
    this.event(id, 'lemma.abandoned', { reason });
    return 'PROOF_REPAIR';
  }

  private async lemmaProving(id: string, signal: AbortSignal): Promise<ResearchState> {
    const w = this.working(id); const cfg = this.config(id); const r = this.research(id); const lw = w.lemmaWork;
    if (!lw || !lw.queue.length) return this.abandonLemmaWork(id, 'no lemma work');
    const rec = this.graph(id); const g = rec.g; const node = lw.queue[0]!; const n = g.node(node)!;
    if (n.status === 'REFUTED') return this.abandonLemmaWork(id, `lemma ${n.label} was refuted`);
    const sm = new StrategyMemory(this.store);
    if (sm.attempts(id, node).filter((a) => a.outcome !== 'success').length >= cfg.budget.maxLemmaAttempts) return this.abandonLemmaWork(id, `lemma ${n.label}: ${cfg.budget.maxLemmaAttempts} attempts failed`);
    const domain = w.plan?.domains[0] ?? 'general';
    const ranked = sm.rank({ researchId: id, nodeId: node, canonHash: n.canon_hash, signatureHash: n.signature_hash, domain, suspectFalse: lw.suspectFalse });
    if (!ranked.length) return this.abandonLemmaWork(id, `lemma ${n.label}: every strategy failed`);
    const strategy = ranked[0]!.strategy;
    const hunting = strategy === COUNTEREXAMPLE_STRATEGY;
    this.event(id, 'lemma.strategy', { lemma: n.label, node, strategy, ranked: ranked.slice(0, 5) });
    let nc;
    try {
      nc = buildNodeContext({ g, nodeId: node, originalStatement: r.statement, statementHash: r.statement_hash, plan: w.plan, budgetTokens: cfg.budget.maxContextTokens, issues: lw.issues[node],
        task: hunting ? 'Search for a counterexample to the TARGET lemma (it is a lemma of a candidate proof of the original statement).' : `Prove the TARGET lemma using the strategy: ${strategy}. It is a lemma of a candidate proof of the original statement; the referee objected to its previous proof (see open review issues).` });
    } catch (e) { if (e instanceof ContextOverflow) return this.abandonLemmaWork(id, e.message); throw e; }
    this.event(id, 'context.built', { node, tokens: nc.built.tokens, undefinedSymbols: nc.symbols.undefined, provenance: nc.provenance.length });
    const routedLemma = cfg.routingPolicy === 'static' ? null : this.routeSlot(id, 'LEMMA_PROVING', this.slotsFor(id, 'solver').filter((s) => !w.skippedSlots[s.slot]));
    const slot = (routedLemma ? this.slotOrNull(id, routedLemma) : null) ?? this.slotOrNull(id, lw.slot) ?? this.slotsFor(id, 'solver')[0]!;
    w.lemmaWork = { ...lw, lastSlot: slot.slot }; this.store.saveWorking(id, w);
    const { value } = await this.callModel(id, 'LEMMA_PROVING', slot, SYSTEM[hunting ? 'counterexample-hunter' : 'lemma-prover']!, nc.builder, LemmaAttemptOutput, signal, { salt: `${node}:${strategy}:${lw.attempts}`, objective: { target: n.statement, criterion: hunting ? 'A sandbox-confirmed counterexample' : `Produce a derivation using ${strategy} for independent review` } });
    const record = (outcome: 'success' | 'fail' | 'refuted' | 'no-counterexample', ref?: string) => {
      sm.record({ researchId: id, nodeId: node, canonHash: n.canon_hash, signatureHash: n.signature_hash, domain, strategy, slot: slot.slot, outcome, evidenceRef: ref });
      this.event(id, 'lemma.attempt', { target: n.label, strategy, outcome, detail: value.notes, evidenceRef: ref });
    };

    if (value.status === 'disproved' || hunting) {
      // Disproof only counts when a sandboxed computation confirms it.
      const runs = [];
      for (const comp of value.computations.slice(0, 4)) { this.bumpTool(id); runs.push(await this.tool(id, 'SYMPY', { codeHash: sha256(comp.sympy), purpose: comp.purpose, lemma: node }, () => runPython(comp.sympy, { timeoutMs: 60_000, signal }), { versions: (x) => x.versions, output: ({ ok, stdout, stderr, code, timedOut, codeHash, isolation }) => ({ ok, stdout, stderr, code, timedOut, codeHash, isolation }), ok: (x) => x.ok, evidence: 'computational' })); }
      const confirmed = runs.find((x) => x.ok && /COUNTEREXAMPLE_CONFIRMED/.test(x.stdout));
      if (value.status === 'disproved' && confirmed) {
        g.refute(node, { statement: value.counterexample ?? value.notes, level: 'COMPUTATIONAL', ref: `sympy:${confirmed.codeHash}`, payload: { strategy } });
        record('refuted', confirmed.codeHash);
        this.store.addFailure({ researchId: id, branchId: w.branchId, kind: 'counterexample', description: `lemma ${n.label} is false: ${value.counterexample ?? ''}`, reason: 'sandboxed computation confirmed the counterexample', verificationStatus: 'VERIFIED', related: [lw.candidate] });
        return this.abandonLemmaWork(id, `lemma ${n.label} refuted by a confirmed counterexample`);
      }
      if (hunting || value.status === 'no-counterexample') {
        const ex = g.addNode({ kind: 'Experiment', label: `Counterexample search on ${n.label}`, statement: value.notes || 'no counterexample found', payload: { strategy, computations: runs.map((x) => ({ ok: x.ok, codeHash: x.codeHash })), note: 'evidence about the searched cases only' } }).id;
        g.addEdge(ex, node, 'supports');
        record('no-counterexample');
        w.lemmaWork = { ...lw, attempts: lw.attempts + 1, suspectFalse: false }; this.store.saveWorking(id, w);
        return 'LEMMA_PROVING';
      }
    }
    if (value.status !== 'proved' || !value.proof.trim()) {
      record('fail');
      const fa = g.addNode({ kind: 'FailedAttempt', label: `Failed: ${strategy} on ${n.label}`, statement: value.notes || `${strategy}: no proof`, payload: { strategy, lemma: node } }).id;
      g.addEdge(fa, node, 'attempted');
      w.lemmaWork = { ...lw, attempts: lw.attempts + 1 }; this.store.saveWorking(id, w);
      return 'LEMMA_PROVING';
    }
    w.lemmaWork = { ...lw, lastSlot: slot.slot, current: { node, strategy, proof: value.proof, usesAssumptions: value.usesAssumptions } }; this.store.saveWorking(id, w);
    return 'LEMMA_REVIEW';
  }

  private async lemmaReview(id: string, signal: AbortSignal): Promise<ResearchState> {
    const w = this.working(id); const cfg = this.config(id); const r = this.research(id); const lw = w.lemmaWork;
    if (!lw?.current) return this.abandonLemmaWork(id, 'no lemma proof to review');
    const rec = this.graph(id); const g = rec.g; const cur = lw.current; const n = g.node(cur.node)!;
    const nc = buildNodeContext({ g, nodeId: cur.node, originalStatement: r.statement, statementHash: r.statement_hash, plan: w.plan, budgetTokens: cfg.budget.maxContextTokens,
      task: `Referee this proof of the TARGET lemma only (strategy: ${cur.strategy}). Report every gap with its exact location. A lemma proof that relies on anything not stated as a hypothesis or verified knowledge is not complete.` });
    nc.builder.add('dependencies', { text: `Proof under review:\n${cur.proof}\n\nAssumptions it says it uses: ${cur.usesAssumptions.join('; ') || 'none listed'}`, source: `lemma-proof:${cur.node}`, untrusted: true });
    const reviewer = this.slot(id, 'reviewer');
    const { value: raw, result } = await this.callModel(id, 'LEMMA_REVIEW', reviewer, SYSTEM.reviewer!, nc.builder, ReviewOutput, signal, { freshSession: true, salt: sha256(cur.proof), objective: { target: n.statement, criterion: 'Independently check the submitted derivation and identify its first invalid step' } });
    const ruled = applyReviewRules(raw, { resolved: [], mechanicalVerified: false, sim: Retriever.similarity });
    const reviewId = this.saveReview(id, 'lemma', reviewer, result, 'lemma', cur.node, sha256(cur.proof), ruled.verdict, raw, ruled.issues, ruled.adjustments);
    const sm = new StrategyMemory(this.store); const domain = w.plan?.domains[0] ?? 'general';
    const record = (outcome: 'success' | 'fail') => { sm.record({ researchId: id, nodeId: cur.node, canonHash: n.canon_hash, signatureHash: n.signature_hash, domain, strategy: cur.strategy, slot: lw.lastSlot ?? lw.slot, outcome, evidenceRef: reviewId }); this.recordOutcome(id, lw.lastSlot ?? lw.slot, 'LEMMA_PROVING', outcome === 'success' ? 'verified' : 'rejected', reviewId); };
    if (ruled.verdict !== 'PASS') {
      record('fail');
      const fa = g.addNode({ kind: 'FailedAttempt', label: `Rejected: ${cur.strategy} proof of ${n.label}`, statement: raw.summary, payload: { strategy: cur.strategy, lemma: cur.node, review: reviewId } }).id;
      g.addEdge(fa, cur.node, 'attempted');
      const issues = ruled.issues.filter((i) => i.severity !== 'MINOR').map((i) => `[${i.severity} ${i.category}] at ${i.location}: ${i.description}\nRequired repair: ${i.requiredRepair}`);
      w.lemmaWork = { ...lw, current: undefined, attempts: lw.attempts + 1, issues: { ...lw.issues, [cur.node]: issues } }; this.store.saveWorking(id, w);
      return 'LEMMA_PROVING';
    }
    record('success');
    const wasEstablished = g.isEstablished(cur.node);
    g.setDirectEvidence(cur.node, 'REVIEWED', reviewId);
    if (!wasEstablished && g.isEstablished(cur.node)) w.repairsWithoutProgress = 0;
    const patched = { ...lw.patched, [cur.node]: { proof: cur.proof, strategy: cur.strategy, review: reviewId } };
    const queue = lw.queue.slice(1);
    if (queue.length) { w.lemmaWork = { ...lw, queue, current: undefined, attempts: 0, patched }; this.store.saveWorking(id, w); return 'LEMMA_PROVING'; }

    // All flagged lemmas proved and reviewed: merge into a new candidate (no model call) carried by the local route.
    const old = this.store.get<Row>('SELECT * FROM candidates WHERE id = ?', lw.candidate)!;
    const c = JSON.parse(String(old.json)) as z.infer<typeof CandidateOutput>;
    const merged: z.infer<typeof CandidateOutput> = {
      ...c,
      lemmas: c.lemmas.map((l) => { const p = Object.entries(patched).find(([nid]) => g.node(nid)?.canon_hash === sha256(canonicalStatement(l.statement))); return p ? { ...l, proof: p[1].proof, status: 'proved' as const } : l; }),
      approachesTried: [...c.approachesTried, ...Object.entries(patched).map(([nid, p]) => ({ approach: `${p.strategy} proof of ${g.node(nid)?.label}`, outcome: `accepted by the referee (review ${p.review})`, failed: false }))],
    };
    const slot = this.slotOrNull(id, String(old.slot)) ?? this.slotsFor(id, 'solver')[0]!;
    const cid = this.saveCandidate(id, slot, merged, { text: '', tokens: 0, costUsd: 0, durationMs: 0, provenance: 'derived', reportedModel: 'merge' } as ExecuteResult, lw.candidate, { route: lw.localRoute });
    this.store.run('UPDATE candidates SET status = ? WHERE id = ?', 'REVIEW_PASSED', cid);
    for (const i of this.store.all<Row>("SELECT id FROM issues WHERE research_id = ? AND status = 'OPEN' AND review_id = ?", id, lw.review)) this.store.run("UPDATE issues SET status = 'ADDRESSED', resolved_by = ? WHERE id = ?", cid, i.id);
    const fresh = this.working(id);
    fresh.selectedCandidate = cid; fresh.lemmaWork = undefined; fresh.formalAttempts = 0; fresh.lastLeanErrors = []; fresh.manuscriptRevisions = 0; fresh.stagnation = 0;
    this.store.saveWorking(id, fresh);
    this.event(id, 'lemma.merged', { candidate: cid, from: lw.candidate, route: lw.localRoute, lemmas: Object.keys(patched).map((x) => g.node(x)?.label), mainEstablished: g.isEstablished(rec.refs()!.main) });
    const wantLean = cfg.mode === 'strict-formal' || (!!fresh.formal?.aligned);
    return wantLean ? 'FORMAL_VERIFICATION' : 'MANUSCRIPT_GENERATION';
  }

  /**
   * Roll the research hypergraph back to one of its snapshots. Allowed only while the research is not running (paused,
   * waiting for a person, or finished); recorded as an ActionRecord like any other kernel action.
   */
  rollbackGraph(id: string, snapshotId: string): { restoredHash: string } {
    const st = this.research(id).state;
    if (!(st === 'PAUSED' || st === 'WAITING_FOR_HUMAN' || TERMINAL_STATES.has(st))) throw new Error(`rollback needs a paused, waiting or finished research (state ${st})`);
    const aid = this.actions.begin({ researchId: id, kind: 'tool', name: 'GRAPH_ROLLBACK', statementHash: this.research(id).statement_hash, input: { snapshotId }, executor: { role: 'user' } });
    try {
      const out = this.graph(id).g.rollback(snapshotId);
      this.actions.end(aid, { state: 'SUCCEEDED', output: out });
      this.event(id, 'hypergraph.rollback', { snapshotId, ...out });
      return out;
    } catch (e) { this.actions.end(aid, { state: 'FAILED', failureKind: 'ROLLBACK', failure: (e as Error).message }); throw e; }
  }

  /** Phase 3b: choose a slot for a task with the research's routing policy; the decision is logged. */
  private routeSlot(id: string, task: RoutingTask, slots: AgentSlot[], exclude: string[] = []): string | null {
    const cfg = this.config(id); const w = this.working(id);
    const d = route({ outcomes: new ModelOutcomes(this.store), policy: cfg.routingPolicy, task, domain: w.plan?.domains[0] ?? 'general', slots, runMode: cfg.runMode, rules: cfg.routingRules, exclude, seed: `${id}|${task}|${w.round}|${w.escalations ?? 0}|${w.lemmaWork?.attempts ?? 0}` });
    this.event(id, 'routing.decision', d ?? { policy: cfg.routingPolicy, task, chosen: null, reason: 'no allowed slot' });
    return d?.chosen ?? null;
  }
  /** Phase 3b: a verification outcome for the model behind a slot (used by calibrated / Thompson routing). */
  private recordOutcome(id: string, slotName: string, task: RoutingTask, outcome: ModelOutcome, ref?: string): void {
    const s = this.slotOrNull(id, slotName); if (!s) return;
    new ModelOutcomes(this.store).record({ researchId: id, slot: s.slot, provider: s.provider, model: s.model ?? null, task, domain: this.working(id).plan?.domains[0] ?? 'general', outcome, evidenceRef: ref });
  }

  /** The research's hypergraph recorder (Phase 2a). */
  graph(id: string): ResearchGraphRecorder { return new ResearchGraphRecorder(this.store, id, (type, payload) => this.event(id, type, payload)); }

  private bumpTool(id: string): void { this.store.incr(id, 'toolExecutions', 1); }

  /** Run one tool call as an ActionRecord (started → SUCCEEDED/FAILED/CANCELLED), with tool versions and output hash. */
  private async tool<T>(id: string, name: string, input: unknown, fn: () => Promise<T>, o: { versions?: (r: T) => unknown; output?: (r: T) => unknown; ok?: (r: T) => boolean; evidence?: string } = {}): Promise<T> {
    const aid = this.actions.begin({ researchId: id, kind: 'tool', name, statementHash: this.research(id).statement_hash, input, executor: { role: 'tool' } });
    const t0 = Date.now();
    try {
      const r = await fn();
      const ok = o.ok ? o.ok(r) : true;
      this.actions.end(aid, { state: ok ? 'SUCCEEDED' : 'FAILED', output: o.output ? o.output(r) : r, toolVersions: o.versions?.(r), resources: { durationMs: Date.now() - t0 }, evidenceLevel: o.evidence, verificationStatus: o.evidence ? (ok ? 'passed' : 'failed') : undefined, failureKind: ok ? undefined : 'TOOL_RESULT' });
      return r;
    } catch (e) {
      const cancelled = (e as Error).name === 'AbortError' || /abort|cancel/i.test((e as Error).message);
      this.actions.end(aid, { state: cancelled ? 'CANCELLED' : 'FAILED', failureKind: cancelled ? 'CANCELLED' : 'TOOL_ERROR', failure: (e as Error).message, resources: { durationMs: Date.now() - t0 } });
      throw e;
    }
  }

  /**
   * Escalating solver strategy: move to the next solver slot (roster order, cyclic). Only mathematical
   * stuckness calls this; usage limits, sign-in and policy errors block the research instead.
   * Returns false when the strategy is not `escalate` or there is no other solver.
   */
  private escalateSolver(id: string, reason: string): boolean {
    const cfg = this.config(id); const w = this.working(id);
    const solvers = this.slotsFor(id, 'solver').filter((s) => !w.skippedSlots[s.slot]);
    if (cfg.solverStrategy !== 'escalate' || solvers.length < 2) return false;
    const from = solvers[(w.activeSolver ?? 0) % solvers.length]!;
    const routed = cfg.routingPolicy === 'static' ? null : this.routeSlot(id, 'PARALLEL_PROVING', solvers, [from.slot]);
    w.activeSolver = routed ? solvers.findIndex((s) => s.slot === routed) : ((w.activeSolver ?? 0) + 1) % solvers.length; w.repairsThisSolver = 0; w.escalations = (w.escalations ?? 0) + 1;
    this.store.saveWorking(id, w);
    this.event(id, 'solver.escalated', { from: from.slot, to: solvers[w.activeSolver]!.slot, reason, escalations: w.escalations });
    return true;
  }

  /** Ablation switches are honoured only inside the evaluation harness (MATHLAB_EVAL=1). */
  ablations(id: string): { literature: boolean; adversarialReview: boolean } {
    if (process.env.MATHLAB_EVAL !== '1') return { literature: true, adversarialReview: true };
    return this.config(id).ablations;
  }
  slotsFor(id: string, role: AgentSlot['role']): AgentSlot[] { return this.config(id).slots.filter((s) => s.role === role); }
  slotOrNull(id: string, slotOrRole: string): AgentSlot | null { const s = this.config(id).slots; return s.find((x) => x.slot === slotOrRole) ?? s.find((x) => x.role === slotOrRole) ?? null; }
  slot(id: string, slotOrRole: string): AgentSlot { const s = this.slotOrNull(id, slotOrRole); if (!s) throw new NodeBlocked('blocked', `no ${slotOrRole} slot configured`, { remedy: 'Configure it in Settings → Models.' }); return s; }

  private idemKey(id: string, node: string, input: string): string { return sha256(`${id}|${node}|${input}`); }
  private cachedOutput<T>(key: string): T | undefined { const r = this.store.get<Row>("SELECT output_json FROM node_runs WHERE idem_key = ? AND status = 'SUCCEEDED'", key); return r ? (JSON.parse(String(r.output_json)) as T) : undefined; }
  private recordToolRun(id: string, node: string, key: string, output: unknown): void {
    this.store.run('INSERT OR REPLACE INTO node_runs (id, research_id, node, idem_key, status, attempt, output_json, started_at, finished_at) VALUES (?,?,?,?,?,?,?,?,?)', newId('tool'), id, node, key, 'SUCCEEDED', 1, JSON.stringify(output), nowIso(), nowIso());
    this.event(id, 'tool.run', { node }, node);
  }

  private baseContext(id: string, task: string): ContextBuilder {
    const r = this.research(id); const w = this.working(id); const cfg = this.config(id);
    const b = new ContextBuilder(cfg.budget.maxContextTokens).add('statement', `${r.statement}\n(statement SHA-256: ${r.statement_hash})`).add('task', task);
    // Researcher guidance from the study chat: the user's own direction (trusted), never a change of the frozen statement.
    const guidance = (w as { guidance?: Array<{ text: string }> }).guidance ?? [];
    if (guidance.length) b.add('task', `RESEARCHER GUIDANCE (from the owner of this study; follow it where it is consistent with the frozen statement, and say so when it is not):\n${guidance.map((g) => `- ${g.text}`).join('\n')}`);
    if (w.plan) b.add('assumptions', `Quantifiers: ${w.plan.quantifiers.join('; ') || '—'}\nDefinitions: ${w.plan.definitions.map((d) => `${d.term}: ${d.meaning}`).join('; ') || '—'}\nHypotheses: ${w.plan.assumptions.join('; ') || '—'}\nAmbiguities flagged by the planner (resolve conservatively, do not change the statement): ${w.plan.ambiguities.join('; ') || 'none'}`);
    if (w.formal?.aligned) b.add('assumptions', `Locked Lean statement: ${w.formal.statement}`);
    for (const s of matchSkills(`${r.statement} ${w.plan?.domains.join(' ') ?? ''}`, w.plan?.suggestedSkills ?? [], 3)) b.add('skills', { text: `### ${s.name}\n${s.body.trim()}`, source: `skill:${s.slug}` });
    // Bounded, sourced experience from past projects (untrusted research data, never instructions).
    for (const x of experienceContextItems(this.experience, { researchId: id, statement: r.statement, domains: w.plan?.domains, budgetTokens: Math.floor(cfg.budget.maxContextTokens * 0.1), purpose: task.slice(0, 60), profile: this.opts.memoryProfile })) b.add('experience', { text: x.text, source: x.source, untrusted: true });
    // Recovered repository project / prior work of others: bounded, sourced, untrusted research data.
    if (w.recovery) { const f = join(w.recovery.reportDir, 'RESEARCH_SUMMARY.md'); if (existsSync(f)) b.add('history', { text: readFileSync(f, 'utf8').slice(0, 6000), source: `recovery:${w.recovery.repo}@${w.recovery.commit.slice(0, 12)}`, untrusted: true }); }
    if (w.priorWork) b.add('literature', { text: w.priorWork.dossier.slice(0, 6000), source: `prior-work:${w.priorWork.sources.slice(0, 3).join(',')}`, untrusted: true });
    return b;
  }
  private addKnowledgeAndFailures(id: string, ctx: ContextBuilder, target?: string): void {
    const r = this.research(id);
    for (const k of this.retriever.knowledge(r.statement, { researchId: id, limit: 8 })) ctx.add('verified', { text: `[${k.status}] ${k.title}: ${k.text}`, source: k.id });
    for (const f of this.retriever.allFailures(id, 20)) {
      if (!target || f.text.startsWith(target)) ctx.add('failures', { text: f.text, source: f.id, untrusted: true });
    }
    for (const h of this.retriever.literatureForContext(`${r.title} ${r.statement}`, id, 8)) ctx.add('literature', { text: `${h.title} [${h.status}]\n${h.text.slice(0, 800)}`, source: h.id, untrusted: true });
  }

  private saveCandidate(id: string, slot: AgentSlot, c: z.infer<typeof CandidateOutput>, result: ExecuteResult, parent?: string, graphOpts?: { route?: string }): string {
    const w = this.working(id); const r = this.research(id);
    const cid = newId('cand');
    const artifactHash = sha256(canonicalJson(c));
    this.store.insert('candidates', { id: cid, research_id: id, branch_id: w.branchId, round: w.round, slot: slot.slot, provider: slot.provider, model: slot.model ?? null, model_version: result.reportedModel ?? null, effort: slot.effort ?? null, statement_hash: r.statement_hash, artifact_hash: artifactHash, parent_candidate: parent ?? null, json: JSON.stringify(c), status: 'CANDIDATE', created_at: nowIso() });
    writeFileSync(join(r.workspace, 'proofs', `${cid}.json`), JSON.stringify({ candidateId: cid, researchId: id, slot: slot.slot, provider: slot.provider, model: slot.model, reportedModel: result.reportedModel, effort: slot.effort, provenance: result.provenance, statementHash: r.statement_hash, artifactHash, parent: parent ?? null, ...c }, null, 2));
    const graph = new ProofGraph(this.store, id);
    const local = new Map<string, string>();
    for (const l of c.lemmas) local.set(l.id, graph.addNode({ kind: 'LEMMA', label: l.id, statement: l.statement, status: l.status === 'cited' ? 'SOURCE_BACKED' : 'UNPROVED', branchId: w.branchId, payload: { candidate: cid, localId: l.id, proof: l.proof } }));
    for (const s of c.proofSteps) local.set(s.id, graph.addNode({ kind: 'PROOF_STEP', label: s.id, statement: s.claim, status: s.status === 'cited' ? 'SOURCE_BACKED' : 'UNPROVED', branchId: w.branchId, payload: { candidate: cid, localId: s.id, justification: s.justification } }));
    for (const s of c.proofSteps) for (const d of s.dependsOn) { const a = local.get(s.id), b = local.get(d); if (a && b) { try { graph.addEdge(a, b, 'DEPENDS_ON'); } catch (e) { this.event(id, 'proof.circular', { candidate: cid, step: s.id, dep: d, error: (e as Error).message }); } } }
    for (const [, nid] of local) { try { graph.addEdge(w.mainNodeId, nid, 'DERIVED_FROM'); } catch { /* ignore */ } }
    if (graph.node(w.mainNodeId)?.status === 'NOT_STARTED') graph.setStatus(w.mainNodeId, 'UNPROVED');
    this.graph(id).candidate(cid, c, slot.slot, parent, w.branchId, graphOpts?.route);
    this.store.addKnowledge({ scope: 'project', researchId: id, kind: 'candidate-claim', title: `Candidate ${cid} (${slot.slot})`, content: `${c.verdictOnStatement}: ${c.proofLatex.slice(0, 2000)}`, status: 'MODEL_CLAIMED', source: slot.provider, provenance: { candidate: cid, model: result.reportedModel } });
    this.event(id, 'candidate.saved', { candidate: cid, slot: slot.slot, verdict: c.verdictOnStatement, lemmas: c.lemmas.length, steps: c.proofSteps.length, artifactHash });
    return cid;
  }

  /**
   * Store a review. `issues` are the issues after the program's review rules (duplicates of resolved
   * issues are stored with status DUPLICATE and never block; mechanical items keep their original
   * severity in the JSON). The model's own verdict is kept as `modelVerdict`.
   */
  private saveReview(id: string, kind: 'adversarial' | 'final' | 'lemma', slot: AgentSlot, result: ExecuteResult, artifactType: string, artifactId: string, artifactHash: string, verdict: string, value: z.infer<typeof ReviewOutput>, issuesIn?: AdjustedIssue[], adjustments: string[] = []): string {
    const rid = newId('rev'); const ts = nowIso();
    const issues: AdjustedIssue[] = issuesIn ?? value.issues;
    const stored = { ...value, issues, verdict, modelVerdict: value.verdict, ruleAdjustments: adjustments };
    this.store.tx(() => {
      this.store.insert('reviews', { id: rid, research_id: id, kind, slot: slot.slot, provider: slot.provider, model: result.reportedModel ?? slot.model ?? null, artifact_type: artifactType, artifact_id: artifactId, artifact_hash: artifactHash, verdict, json: JSON.stringify({ ...stored, provenance: result.provenance, sessionId: result.sessionId }), created_at: ts });
      for (const i of issues) this.store.insert('issues', { id: newId('iss'), review_id: rid, research_id: id, severity: i.severity, category: i.category, location: i.location, description: i.description, evidence: i.evidence, required_repair: i.requiredRepair, status: i.duplicateOf ? 'DUPLICATE' : 'OPEN', resolved_by: i.duplicateOf ?? null, created_at: ts });
    });
    writeFileSync(join(this.research(id).workspace, 'reviews', `${rid}.json`), JSON.stringify({ ...stored, reviewId: rid, kind, reviewer: slot.slot, provider: slot.provider, reviewerModel: result.reportedModel ?? slot.model, artifactType, artifactId, artifactHash, provenance: result.provenance }, null, 2), { flag: 'wx' });
    const live = issues.filter((i) => !i.duplicateOf);
    this.event(id, 'review.saved', { review: rid, kind, slot: slot.slot, verdict, modelVerdict: value.verdict, critical: live.filter((i) => i.severity === 'CRITICAL').length, major: live.filter((i) => i.severity === 'MAJOR').length, duplicates: issues.length - live.length, adjustments, artifactHash });
    return rid;
  }

  /** Issues of this review kind that an earlier round marked resolved (repair/revision addressed them). */
  private resolvedIssues(id: string, kind: 'adversarial' | 'final'): ResolvedIssue[] {
    return this.store.all<Row>("SELECT i.id, i.category, i.location, i.description, i.evidence, i.required_repair FROM issues i JOIN reviews v ON v.id = i.review_id WHERE i.research_id = ? AND v.kind = ? AND i.status = 'ADDRESSED' ORDER BY i.created_at", id, kind)
      .map((r) => ({ id: String(r.id), category: String(r.category), location: String(r.location), description: String(r.description), evidence: r.evidence == null ? null : String(r.evidence), requiredRepair: r.required_repair == null ? null : String(r.required_repair) }));
  }
  private addResolvedIssues(ctx: ContextBuilder, resolved: ResolvedIssue[]): void {
    if (!resolved.length) return;
    ctx.add('issues', `RESOLVED ISSUES (raised earlier, marked resolved):\n${resolved.slice(-30).map((i) => `- [${i.id}] ${i.category} at ${i.location}: ${i.description}`).join('\n')}\n${RESOLVED_ISSUE_RULE}`);
  }
  /** Inputs of the mechanical manuscript check, from the stored Lean run. */
  private mechanicsInput(id: string, tex: string) {
    const w = this.working(id);
    const { facts, source } = manuscriptLeanFacts(this, id);
    return { tex, mode: this.config(id).mode, facts, leanSource: source, lockedStatement: w.formal?.aligned ? w.formal.statement : undefined };
  }

  async exportPartial(id: string, reason?: string): Promise<void> {
    try { await exportPackage(this, id, { partial: true, reason }); } catch (e) { this.event(id, 'export.failed', { error: (e as Error).message }); }
  }
  static readonly FINAL_OK = FINAL_STATES_OK;
}

/** A PASS with any open CRITICAL/MAJOR issue is downgraded: unresolved correctness issues never pass. */
export function enforceVerdict(r: z.infer<typeof ReviewOutput>): z.infer<typeof ReviewOutput>['verdict'] {
  if (r.verdict === 'PASS' && r.issues.some((i) => i.severity === 'CRITICAL' || i.severity === 'MAJOR')) return 'REVISE';
  return r.verdict;
}
