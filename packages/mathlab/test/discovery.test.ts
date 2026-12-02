/**
 * Muse research discovery. Muse replies below are MOCK data (clearly labelled); the email transport is a test double.
 * Real Muse / literature calls need the user's accounts and are not part of the automated suite.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, defaultRouter, mockSlots } from './testkit.ts';
import { MuseDiscovery, DEFAULT_WEIGHTS } from '../src/discovery/discovery.ts';
import { upsertProblems } from '../src/discovery/problem-index.ts';
import { MuseEmailProvider } from '../src/providers/muse-email.ts';
import type { MailTransport, IncomingMail } from '../src/email/transport.ts';
import type { LiteratureRecord } from '../src/types.ts';
import type { searchAll } from '../src/literature/clients.ts';

const MOCK = (over: Record<string, unknown> = {}) => ({
  candidateId: 'MOCK-1', title: 'MOCK: Odd values of the divisor-sum ratio', statement: 'MOCK problem: prove that sigma(n)/n is never an odd integer greater than 1 for squarefree n.', domain: 'number theory',
  source: { title: 'Mock source paper', doi: '10.0000/mock.1' }, alternativeNames: ['odd multiply perfect squarefree'], knownResults: ['MOCK: holds for n < 10^6'], currentStatus: 'open (mock)',
  potentialContribution: 'A complete classification of squarefree multiply-perfect numbers with odd abundancy, which would close a gap noted in the literature.', techniques: ['multiplicativity of sigma', 'parity arguments'],
  initialLemmas: ['sigma is multiplicative', 'sigma(p) = p + 1 is even for odd primes p'], obstacles: ['the prime 2 must be handled separately'], priorAttempts: [], experienceIds: [],
  difficulty: 'medium', computation: 'light', formalization: 'moderate', novelty: 'possibly new (mock)', confidence: 0.4, uncertainties: ['mock data'], references: [], ...over,
});
const rec = (title: string, abstract: string, id: string): LiteratureRecord => ({ paperId: id, doi: null, arxivId: id.replace('arxiv:', ''), title, authors: [], publicationDate: '2020-01-01', sourceUrl: null, source: 'arxiv', accessStatus: 'ABSTRACT_ONLY', abstract, relevantTheorems: [], location: null, evidence: null, relevance: 0, verification: 'VERIFIED' });
const searchWith = (records: LiteratureRecord[]): typeof searchAll => async (queries) => ({ queries, records, databases: [{ name: 'fixture', ok: true, count: records.length }] });

class TestTransport implements MailTransport {
  readonly kind = 'test' as const; sent: Array<{ subject: string; text: string }> = []; replies: IncomingMail[] = []; fail = false;
  async send(m: { subject: string; text: string }) { if (this.fail) throw new Error('SMTP down'); this.sent.push(m); return { messageId: 'm1' }; }
  async search(token: string) { return this.replies.filter((r) => r.subject.includes(token)); }
  async check() { return { ok: true, detail: 'test' }; }
}
function withEmail(env: ReturnType<typeof setup>, t: TestTransport) {
  env.registry.register(new MuseEmailProvider((r) => join(env.home, 'research-projects', r, 'handoff'), () => ({ enabled: true, museAddress: 'me@muse.ai', userAddress: 'me@example.com', transport: 'gmail' }), t));
}

describe('Muse discovery requests', () => {
  it('manual channel: writes the prompt with the experience summary and no personal data', async () => {
    const env = setup(defaultRouter);
    const d = new MuseDiscovery(env.engine, { search: searchWith([]), verifyIds: false });
    const r = await d.create({ domain: 'number-theory', count: 3 });
    expect(r.status).toBe('WAITING_MANUAL');
    const prompt = readFileSync(String(r.prompt_path), 'utf8');
    expect(prompt).toMatch(/Find 3 candidate research problems/); expect(prompt).toMatch(/MathLab experience summary/);
    expect(prompt).not.toMatch(/@gmail|@users\.noreply|ctxport|password|personal-memory/i);
    // Interrupted app: a new instance resumes the same request from the database.
    const d2 = new MuseDiscovery(env.engine, { search: searchWith([]), verifyIds: false });
    const after = await d2.importAnswer(String(r.id), JSON.stringify({ candidates: [MOCK(), { title: 'broken' }, MOCK({ candidateId: 'MOCK-dup' })] }));
    expect(after.status).toBe('IMPORTED');
    expect(String(after.error)).toMatch(/candidate 2: .*candidate 3: duplicate/);
    expect(d2.candidates(String(r.id))).toHaveLength(1);
  });

  it('email channel: sends to Muse, waits, imports the reply; timeouts and failures are explicit', async () => {
    const env = setup(defaultRouter); const t = new TestTransport(); withEmail(env, t);
    const d = new MuseDiscovery(env.engine, { search: searchWith([]), verifyIds: false });
    const r = await d.create({ automatic: true });
    expect(r.status).toBe('WAITING_MUSE'); expect(t.sent).toHaveLength(1); expect(t.sent[0]!.subject).toContain(String(r.handoff_id));
    expect((await d.poll(String(r.id))).status).toBe('WAITING_MUSE');
    t.replies.push({ id: 'x', from: 'me@muse.ai', subject: `Re: [MathLab ${r.handoff_id}] research request`, date: new Date().toISOString(), text: JSON.stringify({ candidates: [MOCK()] }), attachments: [], auth: 'pass' });
    expect((await d.poll(String(r.id))).status).toBe('IMPORTED');
    // Timeout.
    const r2 = await d.create({ automatic: true, timeoutHours: 1 });
    env.store.run('UPDATE discovery_requests SET sent_at = ? WHERE id = ?', new Date(Date.now() - 2 * 3_600_000).toISOString(), r2.id as string);
    expect((await d.poll(String(r2.id))).status).toBe('TIMEOUT');
    // Muse unreachable: FAILED with the reason, nothing fabricated.
    t.fail = true;
    const r3 = await d.create({ automatic: true, count: 2 });
    expect(r3.status).toBe('FAILED'); expect(String(r3.error)).toMatch(/Muse unavailable: .*SMTP down/);
    expect(d.candidates(String(r3.id))).toHaveLength(0);
  });

  it('a non-JSON answer is INVALID and kept for inspection', async () => {
    const env = setup(defaultRouter);
    const d = new MuseDiscovery(env.engine, { search: searchWith([]), verifyIds: false });
    const r = await d.create({});
    const out = await d.importAnswer(String(r.id), 'Sorry, I could not find anything.');
    expect(out.status).toBe('INVALID'); expect(String(out.invalid_json)).toMatch(/could not find/);
  });
});

describe('literature verification, prior work and ranking', () => {
  async function imported(records: LiteratureRecord[], over: Record<string, unknown> = {}) {
    const env = setup(defaultRouter);
    const d = new MuseDiscovery(env.engine, { search: searchWith(records), verifyIds: false });
    const r = await d.create({}); await d.importAnswer(String(r.id), JSON.stringify({ candidates: [MOCK(over)] }));
    const c = d.candidates(String(r.id))[0]!;
    return { env, d, r, c, v: await d.verify(String(c.id)) };
  }
  it('already solved in the literature → rejected and remembered', async () => {
    const { d, v } = await imported([rec('Odd values of the divisor-sum ratio', 'We prove that sigma(n)/n is never an odd integer for squarefree n > 1, settling the question.', 'arxiv:1111.1111')]);
    expect(v.lit_status).toBe('ALREADY_SOLVED'); expect(v.status).toBe('REJECTED');
    expect(d.memory().some((m) => m.kind === 'solved-in-literature')).toBe(true);
  });
  it('partial results become a prior-work dossier that is reused when research starts', async () => {
    const { env, d, c, v } = await imported([rec('On odd values of the divisor-sum ratio', 'We show that the claim holds for all n up to 10^12 and prove a lower bound on the number of prime factors using a sieve.', 'arxiv:2222.2222')]);
    expect(v.lit_status).toBe('PARTIALLY_SOLVED'); expect(v.status).toBe('VERIFIED');
    const prior = JSON.parse(String(v.prior_json));
    expect(prior.progress.length).toBeGreaterThan(0); expect(prior.methods).toContain('sieve');
    const scores = JSON.parse(String(v.scores_json));
    for (const k of Object.keys(DEFAULT_WEIGHTS)) { expect(scores[k].score).toBeGreaterThanOrEqual(0); expect(scores[k].score).toBeLessThanOrEqual(1); expect(scores[k].why.length).toBeGreaterThan(5); }
    const s = await d.start(String(c.id), { slots: mockSlots(), autoStart: false });
    const id = s.researchId!;
    expect(env.engine.research(id).statement).toBe(MOCK().statement);                 // frozen exactly
    const prov = env.engine.experience.list({ category: 'known-literature' });
    expect(prov.length).toBeGreaterThan(0); expect(prov.every((e) => e.verification === 'UNVERIFIED' && e.claimedVerification === 'SOURCE_BACKED')).toBe(true);
    expect((env.engine.working(id) as any).priorWork.dossier).toMatch(/PRIOR WORK ON/);
    expect(env.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM hg_nodes WHERE research_id = ? AND kind = 'Lemma'", id)!.n).toBe(2);
    // Starting again or a duplicate statement does not create a second study.
    expect((await d.start(String(c.id), { slots: mockSlots() })).researchId).toBe(id);
  });
  it('confirmed open by an identified source; no route → rejected; duplicates of studies or repo projects are offered instead', async () => {
    const env = setup(defaultRouter);
    upsertProblems(env.store, [{ id: 'fc:mock', source: 'google-deepmind/formal-conjectures', sourceCommit: 'abc', path: 'X.lean', title: 'Odd values of the divisor-sum ratio', statement: 'sigma(n)/n odd for squarefree n', formalStatement: null, domain: 'number-theory', ams: ['11'], status: 'OPEN', references: [], license: 'Apache-2.0', attribution: 'Google DeepMind' }]);
    const d = new MuseDiscovery(env.engine, { search: searchWith([]), verifyIds: false });
    const r = await d.create({}); await d.importAnswer(String(r.id), JSON.stringify({ candidates: [MOCK(), MOCK({ candidateId: 'MOCK-2', title: 'MOCK: no route', statement: 'MOCK problem with no route at all, for testing rejection.', initialLemmas: [], techniques: [] })] }));
    await d.verifyAll(String(r.id));
    const [a, b] = d.candidates(String(r.id));
    expect(a!.lit_status).toBe('CONFIRMED_OPEN');
    expect(b!.status).toBe('REJECTED'); expect(String(b!.reject_reason)).toMatch(/No plausible initial research route/);
    expect(Number(a!.total)).toBeGreaterThan(0);
    env.engine.create({ title: 'MOCK: Odd values of the divisor-sum ratio', statement: 'something else' }, { slots: mockSlots() });
    expect((await d.start(String(a!.id), { slots: mockSlots() })).duplicateOf?.kind).toBe('study');
    const repo = [{ id: 'A000203', title: 'MOCK: Odd values of the divisor-sum ratio (repo)', conjecture: 'x', key: 'Owner/r#a000203' }];
    expect(d.duplicateOf(a!.candidate, repo)?.kind).toBe('study');
  });
  it('auto select starts only an eligible candidate above the threshold', async () => {
    const env = setup(defaultRouter);
    const d = new MuseDiscovery(env.engine, { search: searchWith([]), verifyIds: false });
    const r = await d.create({}); await d.importAnswer(String(r.id), JSON.stringify({ candidates: [MOCK()] }));
    await d.verifyAll(String(r.id));
    expect((await d.autoSelect(String(r.id), { slots: mockSlots(), minScore: 0.99 })).started).toBeUndefined();
    const res = await d.autoSelect(String(r.id), { slots: mockSlots(), minScore: 0.1 });
    expect(res.started).toMatch(/^res_/);
    await new Promise((x) => setTimeout(x, 50)); env.engine.pause(res.started!);
  });
});

describe('entry-point API', () => {
  it('discovery and problem-index routes work through the local API; recovery refuses to continue without a report', async () => {
    const { createApp } = await import('../src/server/app.ts');
    const env = setup(defaultRouter);
    const app = createApp(env.engine);
    const H = { host: '127.0.0.1:4747' }; const J = { ...H, 'content-type': 'application/json' };
    const created = await (await app.request('/api/v1/discovery/requests', { method: 'POST', headers: J, body: JSON.stringify({ automatic: true, count: 2 }) })).json() as { id: string; status: string };
    expect(created.status).toBe('WAITING_MANUAL');
    const prompt = await (await app.request(`/api/v1/discovery/requests/${created.id}/prompt`, { headers: H })).text();
    expect(prompt).toMatch(/Find 2 candidate research problems/);
    const imp = await (await app.request(`/api/v1/discovery/requests/${created.id}/import`, { method: 'POST', headers: J, body: JSON.stringify({ answer: JSON.stringify({ candidates: [MOCK()] }) }) })).json() as { status: string };
    expect(imp.status).toBe('IMPORTED');
    const list = await (await app.request('/api/v1/discovery/requests', { headers: H })).json() as Array<{ candidates: number }>;
    expect(list[0]!.candidates).toBe(1);
    const probs = await (await app.request('/api/v1/discovery/problems', { headers: H })).json() as { stats: { total: number } };
    expect(probs.stats.total).toBe(0);
    const cont = await app.request('/api/v1/recovery/continue', { method: 'POST', headers: J, body: JSON.stringify({ repo: 'Owner/r', branch: 'main', projectKey: 'Owner/r#x' }) });
    expect(cont.status).toBe(400); expect(((await cont.json()) as { error: string }).error).toMatch(/Scan the repository first/);
  });
});
