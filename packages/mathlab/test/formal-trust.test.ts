/** Phase 4b — Lean statement-context guard, formal equivalence, blind back-translation, independent formalization,
 *  human confirmation basis, verification certificate. */
import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { leanBinary, statementContextIssues, verifyLean } from '../src/tools/lean.ts';
import { theoremToProp, checkEquivalence } from '../src/tools/lean-equivalence.ts';
import { verificationCertificate } from '../src/export/certificate.ts';
import { setup, defaultRouter, type Router } from './testkit.ts';

const LOCKED = 'theorem mathlab_main (n : Nat) (h : 1 ≤ n) : 0 < n';
// Same resolution as the code under test (PATH, MATHLAB_LEAN_BIN, ~/.elan/bin), so "no Lean" tests never run against a real Lean.
const hasLean = (await leanBinary()) !== null;

describe('statement-context guard', () => {
  const rules = (src: string) => statementContextIssues(src, LOCKED).map((i) => i.rule);
  it('accepts an ordinary proof file (helpers after the theorem with unrelated names are fine)', () => {
    expect(rules(`${LOCKED} := by omega\n\ntheorem helper (m : Nat) : m + 0 = m := by simp\n`)).toEqual([]);
  });
  it('rejects hidden hypotheses, auto-implicit, instances and definition substitution', () => {
    expect(rules(`variable (hx : False)\n${LOCKED} := by omega`)).toEqual(['hidden-variable']);
    expect(rules(`set_option autoImplicit true\n${LOCKED} := by omega`)).toEqual(['auto-implicit']);
    expect(rules(`instance : LT Nat := ⟨fun _ _ => True⟩\n${LOCKED} := by omega`)).toEqual(['pre-statement-instance']);
    expect(rules(`attribute [simp] Nat.lt_irrefl\n${LOCKED} := by omega`)).toEqual(['pre-statement-attribute']);
    expect(rules(`def Nat (x : Type) := x\n${LOCKED} := by omega`)).toEqual(['definition-substitution']);
    // comments are ignored
    expect(rules(`-- variable (hx : False)\n/- instance : X -/\n${LOCKED} := by omega`)).toEqual([]);
  });
  it('verifyLean stops at the guard before running Lean', async () => {
    const rep = await verifyLean(mkdtempSync(join(tmpdir(), 'ml-guard-')), `variable (hx : False)\n${LOCKED} := by omega\n`, LOCKED, { trustedAxioms: [] });
    expect(rep.ok).toBe(false);
    expect(rep.stage).toBe('guard');
    expect(rep.guardIssues.map((i) => i.rule)).toContain('hidden-variable');
  });
});

describe('formal equivalence', () => {
  it('turns a theorem header into a closed proposition', () => {
    expect(theoremToProp(LOCKED)).toBe('∀ (n : Nat) (h : 1 ≤ n), 0 < n');
    expect(theoremToProp('theorem mathlab_main : ∀ n : Nat, n + 0 = n := by simp')).toBe('∀ n : Nat, n + 0 = n');
    expect(theoremToProp('theorem mathlab_main {α : Type} [inst : Inhabited α] (x : α) : x = x')).toBe('∀ {α : Type} [inst : Inhabited α] (x : α), x = x');
    expect(theoremToProp('theorem other (n : Nat) : n = n')).toBeNull();
  });
  it('identical statements need no Lean; different ones without Lean report NO_LEAN', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ml-eq-'));
    expect((await checkEquivalence(LOCKED, `${LOCKED.replace(/ /g, '  ')}`, { workDir: dir, trustedAxioms: [] })).status).toBe('IDENTICAL');
    if (!hasLean) expect((await checkEquivalence(LOCKED, 'theorem mathlab_main (n : Nat) : 1 ≤ n → 0 < n', { workDir: dir, trustedAxioms: [] })).status).toBe('NO_LEAN');
  });
  it.skipIf(!hasLean)('real Lean proves curried and uncurried forms equivalent, and does not prove a weaker statement equivalent', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ml-eq-real-'));
    const eq = await checkEquivalence(LOCKED, 'theorem mathlab_main (n : Nat) : 1 ≤ n → 0 < n', { workDir: dir, trustedAxioms: ['propext', 'Classical.choice', 'Quot.sound'] });
    expect(eq.status).toBe('PROVED_EQUIVALENT');
    // A narrowed statement is also TRUE, and two true propositions are logically equivalent: automation could "prove" the
    // equivalence by proving both sides. That must not count (found when this test first ran with real Lean).
    const weaker = await checkEquivalence(LOCKED, 'theorem mathlab_main (n : Nat) (h : 2 ≤ n) : 0 < n', { workDir: dir, trustedAxioms: ['propext', 'Classical.choice', 'Quot.sound'] });
    expect(weaker.status).toBe('TRIVIAL');
    expect(weaker.trivialSides!.length).toBeGreaterThan(0);
    // two different, non-trivial statements (neither provable by automation): not equivalent, not proved
    const hard = 'theorem mathlab_main (f : Nat → Nat) (h : ∀ x, f (f x) = x) : ∀ y, ∃ x, f x = y';
    const other = 'theorem mathlab_main (f : Nat → Nat) (h : ∀ x, f (f x) = x) : ∀ x y, f x = f y → x = y';
    expect((await checkEquivalence(hard, other, { workDir: dir, trustedAxioms: ['propext', 'Classical.choice', 'Quot.sound'] })).status).toBe('NOT_PROVED');
  }, 300_000);
});

describe('alignment in the engine', () => {
  const problem = { title: 'positivity', statement: 'For every natural number n ≥ 1, n is positive.' };
  const lean = (over: Partial<Record<string, unknown>> = {}): { router: Router; prompts: Record<string, string[]> } => {
    const prompts: Record<string, string[]> = {};
    const router: Router = (node, slot, call, prompt) => {
      (prompts[node] ??= []).push(`${slot}|${prompt}`);
      if (node in over) return typeof over[node] === 'function' ? (over[node] as (p: string) => unknown)(prompt) : over[node];
      switch (node) {
        case 'PLANNING': return { ...(defaultRouter(node, slot, call, prompt) as object), needsLean: true };
        case 'FORMALIZE_STATEMENT': case 'FORMALIZE_STATEMENT_2': return { leanStatement: LOCKED, usesMathlib: false, notes: '' };
        case 'STATEMENT_ALIGNMENT': case 'REVERSE_ALIGNMENT': case 'FORMAL_CROSS_CHECK': return { aligned: true, differences: [], strengthRelation: 'EQUIVALENT' };
        case 'REVERSE_TRANSLATION': return { translation: 'for every natural number n with 1 ≤ n, 0 < n', quantifiers: ['n ∈ ℕ'], hypotheses: ['1 ≤ n'], conclusion: '0 < n' };
        default: return defaultRouter(node, slot, call, prompt);
      }
    };
    return { router, prompts };
  };
  const runUntilProving = async (router: Router, cfg: Record<string, unknown> = {}) => {
    const s = setup(router); const id = s.engine.create(problem, { slots: s.slots, ...cfg } as never);
    const state = await s.engine.run(id);
    return { ...s, id, state, w: s.engine.working(id), events: s.store.all<{ type: string; payload_json: string }>('SELECT type, payload_json FROM events WHERE research_id = ? ORDER BY seq', id) };
  };

  it('the back-translation is written by a different provider that never sees the original statement', async () => {
    const { router, prompts } = lean();
    const r = await runUntilProving(router);
    expect(r.w.formal?.aligned).toBe(true);
    expect(r.w.formal?.alignment?.checks.map((c) => c.check)).toEqual(['ai-comparison', 'blind-back-translation']);
    expect(r.w.formal?.alignment?.basis).toMatch(/AI judgement/);
    const [tslot, tprompt] = prompts.REVERSE_TRANSLATION![0]!.split('|');
    expect(tprompt).not.toContain(problem.statement);
    expect(tprompt).toContain(LOCKED);
    const slots = r.engine.config(r.id).slots;
    const prov = (s: string) => slots.find((x) => x.slot === s)!.provider;
    expect(prov(tslot!)).not.toBe(prov('formalizer'));
    expect(prov(tslot!)).not.toBe(prov('reviewer:claude'));
  });

  it('a back-translation that differs stops the research for a person even though the first comparison said EQUIVALENT', async () => {
    const { router } = lean({ REVERSE_ALIGNMENT: { aligned: false, differences: ['the formal statement allows n = 0'], strengthRelation: 'DIFFERENT' } });
    const r = await runUntilProving(router);
    expect(r.state).toBe('WAITING_FOR_HUMAN');
    expect(r.engine.research(r.id).status_note).toMatch(/blind-back-translation: DIFFERENT: the formal statement allows n = 0/);
    // a person confirms: the basis is recorded as human, and the label qualifier follows
    await r.engine.humanAction(r.id, { type: 'confirm-statement' });
    expect(r.engine.working(r.id).formal?.alignment?.basis).toBe('confirmed by a person');
  });

  it('ai-single keeps the v1 single comparison', async () => {
    const { router, prompts } = lean();
    const r = await runUntilProving(router, { formalAlignment: 'ai-single' });
    expect(prompts.REVERSE_TRANSLATION).toBeUndefined();
    expect(r.w.formal?.alignment?.checks.map((c) => c.check)).toEqual(['ai-comparison']);
  });

  it('independent formalization: identical → accepted without a cross-check; different (no Lean here) → AI cross-check decides', async () => {
    const same = lean();
    const a = await runUntilProving(same.router, { independentFormalization: true });
    expect(a.w.formal?.alignment?.checks.at(-1)).toMatchObject({ check: 'independent-formalization', equivalent: true, detail: 'identical statement' });
    expect(same.prompts.FORMAL_CROSS_CHECK).toBeUndefined();
    expect(a.store.all("SELECT 1 FROM actions WHERE research_id = ? AND name = 'LEAN_EQUIVALENCE'", a.id)).toHaveLength(1);

    const diff = lean({ FORMALIZE_STATEMENT_2: { leanStatement: 'theorem mathlab_main (n : Nat) : 1 ≤ n → 0 < n', usesMathlib: false, notes: '' }, FORMAL_CROSS_CHECK: { aligned: false, differences: ['B is curried'], strengthRelation: 'UNCLEAR' } });
    const b = await runUntilProving(diff.router, { independentFormalization: true });
    if (!hasLean) {
      expect(b.state).toBe('WAITING_FOR_HUMAN');
      expect(b.engine.research(b.id).status_note).toMatch(/independent-formalization: Lean: NO_LEAN; AI cross-check: UNCLEAR/);
    }
  });
});

describe('verification certificate', () => {
  it('certifies the formal statement and states the alignment basis separately; its hash covers the content', () => {
    const c = verificationCertificate({ id: 'res_x', statement: 's', statement_hash: 'h' }, { formal: { statement: LOCKED, hash: 'fh', alignment: { checks: [], basis: 'confirmed by a person' } } },
      { fileHash: 'f', statementHash: 'sh', toolchain: 'leanprover/lean4:v4.36.0', leanVersion: 'Lean 4.36.0', axioms: ['propext'], isolation: 'seatbelt', verifiedAt: '2026-12-01T00:00:00Z' }, ['propext']);
    expect(c.doesNotCertify).toMatch(/natural-language/);
    expect(c.alignment.basis).toBe('confirmed by a person');
    const { certificateHash, ...body } = c;
    expect(certificateHash).toHaveLength(64);
    expect(certificateHash).not.toBe(verificationCertificate({ id: 'res_x', statement: 's', statement_hash: 'h' }, { formal: { statement: LOCKED, hash: 'fh' } }, { ...body, fileHash: 'g' } as never, ['propext']).certificateHash);
  });
});
