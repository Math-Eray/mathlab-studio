/**
 * Phase 7 performance check (no models, no network). Measures the core data structures at sizes well beyond a real
 * research run: hypergraph construction, evidence propagation through a deep dependency chain, snapshot/rollback, and
 * the append-only action ledger with its audit. Prints one JSON line per measurement.
 *
 *   node --no-warnings --import tsx scripts/perf.ts [N]
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { MemoryStore } from '../src/memory/db.ts';
import { ResearchHypergraph } from '../src/memory/hypergraph.ts';
import { ActionLedger } from '../src/engine/actions.ts';

const N = Number(process.argv[2] ?? 2000);
const out = (name: string, ms: number, extra: Record<string, unknown> = {}) => console.log(JSON.stringify({ name, n: N, ms: Math.round(ms * 10) / 10, ...extra }));
const time = <T>(f: () => T): [T, number] => { const t = performance.now(); const r = f(); return [r, performance.now() - t]; };

const store = new MemoryStore(join(mkdtempSync(join(tmpdir(), 'ml-perf-')), 'perf.db'));
const g = new ResearchHypergraph(store, 'res_perf');

// 1. a chain T ← L1 ← L2 ← … ← LN (each lemma proved from the next one), the worst case for propagation depth
const [ids, tBuild] = time(() => {
  const ids = [g.addNode({ kind: 'Theorem', label: 'T', statement: 'T' }).id];
  for (let i = 1; i <= N; i++) {
    const id = g.addNode({ kind: 'Lemma', label: `L${i}`, statement: `lemma ${i}` }).id;
    g.addRoute({ target: ids[i - 1]!, premises: [id], label: `L${i} ⇒ L${i - 1}`, step: { level: 'FORMAL' } });
    ids.push(id);
  }
  return ids;
});
out('hypergraph.build_chain (nodes+routes)', tBuild, { perNodeMs: +(tBuild / N).toFixed(3) });

// 2. establishing the deepest leaf must propagate to the root
const [, tProp] = time(() => g.setDirectEvidence(ids[N]!, 'FORMAL'));
out('hypergraph.propagate_leaf_to_root', tProp, { rootEstablished: g.isEstablished(ids[0]!) });
if (!g.isEstablished(ids[0]!)) throw new Error('propagation failed');

// 3. refuting the leaf must withdraw the whole chain
const [, tRefute] = time(() => g.refute(ids[N]!, { statement: 'counterexample', level: 'COMPUTATIONAL' }));
out('hypergraph.refute_leaf_withdraws_chain', tRefute, { rootEstablished: g.isEstablished(ids[0]!) });
if (g.isEstablished(ids[0]!)) throw new Error('refutation did not withdraw the root');

// 4. snapshot + rollback
const [snap, tSnap] = time(() => g.snapshot('perf'));
out('hypergraph.snapshot', tSnap);
const [, tRb] = time(() => g.rollback(snap.id));
out('hypergraph.rollback', tRb);

// 5. cross-research reuse lookup (reuse is for OTHER researches, so query from a second research)
g.setDirectEvidence(ids[Math.floor(N / 2)]!, 'FORMAL');
const g2 = new ResearchHypergraph(store, 'res_perf_other');
const [hits, tFind] = time(() => g2.findReusable(`lemma ${Math.floor(N / 2)}`, {}, 'NONE'));
out('hypergraph.findReusable', tFind, { hits: hits.length });
if (hits.length !== 1) throw new Error('reuse lookup failed');

// 6. action ledger: N begin/end pairs, then a full audit of the hash chain and output hashes
const ledger = new ActionLedger(store);
const [, tLedger] = time(() => { for (let i = 0; i < N; i++) { const a = ledger.begin({ researchId: 'res_perf', kind: 'model', name: `call ${i}`, input: { i } }); ledger.end(a, { state: 'SUCCEEDED', output: { ok: i } }); } });
out('ledger.begin_end', tLedger, { perActionMs: +(tLedger / N).toFixed(3) });
const [problems, tVerify] = time(() => ledger.verify('res_perf'));
out('ledger.verify', tVerify, { problems: problems.length });
if (problems.length) throw new Error(`ledger problems: ${problems.slice(0, 3).join('; ')}`);
