#!/usr/bin/env -S node --no-warnings --import tsx
/**
 * mathlab CLI
 *   mathlab providers [--fresh]            provider health, models, policy
 *   mathlab new "<title>" "<statement>" [--strict] [--slots file.json]
 *   mathlab run <id> | resume <id> | pause <id> | cancel <id>
 *   mathlab status <id> | events <id> | list
 *   mathlab import <id> <provider> <handoffId> <answer-file> [--model "<reported model>"]
 *   mathlab approve <id> | reject <id> | skip-slot <id> <slot> "<reason>" | waive-literature <id>
 *   mathlab export <id> | poll-email
 *   mathlab serve [--port 4747]            local API + desktop UI on 127.0.0.1
 *   mathlab lean setup-mathlib | lean mathlib-status   pinned Mathlib workspace for the Lean checker
 */
import { strategyMain } from '../eval/strategy.ts';
import { verifyPackage } from './export/verify.ts';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { MemoryStore } from './memory/db.ts';
import { ProviderRegistry, loadSettings } from './providers/registry.ts';
import { ResearchEngine } from './engine/orchestrator.ts';
import { exportPackage } from './export/package.ts';
import { createApp } from './server/app.ts';
import { pollEmailHandoffs, startEmailWatcher } from './email/watcher.ts';
import { mathlabHome } from './util/system.ts';
import { mathlibStatus, setupMathlib, MATHLIB } from './tools/mathlib.ts';
import { policyFrom } from './providers/registry.ts';
import { ExperienceService } from './experience/service.ts';
import { GitHubResearchSync, attachMilestones } from './github/sync.ts';
import { syncConfig } from './server/memory-sync-api.ts';
import { exportMemoryBundle, importMemoryBundle } from './experience/bundle.ts';
import { writeMemoryMarkdown } from './experience/markdown.ts';
import { distillResearch } from './experience/distill.ts';
import { runSeedBootstrap } from './experience/seed/bootstrap.ts';
import { MuseDiscovery } from './discovery/discovery.ts';
import { startDiscoveryWatcher } from './server/research-entry-api.ts';

export function boot() {
  const settings = loadSettings();
  const store = new MemoryStore(join(mathlabHome(), 'mathlab.db'));
  const registry = new ProviderRegistry(settings);
  const engine = new ResearchEngine(store, registry, settings.workspaceRoot);
  return { settings, store, registry, engine };
}

async function main(argv: string[]) {
  const [cmd, ...rest] = argv;
  const flag = (n: string) => { const i = rest.indexOf(n); return i >= 0 ? rest[i + 1] : undefined; };
  const { engine, registry, settings } = boot();
  engine.on('event', (e) => { if (cmd === 'run' || cmd === 'resume') console.log(`${e.ts.slice(11, 19)} #${e.seq} ${e.type}${e.node ? ` [${e.node}]` : ''} ${JSON.stringify(e.payload).slice(0, 220)}`); });
  switch (cmd) {
    case 'lean': {
      if (rest[0] === 'mathlib-status') { console.log(JSON.stringify(mathlibStatus(), null, 2)); return; }
      if (rest[0] === 'setup-mathlib') {
        console.log(`Setting up Mathlib ${MATHLIB.tag} (${MATHLIB.rev.slice(0, 12)}) for ${MATHLIB.toolchain}. This clones Mathlib and downloads its prebuilt cache (several GB).`);
        const st = await setupMathlib({ log: (l) => console.log(l) });
        console.log(JSON.stringify(st, null, 2)); return;
      }
      throw new Error('usage: mathlab lean setup-mathlib | mathlab lean mathlib-status');
    }
    case 'providers': {
      for (const p of registry.list()) {
        const [h, caps] = await Promise.all([p.health_check(), p.discover_capabilities().catch(() => null)]);
        console.log(`\n■ ${p.id}  ${h.ok ? 'OK' : 'NOT READY'}  — ${h.detail}${h.version ? ` (${h.version})` : ''}`);
        if (caps) console.log(`  vendor=${caps.vendor} billing=${caps.billing} automation=${caps.automation_policy.allowed ? 'allowed' : 'NOT allowed'} structured=${caps.supports_structured_output} resume=${caps.supports_resume}\n  models: ${caps.available_models.slice(0, 8).map((m) => `${m.id}${m.efforts.length ? `[${m.efforts.join('/')}]` : ''}`).join(', ') || '—'}`);
      }
      return;
    }
    case 'list': for (const r of engine.store.all<any>('SELECT id, state, round, title FROM research ORDER BY updated_at DESC')) console.log(`${r.id}  ${r.state.padEnd(22)} r${r.round}  ${r.title}`); return;
    case 'new': {
      const [title, statement] = rest;
      if (!title || !statement) throw new Error('usage: mathlab new "<title>" "<statement>"');
      const slots = flag('--slots') ? JSON.parse(readFileSync(flag('--slots')!, 'utf8')) : settings.defaultSlots;
      const budget = flag('--budget') ? JSON.parse(readFileSync(flag('--budget')!, 'utf8')) : {};
      console.log(engine.create({ title, statement }, { mode: rest.includes('--strict') ? 'strict-formal' : 'exploratory', runMode: settings.runMode, slots, budget, ...policyFrom({}, settings) }));
      return;
    }
    case 'run': console.log('final state:', await engine.run(rest[0]!)); return status(engine, rest[0]!);
    case 'resume': console.log('final state:', await engine.resume(rest[0]!)); return status(engine, rest[0]!);
    case 'pause': engine.pause(rest[0]!); return;
    case 'cancel': await engine.cancel(rest[0]!); return;
    case 'status': return status(engine, rest[0]!);
    case 'events': for (const e of engine.store.events(rest[0]!) as any[]) console.log(`#${e.seq} ${e.ts} ${e.type} ${e.node ?? ''} ${e.payload_json.slice(0, 200)}`); return;
    case 'import': await engine.humanAction(rest[0]!, { type: 'import-handoff', provider: rest[1]!, handoffId: rest[2]!, answer: readFileSync(rest[3]!, 'utf8'), reportedModel: flag('--model') }); console.log('imported'); return;
    case 'approve': await engine.humanAction(rest[0]!, { type: 'approve' }); return;
    case 'reject': await engine.humanAction(rest[0]!, { type: 'reject' }); return;
    case 'skip-slot': await engine.humanAction(rest[0]!, { type: 'skip-slot', slot: rest[1]!, reason: rest[2] ?? 'skipped by user' }); return;
    case 'waive-literature': await engine.humanAction(rest[0]!, { type: 'waive-literature', reason: rest[1] ?? 'waived by user' }); return;
    case 'poll-email': console.log(JSON.stringify(await pollEmailHandoffs(engine, { resume: false }), null, 2)); return;
    case 'strategy': { process.exitCode = await strategyMain(rest); return; }
    case 'verify-package': { const v = verifyPackage(rest[0]!); console.log(v.ok ? `OK — ${v.checked} files and the evidence ledger match their hashes` : `FAILED:\n${v.problems.map((p) => `  ${p}`).join('\n')}`); if (!v.ok) process.exitCode = 1; return; }
    case 'export': { const r = engine.research(rest[0]!); console.log((await exportPackage(engine, rest[0]!, { partial: r.state !== 'COMPLETED', reason: 'manual export' })).dir); return; }
    case 'memory': {
      const dir = join(mathlabHome(), 'research-memory');
      if (rest[0] === 'distill') { for (const r of engine.store.all<{ id: string }>('SELECT id FROM research')) console.log(JSON.stringify(distillResearch(engine.store, r.id))); console.log(writeMemoryMarkdown(engine.store, dir).dir); return; }
      if (rest[0] === 'markdown') { console.log(JSON.stringify(writeMemoryMarkdown(engine.store, flag('--dir') ?? dir))); return; }
      if (rest[0] === 'export') { console.log(JSON.stringify(await exportMemoryBundle(engine.store, rest[1] ?? join(process.cwd(), 'mathlab-research-memory.zip')))); return; }
      if (rest[0] === 'import' && rest[1]) { const r = await importMemoryBundle(engine.store, rest[1]); console.log(JSON.stringify(r, null, 2)); if (!r.ok) process.exitCode = 1; else writeMemoryMarkdown(engine.store, dir); return; }
      if (rest[0] === 'seed') {
        const r = await runSeedBootstrap(engine.store, { lean: !rest.includes('--no-lean'), out: flag('--out'), memoryDir: dir, log: (l) => console.log(l) });
        console.log(JSON.stringify({ imported: r.imported, unchanged: r.unchanged, verified: r.verifiedTheorems, leads: r.unverifiedLeads, quarantined: r.quarantined.length, problems: r.problems.total, zip: r.zip }, null, 2)); return;
      }
      throw new Error('usage: mathlab memory distill | markdown [--dir D] | export [file.zip] | import <file.zip> | seed [--no-lean] [--out DIR]');
    }
    case 'github-sync': {
      const sync = new GitHubResearchSync(engine, syncConfig);
      if (rest[0] === 'status') { console.log(JSON.stringify(await sync.status(), null, 2)); return; }
      if (rest[0] === 'jobs') { for (const j of sync.jobs()) console.log(`${j.id}  ${String(j.status).padEnd(17)} ${String(j.milestone).padEnd(16)} ${j.title}${j.error ? `  — ${String(j.error).slice(0, 120)}` : ''}`); return; }
      if (rest[0] === 'approve' && rest[1]) { console.log(JSON.stringify(await sync.push(rest[1]), null, 2)); return; }
      if (rest[0] === 'retry') { console.log(`retried ${await sync.retryFailed()}`); return; }
      throw new Error('usage: mathlab github-sync status | jobs | approve <job> | retry   (bind a repository in the app: GitHub → Bind)');
    }
    case 'serve': {
      const port = Number(flag('--port') ?? 4747);
      const here = dirname(fileURLToPath(import.meta.url));
      // Experience library (batched distillation → ~/.mathlab/research-memory) and GitHub milestone sync.
      const memoryDir = join(mathlabHome(), 'research-memory');
      const sync = new GitHubResearchSync(engine, syncConfig);
      const milestones = attachMilestones(engine, sync);
      const experience = new ExperienceService(engine.store, { memoryDir, onDistilled: (r) => milestones.onDistilled(r) }).attach(engine);
      const discovery = new MuseDiscovery(engine, { weights: () => (loadSettings() as { discoveryWeights?: Record<string, number> }).discoveryWeights ?? {} });
      const app = createApp(engine, { staticDir: process.env.MATHLAB_WEB_DIR ?? join(here, '..', '..', 'mathlab-web', 'dist'), experience, sync, memoryDir, discovery });
      serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, () => console.log(`MathLab Studio on http://127.0.0.1:${port}  (loopback only)`));
      startEmailWatcher(engine);
      startDiscoveryWatcher(discovery);
      // Quitting the app sends SIGTERM: pause running research at the current node so it resumes cleanly later.
      const shutdown = () => {
        const ids = engine.runningIds();
        for (const id of ids) engine.pause(id);
        const deadline = Date.now() + 8000;
        const tick = () => (engine.runningIds().length === 0 || Date.now() > deadline ? process.exit(0) : setTimeout(tick, 100));
        tick();
      };
      process.once('SIGTERM', shutdown); process.once('SIGINT', shutdown);
      // Crash recovery: research that was mid-run when the process died is left PAUSED-able; nothing auto-spends.
      return new Promise(() => undefined);
    }
    default: console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(2, 13).join('\n'));
  }
}

function status(engine: ResearchEngine, id: string) {
  const r = engine.research(id); const w = engine.working(id);
  console.log(JSON.stringify({ id, state: r.state, resumeState: r.resume_state, note: r.status_note, round: w.round, waiting: w.waiting, selected: w.selectedCandidate, formal: w.formal ? { aligned: w.formal.aligned, verified: w.formal.verified, statement: w.formal.statement } : null, manuscript: w.manuscript, novelty: w.novelty, modelCalls: w.modelCalls, stagnation: w.stagnation, workspace: r.workspace }, null, 2));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((e) => { console.error('error:', (e as Error).message); process.exit(1); });
}
