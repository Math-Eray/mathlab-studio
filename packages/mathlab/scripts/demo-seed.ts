/**
 * Demo data for the workspace UI (Phase 6). Writes ONLY into the demo home given as argument (never ~/.mathlab):
 * one study run by the real engine with MOCK providers (titled "[MOCK demo]"; records keep provenance "mock", and
 * exports of mock studies are refused outside tests), mock evaluation runs, a verifier trust run and strategy
 * candidates. It shows what the pages display; it is not a result of any real model.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const home = process.argv[2];
if (!home || /\.mathlab\/?$/.test(home)) { console.error('usage: demo-seed.ts <demo home, not ~/.mathlab>'); process.exit(2); }
process.env.MATHLAB_HOME = home; process.env.MATHLAB_TEST = '1'; process.env.MATHLAB_SKIP_PDF = '1';
const { setup, defaultRouter, proof, pass, revise } = await import('../test/testkit.ts');
const { main } = await import('../eval/run.ts');
const { loadRegistry, proposeCandidates, recordCandidate, saveRegistry } = await import('../src/evolution/release.ts');
let reviews = 0;
const { engine, slots } = setup((node, slot, call, prompt) => {
  if (node === 'PARALLEL_PROVING') return proof({ proofLatex: `By induction on $n$. (${slot})` });
  if (node === 'ADVERSARIAL_REVIEW') return ++reviews === 1 ? revise : pass;
  return defaultRouter(node, slot, call, prompt);
}, { home, dbPath: join(home, 'mathlab.db') });
const id = engine.create({ title: '[MOCK demo] Sum of the first n odd numbers', statement: 'Prove that for every integer $n \\ge 1$, $\\sum_{k=1}^{n} (2k-1) = n^2$.' }, { slots, solverStrategy: 'parallel', searchPolicy: 'best-first' });
await engine.run(id);
for (const args of [['--config', 'A', '--suite', 'full'], ['--config', 'C', '--suite', 'full', '--search-policy', 'best-first'], ['--config', 'T']]) await main(args, () => {});
let reg = loadRegistry(); for (const c of proposeCandidates(reg).slice(0, 3)) reg = recordCandidate(reg, c); saveRegistry(reg);
writeFileSync(join(home, 'DEMO.txt'), `MathLab demo data (MOCK providers) — study ${id}. Not a result of any real model.\n`);
console.log(`demo data in ${home} (study ${id})`);
