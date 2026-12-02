#!/usr/bin/env node
/**
 * Import the miniF2F Lean 4 port (github.com/yangky11/miniF2F-lean4, MIT, © Meta Platforms) into a MathLab problem
 * bank. Usage: node scripts/import-minif2f.mjs <path to a clone> [out.json]
 *
 * - Each `theorem <name> … := by sorry` becomes a Lean problem whose statement is renamed to `mathlab_main`; the file's
 *   preamble (imports, options, `open`) is kept verbatim and must precede every proof.
 * - Splits: miniF2F `Test` → `test` (held out: never used for tuning, Phase 5 release rules); miniF2F `Valid` is split
 *   deterministically by SHA-256 of the problem name into `dev` and `validation` (about half each).
 * - The upstream commit and licence are recorded in the bank.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [repo, out = new URL('../eval/datasets/minif2f-lean4.json', import.meta.url).pathname] = process.argv.slice(2);
if (!repo) { console.error('usage: import-minif2f.mjs <miniF2F-lean4 clone> [out.json]'); process.exit(2); }
const commit = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const toolchain = readFileSync(join(repo, 'lean-toolchain'), 'utf8').trim();
const licence = readFileSync(join(repo, 'LICENSE'), 'utf8').split('\n').slice(0, 3).join(' ').trim();
const sha = (s) => createHash('sha256').update(s).digest('hex');

const problems = []; const skipped = [];
for (const [dir, upstream] of [['Valid', 'valid'], ['Test', 'test']]) {
  for (const f of readdirSync(join(repo, 'MiniF2F', dir)).filter((x) => x.endsWith('.lean')).sort()) {
    const src = readFileSync(join(repo, 'MiniF2F', dir, f), 'utf8');
    const m = /^([\s\S]*?)\btheorem\s+([A-Za-z0-9_'.]+)([\s\S]*?):=\s*by\s+sorry\s*$/.exec(src.trim());
    if (!m) { skipped.push(`${dir}/${f}`); continue; }
    const [, preamble, name, rest] = m;
    const leanStatement = `theorem mathlab_main${rest.replace(/\s+/g, ' ').trimEnd()}`;
    const split = upstream === 'test' ? 'test' : parseInt(sha(name).slice(0, 8), 16) % 2 === 0 ? 'dev' : 'validation';
    problems.push({
      id: `minif2f-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`,
      difficulty: 'competition', split, source: { dataset: 'miniF2F-lean4', upstreamSplit: upstream, name },
      statement: `Prove the following Lean 4 (Mathlib) theorem:\n${preamble.trim()}\n\n${leanStatement}`,
      leanStatement, leanPreamble: preamble.trim(), acceptance: { kind: 'lean' }, reference: {},
    });
  }
}
const ids = problems.map((p) => p.id);
const by = (s) => problems.filter((p) => p.split === s).map((p) => p.id);
const bank = {
  format: 'mathlab-eval-problems/v1',
  note: 'miniF2F Lean 4 port. Statements only (no reference proofs). Natural-language versions are not part of this port.',
  provenance: { repository: 'https://github.com/yangky11/miniF2F-lean4', commit, licence, toolchain, importedWith: 'packages/mathlab/scripts/import-minif2f.mjs', mathlabToolchainNote: 'MathLab checks with its pinned Lean/Mathlib, which can differ from the upstream toolchain; a statement that no longer elaborates counts as undecided, not as solved.' },
  problems,
  suites: { 'minif2f-dev': by('dev'), 'minif2f-validation': by('validation'), 'minif2f-test': by('test'), 'minif2f-dev-smoke': by('dev').slice(0, 10) },
};
if (new Set(ids).size !== ids.length) throw new Error('duplicate ids after renaming');
writeFileSync(out, `${JSON.stringify(bank, null, 1)}\n`);
console.log(`wrote ${out}: ${problems.length} problems (dev ${by('dev').length}, validation ${by('validation').length}, test ${by('test').length}); skipped ${skipped.length}${skipped.length ? `: ${skipped.join(', ')}` : ''}`);
