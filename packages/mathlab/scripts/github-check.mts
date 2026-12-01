import { listRemoteProjects, githubStatus } from '../src/github/github.ts';
console.log(JSON.stringify(await githubStatus('Math-Eray')));
for (const p of await listRemoteProjects('Math-Eray', { fresh: true })) {
  console.log(`\n${p.id} [${p.repo}] ${p.statusEmoji} ${p.statusText}\n  counts ${JSON.stringify(p.counts)} fraction ${p.fraction.toFixed(2)} papers ${p.papers.length} doi ${p.doi} submitted ${p.submitted} sorry ${p.hasSorry} lean ${p.leanFiles.length}`);
  console.log(`  → ${p.readiness.level}: ${p.readiness.zh}`); for (const r of p.readiness.reasons) console.log(`     ${r.ok ? '✓' : '✗'} ${r.zh}`);
}
