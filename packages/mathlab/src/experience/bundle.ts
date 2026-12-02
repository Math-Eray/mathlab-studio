/**
 * mathlab-research-memory.zip — export / import of the experience library plus what is needed to continue research on
 * a fresh device (no chat history, no provider memory): Markdown library, structured entries, proofs, verification
 * certificates, source records, research state (hypergraph, strategy outcomes, failures) and a hashed manifest.
 * Import checks integrity, schema compatibility, duplicates and conflicts, and never trusts imported conclusions:
 * imported evidence is downgraded until re-verified on this machine.
 */
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import type { MemoryStore, Row } from '../memory/db.ts';
import { ExperienceLibrary } from './library.ts';
import { StrategyMemory } from '../engine/strategies.ts';
import { MEMORY_SCHEMA_VERSION, mergeEntries, writeMemoryMarkdown, type MergeReport } from './markdown.ts';
import { nowIso, sha256 } from '../util/core.ts';
import { runProcess } from '../util/system.ts';
import { upsertProblems, type IndexedProblem } from '../discovery/problem-index.ts';

const STATE_TABLES: Array<{ table: string; by: string }> = [
  { table: 'research', by: 'id' }, { table: 'working_memory', by: 'research_id' }, { table: 'hg_nodes', by: 'research_id' }, { table: 'hg_routes', by: 'research_id' },
  { table: 'hg_edges', by: 'research_id' }, { table: 'hg_refs', by: 'research_id' }, { table: 'strategy_outcomes', by: 'research_id' }, { table: 'failures', by: 'research_id' },
];
const tableExists = (store: MemoryStore, t: string) => !!store.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", t);
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));

async function zipDir(src: string, out: string): Promise<void> {
  const r = await runProcess('/usr/bin/zip', ['-q', '-r', '-X', out, '.'], { cwd: src, timeoutMs: 300_000 }).catch(() => null);
  if (r && r.code === 0) return;
  const t = await runProcess('tar', ['-a', '-c', '-f', out, '.'], { cwd: src, timeoutMs: 300_000 });
  if (t.code !== 0) throw new Error(`could not create zip: ${t.stderr.slice(-300)}`);
}
async function unzipTo(zip: string, dest: string): Promise<void> {
  const r = await runProcess('/usr/bin/unzip', ['-q', '-o', zip, '-d', dest], { timeoutMs: 300_000 }).catch(() => null);
  if (r && r.code === 0) return;
  const t = await runProcess('tar', ['-x', '-f', zip, '-C', dest], { timeoutMs: 300_000 });
  if (t.code !== 0) throw new Error(`could not read zip: ${t.stderr.slice(-300)}`);
}

export async function exportMemoryBundle(store: MemoryStore, outZip: string, opts: { workspaceRoot?: string; extraFiles?: Record<string, string> } = {}): Promise<{ zip: string; files: number; entries: number }> {
  const stage = mkdtempSync(join(tmpdir(), 'mathlab-memory-'));
  try {
    const lib = new ExperienceLibrary(store);
    const md = writeMemoryMarkdown(store, join(stage, 'research-memory'), lib);
    // Research state needed to continue (no chat history needed).
    const state: Record<string, Row[]> = {};
    for (const { table } of STATE_TABLES) if (tableExists(store, table)) state[table] = store.all(`SELECT * FROM ${table}`);
    if (tableExists(store, 'hg_route_premises')) state.hg_route_premises = store.all('SELECT * FROM hg_route_premises');
    writeFileSync(join(stage, 'research-state.json'), JSON.stringify(state));
    // Proofs and certificates referenced by formal-proof nodes; source records.
    for (const n of store.all<Row>("SELECT id, research_id, payload_json FROM hg_nodes WHERE kind = 'FormalProof'")) {
      const p = JSON.parse(String(n.payload_json || '{}')) as { projectDir?: string };
      if (!p.projectDir || !existsSync(p.projectDir)) continue;
      const dest = join(stage, 'proofs', String(n.research_id), String(n.id)); mkdirSync(dest, { recursive: true });
      for (const f of ['Proof.lean', 'lean-toolchain', 'formal-verification.json']) if (existsSync(join(p.projectDir, f))) copyFileSync(join(p.projectDir, f), join(dest, f === 'formal-verification.json' ? 'certificate.json' : f));
    }
    writeFileSync(join(stage, 'sources.json'), JSON.stringify(tableExists(store, 'literature') ? store.all('SELECT id, research_id, title, doi, arxiv_id, source, verification, access_status FROM literature') : []));
    for (const [rel, content] of Object.entries(opts.extraFiles ?? {})) { if (rel.includes('..')) continue; mkdirSync(join(stage, rel, '..'), { recursive: true }); writeFileSync(join(stage, rel), content); }
    const files = walk(stage).map((f) => relative(stage, f)).sort();
    writeFileSync(join(stage, 'BUNDLE_MANIFEST.json'), JSON.stringify({ format: 'mathlab-research-memory', schemaVersion: MEMORY_SCHEMA_VERSION, exportedAt: nowIso(), entries: md.entries, files: Object.fromEntries(files.map((f) => [f, sha256(readFileSync(join(stage, f)))])) }, null, 2));
    if (existsSync(outZip)) rmSync(outZip);
    await zipDir(stage, outZip);
    return { zip: outZip, files: files.length + 1, entries: md.entries };
  } finally { rmSync(stage, { recursive: true, force: true }); }
}

export interface ImportReport { problemsIndexed?: number; ok: boolean; problems: string[]; experiences?: MergeReport; researchRestored: string[]; researchSkipped: string[]; downgradedNodes: number }

export async function importMemoryBundle(store: MemoryStore, zip: string): Promise<ImportReport> {
  const stage = mkdtempSync(join(tmpdir(), 'mathlab-memory-in-'));
  const rep: ImportReport = { ok: false, problems: [], researchRestored: [], researchSkipped: [], downgradedNodes: 0 };
  try {
    await unzipTo(zip, stage);
    const mPath = join(stage, 'BUNDLE_MANIFEST.json');
    if (!existsSync(mPath)) { rep.problems.push('not a MathLab memory bundle (BUNDLE_MANIFEST.json missing)'); return rep; }
    const m = JSON.parse(readFileSync(mPath, 'utf8')) as { format: string; schemaVersion: number; files: Record<string, string> };
    if (m.format !== 'mathlab-research-memory') rep.problems.push(`unexpected format ${m.format}`);
    if (m.schemaVersion > MEMORY_SCHEMA_VERSION) rep.problems.push(`bundle schema ${m.schemaVersion} is newer than this app (${MEMORY_SCHEMA_VERSION}); update MathLab first`);
    for (const [f, h] of Object.entries(m.files)) {
      const p = join(stage, f);
      if (!existsSync(p) || statSync(p).isDirectory()) { rep.problems.push(`missing file ${f}`); continue; }
      if (sha256(readFileSync(p)) !== h) rep.problems.push(`hash mismatch: ${f}`);
    }
    const extra = walk(stage).map((f) => relative(stage, f)).filter((f) => f !== 'BUNDLE_MANIFEST.json' && !(f in m.files));
    if (extra.length) rep.problems.push(`unlisted files: ${extra.slice(0, 5).join(', ')}`);
    if (rep.problems.length) return rep;

    // Research state: restore projects that do not exist here; downgrade imported evidence (re-verify before trusting).
    new ExperienceLibrary(store); new StrategyMemory(store); // make sure the hypergraph / strategy tables exist on a fresh device
    const state = JSON.parse(readFileSync(join(stage, 'research-state.json'), 'utf8')) as Record<string, Row[]>;
    const have = new Set(store.all<{ id: string }>('SELECT id FROM research').map((r) => r.id));
    const restore = new Set((state.research ?? []).map((r) => String(r.id)).filter((id) => !have.has(id)));
    for (const id of (state.research ?? []).map((r) => String(r.id))) (restore.has(id) ? rep.researchRestored : rep.researchSkipped).push(id);
    store.tx(() => {
      for (const { table, by } of STATE_TABLES) {
        if (!tableExists(store, table)) continue;
        for (const row of state[table] ?? []) {
          if (!restore.has(String(row[by]))) continue;
          const r = { ...row };
          if (table === 'research' && !['COMPLETED', 'PARTIAL_RESULT', 'STAGNATED', 'REFUTED', 'FAILED', 'BUDGET_EXCEEDED'].includes(String(r.state))) { r.resume_state = r.state === 'PAUSED' ? r.resume_state : r.state; r.state = 'PAUSED'; r.status_note = 'imported from a memory bundle — evidence must be re-verified on this device'; }
          if (table === 'hg_nodes' && !['GIVEN', 'NONE', 'MODEL_CLAIM'].includes(String(r.direct_level))) {
            const p = JSON.parse(String(r.payload_json || '{}')); p.importedEvidence = { level: r.level, directLevel: r.direct_level, ref: r.direct_ref };
            r.payload_json = JSON.stringify(p); r.direct_level = 'MODEL_CLAIM'; r.level = 'MODEL_CLAIM';
            if (r.status === 'ESTABLISHED') r.status = 'NEEDS_REVERIFICATION';
            rep.downgradedNodes++;
          }
          if (table === 'hg_routes' && r.status === 'ESTABLISHED') { r.status = 'OPEN'; r.level = 'MODEL_CLAIM'; }
          const keys = Object.keys(r);
          store.run(`INSERT OR IGNORE INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...keys.map((k) => r[k] as never));
        }
      }
      if (tableExists(store, 'hg_route_premises')) for (const p of state.hg_route_premises ?? []) {
        const route = (state.hg_routes ?? []).find((x) => x.id === p.route_id);
        if (route && restore.has(String(route.research_id))) store.run('INSERT OR IGNORE INTO hg_route_premises (route_id, premise_id) VALUES (?,?)', p.route_id as never, p.premise_id as never);
      }
    });
    // Experiences: merged with duplicate/conflict detection; trusted only with matching local evidence.
    const entries = (JSON.parse(readFileSync(join(stage, 'research-memory', 'experiences.json'), 'utf8')) as { entries: Array<Record<string, unknown>> }).entries.filter((e) => !e.revokedAt);
    rep.experiences = mergeEntries(store, entries as never);
    // Open-problem index (questions only; statuses are the source's claims and are re-checked before research).
    if (existsSync(join(stage, 'problem-index.json'))) rep.problemsIndexed = upsertProblems(store, (JSON.parse(readFileSync(join(stage, 'problem-index.json'), 'utf8')) as { problems: IndexedProblem[] }).problems).added;
    rep.ok = true;
    return rep;
  } finally { rmSync(stage, { recursive: true, force: true }); }
}
