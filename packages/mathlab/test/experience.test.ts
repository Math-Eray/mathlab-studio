/** Persistent mathematical experience library: distillation, Markdown projection, retrieval, revocation, bundles. */
import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, defaultRouter, mockSlots } from './testkit.ts';
import { ResearchHypergraph } from '../src/memory/hypergraph.ts';
import { ExperienceLibrary, TRUSTED } from '../src/experience/library.ts';
import { distillResearch } from '../src/experience/distill.ts';
import { writeMemoryMarkdown, parseMarkdownEntries, mergeEntries } from '../src/experience/markdown.ts';
import { exportMemoryBundle, importMemoryBundle } from '../src/experience/bundle.ts';
import { experienceContextItems, EXPERIENCE_ENTRY_CAP, ExperienceService } from '../src/experience/service.ts';
import { MemoryStore } from '../src/memory/db.ts';
import { estimateTokens, sha256 } from '../src/util/core.ts';
import { runProcess } from '../src/util/system.ts';

const SIGMA = 'For every odd prime p and k >= 1, sigma(p^k) is coprime to p.';

function studyWithGraph() {
  const env = setup(defaultRouter);
  const id = env.engine.create({ title: 'Divisor sums of prime powers', statement: 'Study sigma(n) for prime powers n = p^k in number theory.' }, { slots: mockSlots() });
  const g = new ResearchHypergraph(env.store, id);
  const lemma = g.addNode({ kind: 'Lemma', label: 'L-coprime', statement: SIGMA, direct: { level: 'FORMAL', ref: 'lean:coprime_sigma' } }).id;
  const reviewed = g.addNode({ kind: 'Lemma', label: 'L-parity', statement: 'sigma(p^k) is odd iff k is even, for an odd prime p.', direct: { level: 'REVIEWED', ref: 'review:1' } }).id;
  const claim = g.addNode({ kind: 'Lemma', label: 'L-claim', statement: 'An unreviewed model claim about sigma.', direct: { level: 'MODEL_CLAIM' } }).id;
  const thm = g.addNode({ kind: 'Theorem', label: 'T-main', statement: 'sigma(p^k) = (p^(k+1)-1)/(p-1) is coprime to p and odd iff k even.' }).id;
  g.addRoute({ target: thm, premises: [lemma, reviewed], label: 'combine', step: { level: 'REVIEWED' } });
  return { ...env, id, g, nodes: { lemma, reviewed, claim, thm } };
}

describe('experience distillation', () => {
  it('turns established hypergraph results into entries with status from evidence, idempotently', () => {
    const { store, id, nodes } = studyWithGraph();
    const lib = new ExperienceLibrary(store);
    const r1 = distillResearch(store, id, lib);
    expect(r1.created.length).toBeGreaterThanOrEqual(3);
    const byNode = (n: string) => lib.list({ research: id }).find((e) => e.nodeId === n);
    expect(byNode(nodes.lemma)?.verification).toBe('FORMALLY_VERIFIED');
    expect(byNode(nodes.reviewed)?.verification).toBe('RIGOROUS_PROOF_REVIEWED');
    expect(byNode(nodes.claim)).toBeUndefined(); // a bare model claim is never distilled as a result
    expect(byNode(nodes.thm)?.category).toBe('theorem');
    expect(byNode(nodes.lemma)?.id).toMatch(/^EXP-NT-\d{4}$/);
    expect(byNode(nodes.lemma)?.evidence).toMatchObject({ researchId: id, nodeId: nodes.lemma, level: 'FORMAL' });
    // Re-running without changes creates nothing new (batched, deterministic, no model calls).
    const r2 = distillResearch(store, id, lib);
    expect(r2.created).toEqual([]); expect(r2.versioned).toEqual([]);
  });

  it('a changed evidence level creates a new version and keeps the old one', () => {
    const { store, id, g, nodes } = studyWithGraph();
    const lib = new ExperienceLibrary(store);
    distillResearch(store, id, lib);
    g.setDirectEvidence(nodes.reviewed, 'COMPUTATIONAL');
    const r = distillResearch(store, id, lib);
    expect(r.versioned.length).toBeGreaterThanOrEqual(1);
    const e = lib.list({ research: id }).find((x) => x.nodeId === nodes.reviewed)!;
    expect(e.version).toBe(2); expect(e.verification).toBe('EXACT_COMPUTATION');
    expect(lib.versions(e.id).map((v) => v.version)).toContain(1);
  });

  it('the service batches events into one distillation', async () => {
    const { store, id, engine } = studyWithGraph();
    const svc = new ExperienceService(store, { delayMs: 20 }).attach(engine);
    for (let i = 0; i < 5; i++) engine.event(id, 'review.saved', { i });
    await new Promise((r) => setTimeout(r, 80));
    expect(svc.reports).toHaveLength(1);
  });
});

describe('Markdown projection', () => {
  it('writes the library with stable IDs, hashes and a manifest; entries parse back', () => {
    const { store, id, home } = studyWithGraph();
    const lib = new ExperienceLibrary(store); distillResearch(store, id, lib);
    const dir = join(home, 'research-memory');
    const out = writeMemoryMarkdown(store, dir, lib);
    for (const f of ['INDEX.md', 'MATHEMATICAL_KNOWLEDGE.md', 'MANIFEST.json', 'experiences.json', `projects/${id}/STATE.json`, `projects/${id}/VERIFIED_LEMMAS.md`, 'domains/number-theory.md']) expect(existsSync(join(dir, f)), f).toBe(true);
    const man = JSON.parse(readFileSync(join(dir, 'MANIFEST.json'), 'utf8'));
    expect(man.schemaVersion).toBe(1);
    for (const [f, h] of Object.entries(man.files as Record<string, string>)) expect(sha256(readFileSync(join(dir, f))), f).toBe(h);
    const parsed = parseMarkdownEntries(readFileSync(join(dir, 'MATHEMATICAL_KNOWLEDGE.md'), 'utf8'));
    const ids = lib.list({ research: id }).filter((e) => ['theorem', 'lemma'].includes(e.category)).map((e) => e.id);
    expect(parsed.map((p) => p.id).sort()).toEqual(ids.sort());
    expect(out.entries).toBe(lib.list({ includeRevoked: true }).length);
    // Regenerating gives byte-identical files (a projection, not a second source of truth).
    const before = readFileSync(join(dir, 'MATHEMATICAL_KNOWLEDGE.md'), 'utf8');
    writeMemoryMarkdown(store, dir, lib);
    expect(readFileSync(join(dir, 'MATHEMATICAL_KNOWLEDGE.md'), 'utf8')).toBe(before);
  });
});

describe('cross-project retrieval for model context', () => {
  it('returns other projects’ entries labelled TRUSTED or LEAD, bounded, with sources, excluding the current study', () => {
    const { store, id, engine } = studyWithGraph();
    const lib = new ExperienceLibrary(store); distillResearch(store, id, lib);
    const other = engine.create({ title: 'Odd perfect numbers and sigma', statement: 'Is sigma(p^k) coprime to p for every odd prime p?' }, { slots: mockSlots() });
    const items = experienceContextItems(lib, { researchId: other, statement: 'sigma(p^k) coprime to p for odd prime p', domains: ['number theory'] });
    expect(items.length).toBeGreaterThan(0);
    expect(items[0]!.text).toMatch(/^\[TRUSTED FORMALLY_VERIFIED\]/);
    expect(items.every((x) => /^experience:EXP-[A-Z]{2}-\d{4}@v\d+$/.test(x.source))).toBe(true);
    const lead = items.find((x) => x.text.includes('sigma(p^k) is odd'));
    if (lead) expect(lead.text).toMatch(/^\[LEAD RIGOROUS_PROOF_REVIEWED/);
    // Usage is recorded; the current study's own entries are excluded.
    expect(lib.uses(items[0]!.id)[0]).toMatchObject({ research_id: other });
    expect(experienceContextItems(lib, { researchId: id, statement: SIGMA })).toHaveLength(0);
  });

  it('respects the token budget and the entry cap', () => {
    const { store } = setup(defaultRouter);
    const lib = new ExperienceLibrary(store);
    for (let i = 0; i < 30; i++) lib.upsert({ key: `k${i}`, title: `Prime lemma ${i}`, category: 'lemma', domain: 'number-theory', tags: ['prime'], sourceResearch: 'res_src', sourceTitle: 'src', statement: `Lemma ${i}: every prime p > ${i} satisfies a long condition ${'x'.repeat(400)}`, conditions: '', method: '', justification: '', limitations: '', related: [], sources: [], verification: 'FORMALLY_VERIFIED', evidence: {}, leanTheorem: null, origin: 'manual', nodeId: null });
    const small = experienceContextItems(lib, { researchId: 'res_x', statement: 'every prime p', budgetTokens: 300 });
    expect(small.reduce((a, x) => a + estimateTokens(x.text) + 12, 0)).toBeLessThanOrEqual(300);
    const big = experienceContextItems(lib, { researchId: 'res_x', statement: 'every prime p', budgetTokens: 100_000 });
    expect(big.length).toBeLessThanOrEqual(EXPERIENCE_ENTRY_CAP);
    expect(big.reduce((a, x) => a + estimateTokens(x.text) + 12, 0)).toBeLessThanOrEqual(1500);
  });

  it('a real study gets experience as untrusted data and never personal memory', async () => {
    const { store, id, engine, home } = studyWithGraph();
    distillResearch(store, id, new ExperienceLibrary(store));
    // Plant personal-memory files where assistants usually keep them; the engine must never read them.
    process.env.HOME = home;
    mkdirSync(join(home, '.claude', 'personal-memory'), { recursive: true });
    writeFileSync(join(home, '.claude', 'CLAUDE.md'), 'PERSONAL-MEMORY-CANARY About the user (migrated by ctxport)');
    writeFileSync(join(home, '.claude', 'personal-memory', 'MEMORY.md'), 'PERSONAL-MEMORY-CANARY');
    const env2 = { engine, mocks: (engine as any).registry };
    const b = engine.create({ title: 'Coprimality of sigma at odd prime powers', statement: 'Prove that sigma(p^k) is coprime to p for every odd prime p and k >= 1.' }, { slots: mockSlots(), mode: 'exploratory' });
    await engine.run(b);
    const calls = ['mock-gpt', 'mock-gemini', 'mock-claude'].flatMap((m) => (env2.mocks.get(m) as any).calls as Array<{ prompt: string }>);
    const withExp = calls.filter((c) => c.prompt.includes('source="experience:EXP-'));
    expect(withExp.length).toBeGreaterThan(0);
    for (const c of calls) { expect(c.prompt).not.toContain('PERSONAL-MEMORY-CANARY'); expect(c.prompt).not.toMatch(/ctxport/i); }
    // Experience sits inside an untrusted block.
    const m = /<untrusted_document source="experience:[^"]+">\n\[(TRUSTED|LEAD)/.exec(withExp[0]!.prompt);
    expect(m).not.toBeNull();
  }, 60_000);
});

describe('revocation', () => {
  it('keeps history, refutes the entry, flags dependants and re-evaluates the hypergraph', () => {
    const { store, id, g, nodes } = studyWithGraph();
    const lib = new ExperienceLibrary(store); distillResearch(store, id, lib);
    const lemma = lib.list({ research: id }).find((e) => e.nodeId === nodes.lemma)!;
    const thm = lib.list({ research: id }).find((e) => e.nodeId === nodes.thm)!;
    expect(g.isEstablished(nodes.thm)).toBe(true);
    const r = lib.revoke(lemma.id, 'Lean proof used a wrong definition of sigma');
    const after = lib.get(lemma.id)!;
    expect(after.verification).toBe('REFUTED'); expect(after.revokedAt).toBeTruthy();
    expect(lib.versions(lemma.id).some((v) => v.verification === 'FORMALLY_VERIFIED')).toBe(true);
    expect(r.flagged).toContain(thm.id);
    expect(lib.get(thm.id)!.needsReview).toBe(true);
    expect(g.isEstablished(nodes.thm)).toBe(false); // the hypergraph no longer derives the theorem
    // Revoked entries are never offered as context and a later distill does not resurrect them.
    distillResearch(store, id, lib);
    expect(lib.get(lemma.id)!.verification).toBe('REFUTED');
    expect(lib.retrieve({ text: SIGMA }).some((e) => e.id === lemma.id)).toBe(false);
  });
});

describe('import never trusts conclusions', () => {
  it('merged entries without matching local evidence become UNVERIFIED leads', () => {
    const { store } = setup(defaultRouter);
    const rep = mergeEntries(store, [{ id: 'EXP-NT-0001', key: 'x', title: 'Imported claim', category: 'theorem', domain: 'number-theory', statement: 'Every even number > 2 is a sum of two primes.', verification: 'FORMALLY_VERIFIED', tags: [], evidence: {} } as never]);
    expect(rep.imported).toHaveLength(1);
    const e = new ExperienceLibrary(store).list({})[0]!;
    expect(e.verification).toBe('UNVERIFIED'); expect(e.claimedVerification).toBe('FORMALLY_VERIFIED'); expect(TRUSTED.has(e.verification)).toBe(false);
  });

  it('bundle round trip: integrity check, research restored paused with downgraded evidence, tampering rejected', async () => {
    const { store, id, home, nodes } = studyWithGraph();
    distillResearch(store, id, new ExperienceLibrary(store));
    const zip = join(home, 'mathlab-research-memory.zip');
    const ex = await exportMemoryBundle(store, zip);
    expect(ex.entries).toBeGreaterThan(0);
    const store2 = new MemoryStore(join(home, 'fresh.db'));
    const rep = await importMemoryBundle(store2, zip);
    expect(rep.ok).toBe(true); expect(rep.researchRestored).toEqual([id]); expect(rep.downgradedNodes).toBeGreaterThan(0);
    expect(store2.get<{ state: string }>('SELECT state FROM research WHERE id = ?', id)!.state).toBe('PAUSED');
    expect(store2.get<{ level: string }>('SELECT level FROM hg_nodes WHERE id = ?', nodes.lemma)!.level).toBe('MODEL_CLAIM');
    const lib2 = new ExperienceLibrary(store2);
    expect(lib2.list({}).every((e) => !TRUSTED.has(e.verification))).toBe(true);
    // Importing again finds duplicates, not new entries.
    const again = await importMemoryBundle(store2, zip);
    expect(again.experiences!.imported).toHaveLength(0);
    // A tampered bundle is rejected before anything is written.
    const dir = join(home, 'tamper'); mkdirSync(dir);
    await runProcess('/usr/bin/unzip', ['-q', zip, '-d', dir]);
    writeFileSync(join(dir, 'research-memory', 'INDEX.md'), 'tampered');
    const bad = join(home, 'bad.zip');
    await runProcess('/usr/bin/zip', ['-q', '-r', bad, '.'], { cwd: dir });
    const store3 = new MemoryStore(join(home, 'third.db'));
    const r3 = await importMemoryBundle(store3, bad);
    expect(r3.ok).toBe(false); expect(r3.problems.join(' ')).toMatch(/hash mismatch: research-memory\/INDEX.md/);
    expect(store3.get('SELECT 1 FROM research')).toBeUndefined();
  });
});
