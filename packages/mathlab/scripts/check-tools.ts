import { verifyLean } from '../src/tools/lean.ts';
import { runPython } from '../src/tools/python.ts';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const stmt = 'theorem mathlab_main (n : Nat) : 2 * (List.range (n+1)).sum = n * (n + 1)';
const good = `${stmt} := by\n  induction n with\n  | zero => rfl\n  | succ k ih =>\n    rw [List.range_succ, List.sum_append, List.sum_singleton, Nat.mul_add, ih]\n    simp only [Nat.succ_eq_add_one]\n    ring_nf\n    omega`;
const good2 = `theorem mathlab_main (a b : Nat) : a + b = b + a := by\n  exact Nat.add_comm a b`;
const cases: Array<[string, string, string]> = [
  ['commutativity (should PASS)', 'theorem mathlab_main (a b : Nat) : a + b = b + a', good2],
  ['sorry (should FAIL guard)', 'theorem mathlab_main (a b : Nat) : a + b = b + a', 'theorem mathlab_main (a b : Nat) : a + b = b + a := by\n  sorry'],
  ['axiom (should FAIL guard)', 'theorem mathlab_main (a b : Nat) : a + b = b + a', 'axiom cheat : False\ntheorem mathlab_main (a b : Nat) : a + b = b + a := cheat.elim'],
  ['weakened goal (should FAIL lock)', 'theorem mathlab_main (a b : Nat) : a + b = b + a', 'theorem mathlab_main (a : Nat) : a + 0 = 0 + a := by simp'],
  ['wrong proof (should FAIL compile)', 'theorem mathlab_main (a b : Nat) : a + b = b + a', 'theorem mathlab_main (a b : Nat) : a + b = b + a := rfl'],
  ['classical (PASS, axioms listed)', 'theorem mathlab_main (p : Prop) : p ∨ ¬p', 'theorem mathlab_main (p : Prop) : p ∨ ¬p := Classical.em p'],
];
for (const [name, lock, src] of cases) {
  const r = await verifyLean(mkdtempSync(join(tmpdir(), 'lean-')), src, lock, { trustedAxioms: ['propext', 'Classical.choice', 'Quot.sound'] });
  console.log(name, '→', r.ok ? 'PASS' : 'FAIL', r.stage, JSON.stringify(r.guardIssues), r.axioms, r.isolation, r.leanVersion.split(',')[0], r.ok ? '' : r.compileOutput.split('\n').find((l) => /error/.test(l)) ?? '');
}
const p = await runPython('import sympy as s\nn=s.symbols("n",integer=True)\nprint(s.simplify(s.summation(2*s.Symbol("k")-1,(s.Symbol("k"),1,n))-n**2))');
console.log('sympy:', p.ok, p.stdout.trim(), p.isolation, p.stderr.slice(-200));
const net = await runPython('import urllib.request\ntry:\n  urllib.request.urlopen("https://example.com",timeout=5);print("NETWORK-OPEN")\nexcept Exception as e: print("blocked:",type(e).__name__)');
console.log('net:', net.stdout.trim(), net.stderr.slice(-150));
const rd = await runPython('import os\ntry:\n  print(open(os.path.expanduser("~/.codex/config.toml")).read()[:20])\nexcept Exception as e: print("read blocked:",type(e).__name__)');
console.log('secret read:', rd.stdout.trim());
