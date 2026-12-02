/**
 * Task A — mechanical checks are programmatic:
 *  - the verification box / Lean appendix are rendered from the Lean run through fixed templates;
 *  - quoted Lean statements must match the .lean file verbatim, checked before final review;
 *  - final reviewers may not block on program-guaranteed mechanical items;
 *  - review issues already marked resolved cannot be re-raised in other words without new evidence.
 * Includes negative cases that tamper with the hash and with the statement.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import {
  applyReviewRules, checkManuscriptMechanics, fillTemplate, generatedSectionProblems, imitationProblems, leanDeclarations, leanRunFacts,
  MechanicalCheckError, quotedDeclarations, quotedStatementProblems, renderLeanAppendix, renderVerificationBox, type LeanRunFacts,
} from '../src/engine/mechanical.ts';
import { Retriever } from '../src/memory/retrieval.ts';
import { SYSTEM } from '../src/engine/prompts.ts';
import { setup, defaultRouter, manuscript, plan, proof, pass, type Router } from './testkit.ts';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const STATEMENT = 'theorem mathlab_main (n : Nat) (h : 1 ≤ n) : 2 * n ≥ n + 1';
const SOURCE = `-- generated proof\n${STATEMENT} := by\n  omega\n\ntheorem helper (m : Nat) : m + 0 = m := by\n  simp\n`;
const report = (src = SOURCE) => ({ ok: true, stage: 'passed', fileHash: sha(src), statementHash: sha(STATEMENT), theoremName: 'mathlab_main', leanVersion: 'Lean (version 4.36.0, arm64-apple-darwin, commit abc, Release)', toolchain: 'leanprover/lean4:v4.36.0', axioms: ['propext', 'Quot.sound'], verifiedAt: '2026-12-01T05:00:00.000Z', isolation: 'seatbelt' });

function paper(facts: LeanRunFacts | null, body: string, source = SOURCE): string {
  return ['\\begin{document}', renderVerificationBox(facts, 'strict-formal'), body, renderLeanAppendix(facts, source), '\\end{document}'].join('\n');
}

describe('verification box and appendix are generated from the Lean run', () => {
  const facts = leanRunFacts(report(), SOURCE, true)!;

  it('renders every field from the run (full hash, axioms, theorem, version, time)', () => {
    const box = renderVerificationBox(facts, 'strict-formal');
    expect(box).toContain(sha(SOURCE)); // full 64-hex hash, not truncated
    expect(box).toContain('mathlab\\_main');
    expect(box).toContain('Lean (version 4.36.0');
    expect(box).toContain('propext, Quot.sound');
    expect(box).toContain('2026-12-01T05:00:00.000Z');
    expect(box).not.toMatch(/@@[A-Z_]+@@/);
    expect(renderVerificationBox(null, 'exploratory')).toMatch(/NOT formally verified/);
    expect(() => fillTemplate('x @@MISSING@@', {})).toThrow(/MISSING/);
  });

  it('NEGATIVE: a Lean source that does not hash to the recorded file hash is refused', () => {
    expect(() => leanRunFacts(report(), `${SOURCE}\n-- edited after the run`, true)).toThrow(MechanicalCheckError);
    expect(() => leanRunFacts({ ...report(), ok: false, stage: 'compile' }, SOURCE, true)).toThrow(/not a passing run/);
  });

  it('an untouched manuscript passes the check', () => {
    const tex = paper(facts, '\\begin{theorem}x\\end{theorem} The formal statement is \\begin{verbatim}theorem mathlab_main (n : Nat) (h : 1 ≤ n) : 2 * n ≥ n + 1\\end{verbatim}');
    expect(checkManuscriptMechanics({ tex, mode: 'strict-formal', facts, leanSource: SOURCE, lockedStatement: STATEMENT })).toEqual([]);
  });

  it('NEGATIVE: a tampered hash, axiom list or appendix is detected', () => {
    const good = paper(facts, 'body');
    const otherHash = 'f'.repeat(64);
    for (const tex of [
      good.replace(sha(SOURCE), otherHash), // box hash edited
      good.replace('propext, Quot.sound}', 'propext}').replace('propext, Quot.sound\\\\', 'propext\\\\'), // axioms edited
      good.replace('omega', 'decide'), // appendix source edited
      `${good}\n${renderVerificationBox(facts, 'strict-formal')}`, // a second box
    ]) expect(generatedSectionProblems({ tex, mode: 'strict-formal', facts, leanSource: SOURCE }).length, tex.slice(0, 40)).toBeGreaterThan(0);
  });
});

describe('quoted Lean statements must match the .lean file verbatim', () => {
  const facts = leanRunFacts(report(), SOURCE, true)!;
  const check = (body: string) => quotedStatementProblems({ tex: paper(facts, body), mode: 'strict-formal', facts, leanSource: SOURCE, lockedStatement: STATEMENT });

  it('reads declarations from the Lean file and from verbatim / \\texttt quotes', () => {
    expect(leanDeclarations(SOURCE).get('helper')).toBe('theorem helper (m : Nat) : m + 0 = m');
    expect(quotedDeclarations('\\texttt{theorem mathlab\\_main (n : Nat) (h : 1 ≤ n) : 2 * n ≥ n + 1}')[0]).toEqual({ name: 'mathlab_main', header: STATEMENT });
    expect(check('\\texttt{theorem   mathlab\\_main (n : Nat)\n (h : 1 ≤ n) : 2 * n ≥ n + 1}')).toEqual([]); // whitespace-insensitive
    expect(check('The theorem \\texttt{mathlab\\_main} is checked in Lean.')).toEqual([]); // a name alone is not a statement
  });

  it('NEGATIVE: a weakened or altered quoted statement is rejected', () => {
    const p = check('\\begin{verbatim}theorem mathlab_main (n : Nat) (h : 0 ≤ n) : 2 * n ≥ n + 1\\end{verbatim}');
    expect(p).toHaveLength(1);
    expect(p[0]).toMatch(/does not match the Lean file verbatim/);
  });

  it('NEGATIVE: quoting a declaration that is not in the Lean file is rejected', () => {
    expect(check('\\begin{lstlisting}lemma invented (x : Nat) : x = x := rfl\\end{lstlisting}')[0]).toMatch(/not in the verified Lean file/);
  });

  it('the writer may not imitate a generated section', () => {
    expect(imitationProblems('\\fbox{Verification status (generated by MathLab Studio): PASSED}')).toHaveLength(1);
    expect(imitationProblems('% MATHLAB-VERIFICATION-BOX:BEGIN')).toHaveLength(1);
    expect(imitationProblems('\\begin{theorem}x\\end{theorem}')).toEqual([]);
  });
});

describe('review rules', () => {
  const sim = Retriever.similarity;
  const issue = (o: Record<string, unknown>) => ({ id: 'I1', severity: 'MAJOR', category: 'exposition', location: 'Verification box', description: 'The verification box does not give the SHA-256 file hash of the Lean file.', evidence: 'box text', requiredRepair: 'add the file hash', ...o }) as any;

  it('the final-review prompt states that mechanical items are guaranteed by the program', () => {
    expect(SYSTEM['final-reviewer']).toMatch(/generated by the program from the actual Lean run/);
    expect(SYSTEM['final-reviewer']).toMatch(/Do NOT raise CRITICAL or MAJOR issues/);
  });

  it('a MAJOR issue about a mechanical item is recorded as MINOR once the mechanical check passed', () => {
    const r = applyReviewRules({ verdict: 'REVISE', issues: [issue({})], coverage: 'all', summary: '' }, { resolved: [], mechanicalVerified: true, sim });
    expect(r.issues[0]!.severity).toBe('MINOR');
    expect(r.issues[0]!.originalSeverity).toBe('MAJOR');
    expect(r.verdict).toBe('PASS');
    // Not before the program checked it, and never for statement alignment.
    expect(applyReviewRules({ verdict: 'REVISE', issues: [issue({})], coverage: '', summary: '' }, { resolved: [], mechanicalVerified: false, sim }).verdict).toBe('REVISE');
    expect(applyReviewRules({ verdict: 'REVISE', issues: [issue({ category: 'formal-alignment', description: 'The Lean statement (hash ok) drops the hypothesis n ≥ 1.' })], coverage: '', summary: '' }, { resolved: [], mechanicalVerified: true, sim }).verdict).toBe('REVISE');
  });

  it('a resolved issue re-raised in other words is a duplicate; with new concrete evidence it is not', () => {
    const resolved = [{ id: 'iss_old', category: 'edge-case', location: 'Theorem 1', description: 'The base case n = 1 is not verified in the proof of Theorem 1.', evidence: 'The proof starts with the induction step.', requiredRepair: 'Verify the base case n = 1 explicitly.' }];
    const reworded = issue({ category: 'edge-case', location: 'Theorem 1', description: 'In the proof of Theorem 1 the base case n = 1 is never verified.', evidence: 'The proof starts with the induction step.', requiredRepair: 'Verify the base case n = 1 explicitly before the induction.' });
    const r = applyReviewRules({ verdict: 'REVISE', issues: [reworded], coverage: '', summary: '' }, { resolved, mechanicalVerified: true, sim });
    expect(r.issues[0]!.duplicateOf).toBe('iss_old');
    expect(r.verdict).toBe('PASS');
    const withEvidence = { ...reworded, evidence: 'Line 3 of the revised proof reads "for n = 1 we have 3 = 1", which is false: the base case computation is wrong.' };
    const r2 = applyReviewRules({ verdict: 'REVISE', issues: [withEvidence], coverage: '', summary: '' }, { resolved, mechanicalVerified: true, sim });
    expect(r2.issues[0]!.duplicateOf).toBeUndefined();
    expect(r2.verdict).toBe('REVISE');
    // A REJECT is never upgraded.
    expect(applyReviewRules({ verdict: 'REJECT', issues: [reworded], coverage: '', summary: '' }, { resolved, mechanicalVerified: true, sim }).verdict).toBe('REJECT');
  });
});

// ─── Engine integration (mock models, a fake `lean` binary that behaves like a passing kernel check) ──
const problem = { title: 'Doubling', statement: 'Prove that for every integer $n \\ge 1$, $2n \\ge n + 1$.' };
const lockedStatement = STATEMENT;
const leanProof = `${STATEMENT} := by\n  omega\n`;
const goodQuote = `\\section{Formal statement}The Lean statement is \\begin{verbatim}${STATEMENT}\\end{verbatim}`;
let prevLean: string | undefined;
beforeAll(() => {
  const dir = mkdtempSync(join(tmpdir(), 'fake-lean-'));
  const bin = join(dir, 'lean');
  writeFileSync(bin, '#!/bin/sh\nif [ "$1" = "--version" ]; then echo "Lean (version 4.36.0, fake, Release)"; exit 0; fi\nfor f; do :; done\nif /usr/bin/grep -q BAD "$f"; then echo "$f:1:0: error: unsolved goals"; exit 1; fi\necho "\'mathlab_main\' depends on axioms: [propext]"\n');
  chmodSync(bin, 0o755);
  prevLean = process.env.MATHLAB_LEAN_BIN; process.env.MATHLAB_LEAN_BIN = bin;
});
afterAll(() => { if (prevLean === undefined) delete process.env.MATHLAB_LEAN_BIN; else process.env.MATHLAB_LEAN_BIN = prevLean; });

const formalRouter = (over: Partial<Record<string, Router>> = {}): Router => (node, slot, call, prompt) => {
  if (over[node]) return over[node]!(node, slot, call, prompt);
  switch (node) {
    case 'PLANNING': return { ...plan, needsLean: true };
    case 'FORMALIZE_STATEMENT': return { leanStatement: lockedStatement, usesMathlib: false, notes: '' };
    case 'STATEMENT_ALIGNMENT': return { aligned: true, differences: [], strengthRelation: 'EQUIVALENT' };
    case 'REVERSE_TRANSLATION': return { translation: 'the same statement', quantifiers: [], hypotheses: [], conclusion: 'same' };
    case 'REVERSE_ALIGNMENT': return { aligned: true, differences: [], strengthRelation: 'EQUIVALENT' };
    case 'FORMAL_VERIFICATION': return { leanStatement: lockedStatement, leanProof, alignmentNotes: '', usesMathlib: false };
    case 'MANUSCRIPT_GENERATION': return { ...manuscript, latexBody: `${manuscript.latexBody}${goodQuote}` };
    default: return defaultRouter(node, slot, call, prompt);
  }
};

describe('engine: mechanical gate before final review', () => {
  it('a verified run gets a generated box with the full Lean file hash and passes the gate', async () => {
    const { engine, slots, store } = setup(formalRouter());
    const id = engine.create(problem, { slots, mode: 'strict-formal' });
    expect(await engine.run(id)).toBe('WAITING_FOR_HUMAN');
    const w = engine.working(id);
    expect(w.formal?.verified).toBe(true);
    const tex = readFileSync(join(w.manuscript!.dir, 'paper.tex'), 'utf8');
    expect(tex).toContain(sha(leanProof));
    expect(tex).toContain('Verified at:');
    expect(store.all("SELECT * FROM events WHERE research_id = ? AND type = 'mechanical.check_passed'", id).length).toBeGreaterThan(0);
  });

  it('NEGATIVE (statement): a writer who misquotes the Lean statement is sent back before the manuscript is frozen', async () => {
    let writes = 0;
    const { engine, slots, store } = setup(formalRouter({
      MANUSCRIPT_GENERATION: () => (++writes === 1 ? { ...manuscript, latexBody: `${manuscript.latexBody}${goodQuote.replace('(h : 1 ≤ n)', '(h : 0 ≤ n)')}` } : { ...manuscript, latexBody: `${manuscript.latexBody}${goodQuote}` }),
    }));
    const id = engine.create(problem, { slots, mode: 'strict-formal' });
    expect(await engine.run(id)).toBe('WAITING_FOR_HUMAN');
    expect(writes).toBe(2);
    const rejected = store.all<any>("SELECT payload_json FROM events WHERE research_id = ? AND type = 'manuscript.rejected'", id).map((e) => JSON.parse(e.payload_json));
    expect(rejected[0].problems[0]).toMatch(/does not match the Lean file verbatim/);
    expect(engine.working(id).manuscript!.version).toBe(1); // the misquoting draft was never frozen
  });

  it('NEGATIVE (hash): a Lean source changed after the run stops the research before any final reviewer is called', async () => {
    const { engine, slots, mocks } = setup(formalRouter());
    const id = engine.create(problem, { slots, mode: 'strict-formal' });
    engine.on('event', (e: { researchId: string; type: string }) => {
      if (e.researchId !== id || e.type !== 'manuscript.frozen') return;
      const w = engine.working(id); const rep = w.formal!.report as any;
      w.formal!.report = { ...rep, source: rep.source.replace('omega', 'decide') }; // hash no longer matches
      engine.store.saveWorking(id, w);
    });
    expect(await engine.run(id)).toBe('PAUSED');
    expect(engine.research(id).status_note).toMatch(/Lean file hash mismatch/);
    expect(Object.values(mocks).flatMap((m) => m.calls).filter((c) => c.tag?.startsWith('FINAL_REVIEW'))).toHaveLength(0);
  });

  it('NEGATIVE (statement + recomputed hash): a consistently edited Lean file no longer matches the frozen box', async () => {
    const { engine, slots, mocks } = setup(formalRouter());
    const id = engine.create(problem, { slots, mode: 'strict-formal' });
    engine.on('event', (e: { researchId: string; type: string }) => {
      if (e.researchId !== id || e.type !== 'manuscript.frozen') return;
      const w = engine.working(id); const rep = w.formal!.report as any;
      const source = rep.source.replace('(h : 1 ≤ n)', '(h : 2 ≤ n)');
      w.formal!.report = { ...rep, source, fileHash: sha(source) };
      engine.store.saveWorking(id, w);
    });
    expect(await engine.run(id)).toBe('PAUSED');
    expect(engine.research(id).status_note).toMatch(/verification box differs|does not match the Lean file verbatim/);
    expect(Object.values(mocks).flatMap((m) => m.calls).filter((c) => c.tag?.startsWith('FINAL_REVIEW'))).toHaveLength(0);
  });

  it('a final reviewer cannot block on a mechanical item, and a resolved issue re-raised without evidence does not block', async () => {
    let round = 0;
    const exposition = { id: 'F1', severity: 'MAJOR', category: 'exposition', location: 'Section 1', description: 'The motivation paragraph in Section 1 does not explain why the inequality is interesting.', evidence: 'Section 1 has one sentence.', requiredRepair: 'Add a motivation paragraph to Section 1.' };
    const mechanicalIssue = { id: 'F2', severity: 'MAJOR', category: 'exposition', location: 'Verification box', description: 'The verification box lacks the Lean file hash.', evidence: 'box', requiredRepair: 'add the SHA-256 file hash' };
    const { engine, slots, store, mocks } = setup(formalRouter({
      FINAL_REVIEW: (_n, slot, _c, prompt) => {
        if (slot !== 'final:claude') return pass;
        round++;
        if (round === 1) return { verdict: 'REVISE', issues: [exposition, mechanicalIssue], coverage: 'all', summary: 'motivation missing' };
        expect(prompt).toMatch(/RESOLVED ISSUES/);
        return { verdict: 'REVISE', issues: [{ ...exposition, id: 'F3', description: 'Section 1 still does not explain why the inequality is interesting (motivation paragraph).' }, mechanicalIssue], coverage: 'all', summary: 'same' };
      },
    }));
    const id = engine.create(problem, { slots, mode: 'strict-formal' });
    expect(await engine.run(id)).toBe('WAITING_FOR_HUMAN');
    expect(round).toBe(2);
    const finals = store.all<any>("SELECT verdict, json FROM reviews WHERE research_id = ? AND kind = 'final' AND slot = 'final:claude' ORDER BY created_at", id);
    expect(finals.map((f) => f.verdict)).toEqual(['REVISE', 'PASS']);
    const j1 = JSON.parse(finals[0].json); const j2 = JSON.parse(finals[1].json);
    expect(j1.issues.find((i: any) => i.id === 'F2').severity).toBe('MINOR'); // mechanical item
    expect(j2.modelVerdict).toBe('REVISE');
    expect(j2.issues.find((i: any) => i.id === 'F3').duplicateOf).toBeTruthy();
    // Both re-raised issues (the reworded motivation issue and the repeated mechanical one) are duplicates of round-1 issues.
    const dups = store.all<any>("SELECT d.description, o.description AS original FROM issues d JOIN issues o ON o.id = d.resolved_by WHERE d.research_id = ? AND d.status = 'DUPLICATE'", id);
    expect(dups.map((d) => d.original).sort()).toEqual([mechanicalIssue.description, exposition.description].sort());
    expect(Object.values(mocks).flatMap((m) => m.calls).some((c) => c.tag?.startsWith('FINAL_REVIEW'))).toBe(true);
  });
});

void proof;
