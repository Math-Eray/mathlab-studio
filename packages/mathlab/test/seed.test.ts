/** Research-memory bootstrap pieces (fixtures only; the real import is run with `mathlab memory seed`). */
import { describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, defaultRouter } from './testkit.ts';
import { leanDocTheorems, contamination, formalConjectureProblems, auditSource } from '../src/experience/seed/bootstrap.ts';
import { mergeEntries } from '../src/experience/markdown.ts';
import { ExperienceLibrary } from '../src/experience/library.ts';
import { experienceContextItems } from '../src/experience/service.ts';
import { searchProblems } from '../src/discovery/problem-index.ts';
import { upsertProblems } from '../src/discovery/problem-index.ts';

describe('seed extraction', () => {
  it('finds documented theorems with fully qualified names (incl. unicode namespaces) and skips private ones', () => {
    const src = ['namespace Pell', '', 'namespace Solution₁', '/-- The norm is one. -/', 'theorem prop (a : Nat) : a = a := rfl', '', 'end Solution₁', '', '/-- Hidden. -/', 'private theorem secret : True := trivial', '', 'theorem undocumented : True := trivial', '', '/-- Root level. -/', '@[simp] theorem _root_.Nat.foo : True := trivial', 'end Pell'].join('\n');
    expect(leanDocTheorems(src).map((t) => [t.name, t.doc])).toEqual([['Pell.Solution₁.prop', 'The norm is one.'], ['Nat.foo', 'Root level.']]);
  });
  it('quarantines items that overlap evaluation problems or name a benchmark', () => {
    const hits = contamination([
      { key: 'a', text: 'Compute the sum of the first 100 positive integers using the triangular number formula' },
      { key: 'b', text: 'Results on IMO-ProofBench hard problems' }, { key: 'c', text: 'Every finite group of prime order is cyclic' },
    ], [{ id: 'intro-01', text: 'Compute the sum of the first 100 positive integers.' }]);
    expect(hits.get('a')).toMatch(/overlaps evaluation problem intro-01/); expect(hits.get('b')).toMatch(/benchmark/); expect(hits.has('c')).toBe(false);
  });
  it('indexes formal-conjectures research problems only (open/solved), never test or API statements', () => {
    const { home } = setup(defaultRouter); const dir = join(home, 'fc'); mkdirSync(join(dir, 'FormalConjectures', 'ErdosProblems'), { recursive: true });
    writeFileSync(join(dir, 'FormalConjectures', 'ErdosProblems', '1.lean'), ['/-! # Erdős Problem 1', '*Reference:* [erdosproblems.com/1](https://www.erdosproblems.com/1) -/', '/-- Is it true that X? -/', '@[category research open, AMS 11]', 'theorem erdos_1 : answer(sorry) ↔ True := by', '  sorry', '', '@[category test, AMS 11]', 'theorem erdos_1_test : True := by trivial', '', '/-- Solved variant. -/', '@[category research solved, AMS 5]', 'theorem erdos_1_variant : True := by', '  trivial'].join('\n'));
    const r = formalConjectureProblems(dir, 'abc');
    expect(r.problems.map((p) => [p.status, p.domain, p.statement])).toEqual([['OPEN', 'number-theory', 'Is it true that X?'], ['SOLVED', 'combinatorics', 'Solved variant.']]);
    expect(r.skipped).toEqual({ test: 1 });
    const env = setup(defaultRouter); upsertProblems(env.store, r.problems);
    expect(searchProblems(env.store, { text: 'Erdős Problem', status: 'OPEN' })).toHaveLength(1);
    expect(new ExperienceLibrary(env.store).list({})).toHaveLength(0); // problems never become experience entries
  });
  it('rejects a source without a licence', async () => {
    const { home } = setup(defaultRouter); process.env.MATHLAB_SEED_SOURCES = home;
    mkdirSync(join(home, 'sjtuytc_ResearchMathAgent'), { recursive: true }); writeFileSync(join(home, 'sjtuytc_ResearchMathAgent', 'README.md'), '[![License](x)](LICENSE)');
    const a = await auditSource({ id: 'research-math-agent', repo: 'sjtuytc/ResearchMathAgent', dir: () => join(home, 'sjtuytc_ResearchMathAgent'), kind: 'agent' });
    expect(a.decision).toBe('reject'); expect(a.spdx).toEqual([]);
    delete process.env.MATHLAB_SEED_SOURCES;
  });
});

describe('seed import and isolation', () => {
  const entry = (key: string, verification = 'FORMALLY_VERIFIED') => ({ key, title: `Prime theorem ${key}`, category: 'theorem' as const, domain: 'number-theory', statement: `Every prime p satisfies property ${key}`, verification: verification as never, tags: [], evidence: {} });
  it('only entries Lean-checked here keep FORMALLY_VERIFIED; the rest are unverified leads', () => {
    const { store } = setup(defaultRouter); const lib = new ExperienceLibrary(store);
    const rep = mergeEntries(store, [entry('seed|a'), entry('seed|b')], lib, { origin: 'seed', locallyVerified: new Set(['seed|a']) });
    expect(rep.imported).toHaveLength(2); expect(rep.downgraded).toEqual(['Prime theorem seed|b']);
    const byKey = Object.fromEntries(lib.list({}).map((e) => [e.key, e]));
    expect(byKey['seed|a']!.verification).toBe('FORMALLY_VERIFIED'); expect(byKey['seed|a']!.origin).toBe('seed');
    expect(byKey['seed|b']!.verification).toBe('UNVERIFIED'); expect(byKey['seed|b']!.claimedVerification).toBe('FORMALLY_VERIFIED');
    // Re-running is a no-op.
    expect(mergeEntries(store, [entry('seed|a'), entry('seed|b')], lib, { origin: 'seed', locallyVerified: new Set(['seed|a']) }).unchanged).toBe(2);
  });
  it('the clean-eval profile never sees seed knowledge; the default profile does', () => {
    const { store } = setup(defaultRouter); const lib = new ExperienceLibrary(store);
    mergeEntries(store, [entry('seed|a')], lib, { origin: 'seed', locallyVerified: new Set(['seed|a']) });
    const q = { researchId: 'res_x', statement: 'Every prime p satisfies property' };
    expect(experienceContextItems(lib, q).length).toBe(1);
    expect(experienceContextItems(lib, { ...q, profile: 'clean-eval' })).toEqual([]);
  });
  it('domain alone no longer makes an unrelated entry relevant', () => {
    const { store } = setup(defaultRouter); const lib = new ExperienceLibrary(store);
    mergeEntries(store, [entry('seed|a'), { ...entry('seed|z'), statement: 'Quadratic reciprocity for Jacobi symbols', title: 'QR' }], lib, { origin: 'seed' });
    const hits = lib.retrieve({ text: 'property of every prime', domain: 'number-theory' });
    expect(hits.map((h) => h.key)).toEqual(['seed|a']);
  });
});
