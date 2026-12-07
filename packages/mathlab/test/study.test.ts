/** Talking to a study, researcher guidance, per-step models, retrieval relevance and entry-point defaults. */
import { describe, expect, it } from 'vitest';
import { setup, defaultRouter, mockSlots, type Router } from './testkit.ts';
import { StudyChat } from '../src/engine/chat.ts';
import { ExperienceLibrary, queryTerms } from '../src/experience/library.ts';
import { mergeEntries } from '../src/experience/markdown.ts';
import { MuseDiscovery } from '../src/discovery/discovery.ts';
import { createApp } from '../src/server/app.ts';
import { stripArxivHtml, selectRelevantExcerpt } from '../src/literature/arxiv-text.ts';

const problem = { title: 'Sum of the first n odd numbers', statement: 'Prove that for every integer $n \\ge 1$, $\\sum_{k=1}^{n} (2k-1) = n^2$.' };
const chatRouter: Router = (node, slot, call, prompt) => (node === 'CHAT' ? `MOCK reply. I can see the statement: ${/FROZEN STATEMENT[^\n]*\n([^\n]+)/.exec(prompt)?.[1]?.slice(0, 40)}` : defaultRouter(node, slot, call, prompt));
const until = async (f: () => boolean, ms = 3000) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await new Promise((r) => setTimeout(r, 20)); };

describe('talking to a study', () => {
  it('answers with the study context through the chosen model, and keeps the conversation', async () => {
    const { engine, mocks } = setup(chatRouter);
    const id = engine.create(problem, { slots: mockSlots() });
    const chat = new StudyChat(engine);
    const { replyId } = chat.ask(id, { message: '这一步卡在哪？', provider: 'mock-claude', model: 'm', effort: 'high' });
    await until(() => chat.messages(id).find((m) => m.id === replyId)?.status !== 'pending');
    const reply = chat.messages(id).find((m) => m.id === replyId)!;
    expect(reply.status).toBe('done'); expect(String(reply.text)).toMatch(/MOCK reply\. I can see the statement: Prove that for every integer/);
    const call = mocks['mock-claude']!.calls.find((c) => c.tag?.startsWith('CHAT-'))!;
    expect(call.prompt).toMatch(/CONVERSATION SO FAR:\nRESEARCHER: 这一步卡在哪？/); expect(call.prompt).toMatch(/STATE: CREATED/);
    expect(engine.research(id).state).toBe('CREATED'); // chat never moves the study
  });

  it('guidance reaches every later step as researcher guidance; it can be removed', async () => {
    const { engine, mocks } = setup(chatRouter);
    const id = engine.create(problem, { slots: mockSlots(), mode: 'exploratory' });
    const chat = new StudyChat(engine);
    chat.ask(id, { message: 'Try induction on n first.', provider: 'mock-claude', asGuidance: true });
    expect(chat.guidance(id).map((g) => g.text)).toEqual(['Try induction on n first.']);
    await engine.run(id);
    const planning = mocks['mock-claude']!.calls.find((c) => c.tag?.startsWith('PLANNING'))!;
    expect(planning.prompt).toMatch(/RESEARCHER GUIDANCE[^\n]*\n- Try induction on n first\./);
    const g = chat.guidance(id)[0]!; chat.removeGuidance(id, g.id);
    expect(chat.guidance(id)).toEqual([]);
  }, 60_000);

  it('a manual-handoff model cannot chat; the reply says so instead of hanging', async () => {
    const { engine } = setup(chatRouter);
    const id = engine.create(problem, { slots: mockSlots() });
    const chat = new StudyChat(engine);
    const { replyId } = chat.ask(id, { message: 'hi', provider: 'muse-handoff' });
    await until(() => chat.messages(id).find((m) => m.id === replyId)?.status !== 'pending');
    const r = chat.messages(id).find((m) => m.id === replyId)!;
    expect(r.status).toBe('failed'); expect(String(r.error)).toMatch(/manual handoff/);
  });

  it('API: chat, guidance and the sources the study uses', async () => {
    const { engine } = setup(chatRouter);
    const app = createApp(engine); const H = { host: '127.0.0.1:4747' }; const J = { ...H, 'content-type': 'application/json' };
    const id = engine.create(problem, { slots: mockSlots() });
    expect((await app.request(`/api/v1/research/${id}/chat`, { method: 'POST', headers: J, body: JSON.stringify({ message: 'x', provider: 'nope' }) })).status).toBe(400);
    const ok = await (await app.request(`/api/v1/research/${id}/chat`, { method: 'POST', headers: J, body: JSON.stringify({ message: 'Focus on the base case', provider: 'mock-gpt', asGuidance: true }) })).json() as { replyId: string };
    expect(ok.replyId).toMatch(/^msg_/);
    const src = await (await app.request(`/api/v1/research/${id}/sources`, { headers: H })).json() as { guidance: number; strategy: { production: string }; policy: { solverStrategy: string } };
    expect(src.guidance).toBe(1); expect(src.strategy.production).toBe('v0-defaults'); expect(src.policy.solverStrategy).toBeTruthy();
  });

  it('models can be changed while a study runs (applies from the next call)', () => {
    const { engine } = setup(defaultRouter);
    const id = engine.create(problem, { slots: mockSlots() });
    (engine as unknown as { running: Map<string, AbortController> }).running.set(id, new AbortController());
    const slots = mockSlots().map((s) => (s.role === 'planner' ? { ...s, provider: 'mock-gpt' } : s));
    expect(() => engine.updateSlots(id, slots)).not.toThrow();
    expect(engine.config(id).slots.find((s) => s.role === 'planner')!.provider).toBe('mock-gpt');
  });

  it('continues a stopped PARTIAL_RESULT study with researcher guidance and extended budget without altering the frozen statement', async () => {
    const { engine } = setup(chatRouter);
    const app = createApp(engine); const H = { host: '127.0.0.1:4747' }; const J = { ...H, 'content-type': 'application/json' };
    const id = engine.create(problem, { slots: mockSlots(), budget: { maxRepairAttempts: 2 } });
    const origHash = engine.research(id).statement_hash;
    // Simulate a run that exhausted repairs and landed in PARTIAL_RESULT with a candidate.
    const w = engine.working(id); w.selectedCandidate = 'cand_fake'; w.repairAttempts = 3; w.stagnation = 4; engine.store.saveWorking(id, w);
    engine.store.run("UPDATE research SET state = 'PARTIAL_RESULT' WHERE id = ?", id);

    const res = await app.request(`/api/v1/research/${id}/continue`, {
      method: 'POST', headers: J,
      body: JSON.stringify({ target: 'repair', guidance: 'Focus on S7 via 2-adic valuation.', extraRepairs: 5, start: false }),
    });
    expect(res.status).toBe(200);
    const body = await res.json() as { continued: boolean; state: string; guidanceId?: string };
    expect(body.continued).toBe(true);
    expect(body.state).toBe('PROOF_REPAIR');
    expect(body.guidanceId).toMatch(/^gd_/);
    expect(engine.research(id).state).toBe('PROOF_REPAIR');
    expect(engine.research(id).statement_hash).toBe(origHash);
    expect(engine.config(id).budget.maxRepairAttempts).toBe(8);
    expect(engine.working(id).stagnation).toBe(0);

    // Switching to fresh proving from STAGNATED works; COMPLETED is refused.
    engine.store.run("UPDATE research SET state = 'STAGNATED' WHERE id = ?", id);
    expect(engine.prepareContinue(id, { target: 'prove' }).state).toBe('PARALLEL_PROVING');
    engine.store.run("UPDATE research SET state = 'COMPLETED' WHERE id = ?", id);
    const blocked = await app.request(`/api/v1/research/${id}/continue`, { method: 'POST', headers: J, body: JSON.stringify({ start: false }) });
    expect(blocked.status).toBe(400);
  });

  it('returns concrete next-step options from open issues and supports AI suggest-next', async () => {
    const suggestRouter: Router = (node, slot, call, prompt) => (node === 'SUGGEST'
      ? JSON.stringify({ diagnosis: '卡在 S7 和 S8。', options: [{ badge: '攻 S7', title: '用 2-adic 估值约束 S7', summary: '先收掉偶数 3-素因子情形', target: 'repair', guidance: 'Focus on S7 with 2-adic bounds.' }] })
      : defaultRouter(node, slot, call, prompt));
    const { engine } = setup(suggestRouter);
    const app = createApp(engine); const H = { host: '127.0.0.1:4747' }; const J = { ...H, 'content-type': 'application/json' };
    const id = engine.create(problem, { slots: mockSlots() });
    const w = engine.working(id); w.selectedCandidate = 'cand_1'; w.repairAttempts = 8; engine.store.saveWorking(id, w);
    engine.store.run("UPDATE research SET state = 'PARTIAL_RESULT' WHERE id = ?", id);
    engine.store.insert('issues', { id: 'iss_1', research_id: id, review_id: 'rev_1', severity: 'CRITICAL', category: 'unproved-lemma', location: 'S7, S8', description: 'S7 and S8 remain unproved.', evidence: 'none', required_repair: 'Prove S7 first.', status: 'OPEN', resolved_by: null, created_at: new Date().toISOString() });

    const local = await (await app.request(`/api/v1/research/${id}/next-options`, { headers: H })).json() as { diagnosis: string; options: Array<{ title: string; target: string }> };
    expect(local.diagnosis).toContain('S7, S8');
    expect(local.options.some((o) => o.title.includes('S7, S8'))).toBe(true);
    expect(local.options.some((o) => o.target === 'prove')).toBe(true);

    const ai = await (await app.request(`/api/v1/research/${id}/suggest-next`, { method: 'POST', headers: J, body: JSON.stringify({}) })).json() as { diagnosis: string; options: Array<{ title: string; source: string }> };
    expect(ai.diagnosis).toContain('S7');
    expect(ai.options[0]?.source).toBe('ai');
  });

  it('reports 5-hour and 7-day subscription quotas from provider snapshots and local usage', async () => {
    const { engine } = setup(defaultRouter);
    const app = createApp(engine); const H = { host: '127.0.0.1:4747' };
    const id = engine.create(problem, { slots: mockSlots() });
    const future = new Date(Date.now() + 3600_000).toISOString();
    engine.saveQuotaSnapshot('claude-cli', {
      state: 'ok',
      windows: {
        five_hour: { state: 'ok', utilization: 0.35, resetsAt: future, observedAt: new Date().toISOString() },
        seven_day: { state: 'warning', utilization: 0.8, resetsAt: future, observedAt: new Date().toISOString() },
      },
    });
    engine.store.recordUsage({ researchId: id, provider: 'antigravity-cli', model: 'gemini-4-neon-medium', slot: 'repairer:gemini', tokens: 12000, costUsd: 0, billing: 'subscription' });
    const q = await (await app.request('/api/v1/quotas', { headers: H })).json() as { items: Array<{ provider: string; fiveHour: { remainingPct: number | null; calls: number }; weekly: { remainingPct: number | null; tokens: number } }> };
    const claude = q.items.find((x) => x.provider === 'claude-cli')!;
    expect(claude.fiveHour.remainingPct).toBe(65);
    expect(claude.weekly.remainingPct).toBe(20);
    const agy = q.items.find((x) => x.provider === 'antigravity-cli')!;
    expect(agy.fiveHour.remainingPct).toBeNull();
    expect(agy.fiveHour.calls).toBe(1);
    expect(agy.weekly.tokens).toBe(12000);
  });

  it('summarizes proof progress and remaining gaps from the latest candidate and review', async () => {
    const { engine } = setup(defaultRouter);
    const app = createApp(engine); const H = { host: '127.0.0.1:4747' };
    const id = engine.create(problem, { slots: mockSlots() });
    const candJson = JSON.stringify({
      verdictOnStatement: 'PARTIAL',
      steps: [{ id: 'L1', statement: 'Base case holds', status: 'PROVED' }, { id: 'L2', statement: 'Main bound', status: 'UNPROVED' }],
      unresolvedObligations: ['Prove L2 for all n >= 100'],
      knownLimitations: ['Only bounded range checked'],
      approachesTried: [{ approach: 'GCD invariant', outcome: 'Proved fixed points' }],
    });
    engine.store.insert('candidates', { id: 'cand_s1', research_id: id, branch_id: 'main', round: 1, slot: 'solver:gemini', provider: 'mock-gemini', model: 'm', model_version: null, effort: null, statement_hash: 'sh', artifact_hash: 'ah', parent_candidate: null, json: candJson, status: 'CANDIDATE', created_at: new Date().toISOString() });
    const w = engine.working(id); w.selectedCandidate = 'cand_s1'; engine.store.saveWorking(id, w);
    const revJson = JSON.stringify({ verdict: 'REVISE', issues: [{ severity: 'CRITICAL', location: 'L2', description: 'L2 lacks certificate.', requiredRepair: 'Supply certificate.' }] });
    engine.store.insert('reviews', { id: 'rev_s1', research_id: id, kind: 'adversarial', slot: 'reviewer:claude', provider: 'mock-claude', model: 'm', artifact_type: 'candidate', artifact_id: 'cand_s1', artifact_hash: 'h', verdict: 'REVISE', json: revJson, created_at: new Date().toISOString() });

    const ps = await (await app.request(`/api/v1/research/${id}/proof-status`, { headers: H })).json() as any;
    expect(ps.hasCandidate).toBe(true);
    expect(ps.verdictOnStatement).toBe('PARTIAL');
    expect(ps.counts.provedSteps).toBe(1);
    expect(ps.counts.totalSteps).toBe(2);
    expect(ps.counts.critical).toBe(1);
    expect(ps.blockingIssues[0].location).toBe('L2');
    expect(ps.obligations).toEqual(['Prove L2 for all n >= 100']);
  });
});

describe('experience relevance', () => {
  it('generic words do not make entries relevant; a shared mathematical term does', () => {
    const { store } = setup(defaultRouter); const lib = new ExperienceLibrary(store);
    const e = (key: string, title: string, statement: string) => ({ key, title, statement, category: 'lemma' as const, domain: 'number-theory', verification: 'FORMALLY_VERIFIED' as never, tags: [], evidence: {} });
    mergeEntries(store, [e('a', 'Prime divisors of a solution', 'If a prime divides both a + b and the research project solution then it divides the original problem'), e('b', 'Sigma is multiplicative', 'The divisor sum sigma_k is multiplicative.')], lib, { origin: 'seed', locallyVerified: new Set(['a', 'b']) });
    const q = 'Open subproblem in the research project “OEIS A063880 — $\\sigma(n) = 2\\cdot\\mathrm{usigma}(n)$”: solutions at infinity';
    expect(queryTerms(q)).not.toContain('research');
    expect(lib.retrieve({ text: q }).map((x) => x.key)).toEqual(['b']);
  });
});

describe('entry-point studies follow Settings and the released strategy', () => {
  it('a study started from discovery gets the configured solver strategy and final reviewers', async () => {
    const { engine } = setup(defaultRouter);
    const d = new MuseDiscovery(engine, { search: async (queries) => ({ queries, records: [], databases: [{ name: 'x', ok: true, count: 0 }] }), verifyIds: false });
    const r = await d.create({}); await d.importAnswer(String(r.id), JSON.stringify({ candidates: [{ candidateId: 'M', title: 'MOCK problem', statement: 'MOCK statement long enough here', domain: 'number theory', source: { title: 's' }, currentStatus: 'open', potentialContribution: 'a mock contribution', techniques: ['t'], initialLemmas: ['l'], difficulty: 'low', computation: 'none', formalization: 'easy', novelty: 'none known', confidence: 0.5 }] }));
    const c = d.candidates(String(r.id))[0]!; await d.verify(String(c.id));
    const { researchId } = await d.start(String(c.id), { slots: mockSlots(), autoStart: false, config: { solverStrategy: 'escalate', finalReviewers: ['final:claude'] } });
    const cfg = engine.config(researchId!) as { solverStrategy: string; finalReviewers?: string[] };
    expect(cfg.solverStrategy).toBe('escalate'); expect(cfg.finalReviewers).toEqual(['final:claude']);
  });
});

describe('arXiv full-text extraction', () => {
  it('strips arXiv HTML chrome/TOC, preserves TeX annotations, and hits p_2 -> b_2/c_2/d_2 formulas', () => {
    const html = `<html><nav>Skip to main content Report GitHub issue</nav><article class="ltx_document"><div class="ltx_TOC">Contents 1 Intro</div><p>Section 3.1: Origin of <math><mi>p</mi><msub><mn>2</mn></msub><annotation encoding="application/x-tex">p_{2}</annotation></math>.</p></article></html>`;
    const clean = stripArxivHtml(html);
    expect(clean).not.toContain('Report GitHub issue');
    expect(clean).not.toContain('Contents 1 Intro');
    expect(clean).toContain('$p_{2}$');

    const filler = 'x '.repeat(1200);
    const body = `1 Intro ${filler} 3.1 Definitions: The polynomial $p_{2}(x,y,z)$ arises from (12). ${filler} 3.2 Cases: Case 2: $b_{2}(x,y,z)=z(4xy-x-y)$, $c_{2}(x,y,z)=...$, $d_{2}(x,y,z)=z(4xy-x-y)((4y-1)z-1)$. ${filler} Case 3: $p_{3}$ and $b_{3}$.`;
    const excerpt = selectRelevantExcerpt(body, 'Ghermoul explicit p2 solution Sec. 3', 1400);
    expect(excerpt).toContain('p_{2}');
    expect(excerpt).toContain('b_{2}');
    expect(excerpt).toContain('d_{2}');
  });
});
