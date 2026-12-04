/**
 * MathLab 2.0 study views (Phase 6): Research Hypergraph, Evidence Ledger, Agent Observatory.
 * Every number and node comes from the engine's records through the API; nothing here is sample data.
 */
import { Fragment, useMemo, useState } from 'react';
import { ReactFlow, Background, Controls, MarkerType, Handle, Position, type Edge, type Node, type NodeProps } from '@xyflow/react';
import dagre from '@dagrejs/dagre';
import { GitFork, ShieldCheck, Telescope } from 'lucide-react';
import { api, useResource, fmtNum, fmtTime, type AgentEvent } from '../api';
import { Badge, Button, Code, Dot, Empty, KV, Panel, Tex, cn } from '../ui';
import { L } from '../progress';

type Tone = 'ok' | 'run' | 'warn' | 'bad' | 'idle' | 'accent' | 'plain';
const NODE_TONE: Record<string, Tone> = { ESTABLISHED: 'ok', OPEN: 'idle', NEEDS_REVERIFICATION: 'warn', REFUTED: 'bad', SUPERSEDED: 'idle' };
const ROUTE_TONE: Record<string, Tone> = { ESTABLISHED: 'ok', OPEN: 'run', FAILED: 'bad', STALE: 'warn' };
const LEVEL_TONE: Record<string, Tone> = { FORMAL: 'ok', GIVEN: 'plain', SOURCE: 'ok', COMPUTATIONAL: 'accent', REVIEWED: 'run', MODEL_CLAIM: 'warn', NONE: 'idle' };
const STATEMENT_KINDS = new Set(['Conjecture', 'Theorem', 'Lemma', 'Corollary', 'MathematicalStatement', 'Definition', 'Assumption', 'OpenQuestion', 'ResearchProblem']);
const EDGE_COLOR: Record<string, string> = { disproves: 'var(--bad)', refutes: 'var(--bad)', attempted: 'var(--ink-3)', proves: 'var(--ok)', formalizes: 'var(--ok)', supports: 'var(--accent)', repairs: 'var(--warn)', supersedes: 'var(--ink-3)' };

interface HG { refs: { main: string; problem: string } | null; nodes: any[]; routes: any[]; edges: any[]; snapshots: Array<{ id: string; label: string | null; hash: string; created_at: string }>; cycle: string[] | null }

function HNode({ data }: NodeProps) {
  const d = data as { n: any; hl: 'none' | 'focus' | 'related' | 'dim'; main: boolean };
  const n = d.n;
  return (
    <div className={cn('w-[210px] rounded-[9px] border bg-panel px-2.5 py-2 transition-opacity', d.hl === 'dim' && 'opacity-30', n.status === 'SUPERSEDED' && 'opacity-50', d.main ? 'border-accent' : 'border-line-strong')}
      style={d.hl === 'focus' ? { boxShadow: '0 0 0 3px color-mix(in oklab, var(--accent) 25%, transparent)' } : undefined}>
      <Handle type="target" position={Position.Top} className="!size-1.5 !border-0 !bg-line-strong" />
      <div className="flex items-center gap-1.5"><Dot tone={NODE_TONE[n.status] ?? 'plain'} /><span className="truncate text-[11.5px] font-medium text-ink">{n.label}</span><span className="ml-auto shrink-0"><Badge tone={LEVEL_TONE[n.level] ?? 'plain'} mono>{n.level}</Badge></span></div>
      <div className="mono mt-0.5 truncate text-[9.5px] text-ink-3">{n.kind} · v{n.version} · {n.status}</div>
      <Handle type="source" position={Position.Bottom} className="!size-1.5 !border-0 !bg-line-strong" />
    </div>
  );
}
function RNode({ data }: NodeProps) {
  const d = data as { r: any; hl: 'none' | 'focus' | 'related' | 'dim' };
  const r = d.r;
  return (
    <div className={cn('rounded-full border px-2 py-0.5 text-[9.5px] mono', d.hl === 'dim' && 'opacity-30', r.status === 'FAILED' ? 'border-dashed border-bad text-bad' : r.status === 'STALE' ? 'border-dashed border-warn text-warn' : r.status === 'ESTABLISHED' ? 'border-ok text-ok' : 'border-run text-run')} title={r.label}>
      <Handle type="target" position={Position.Top} className="!size-1 !border-0 !bg-line-strong" />
      AND · {r.status.toLowerCase()} · {r.step_level}
      <Handle type="source" position={Position.Bottom} className="!size-1 !border-0 !bg-line-strong" />
    </div>
  );
}
const hgTypes = { s: HNode, r: RNode };

export function HypergraphView({ id, parked }: { id: string; parked: boolean }) {
  const { data, reload } = useResource<HG>(`/research/${id}/hypergraph`, 6000);
  const [sel, setSel] = useState<{ kind: 'node' | 'route'; id: string }>();
  const [showFailed, setShowFailed] = useState(true);
  const [showSuperseded, setShowSuperseded] = useState(false);
  const [showSide, setShowSide] = useState(false);
  const [step, setStep] = useState<number | null>(null);
  const [msg, setMsg] = useState<string>();

  const total = (data?.nodes.length ?? 0) + (data?.routes.length ?? 0);
  const { nodes, edges, related } = useMemo(() => {
    if (!data) return { nodes: [] as Node[], edges: [] as Edge[], related: new Set<string>() };
    // Replay: nodes and routes in creation order; `step` shows the first k items.
    const order = [...data.nodes.map((n) => ({ t: 'n' as const, x: n })), ...data.routes.map((r) => ({ t: 'r' as const, x: r }))];
    const visible = new Set(order.slice(0, step ?? order.length).map((o) => o.x.id));
    const ns = data.nodes.filter((n) => visible.has(n.id) && (showSuperseded || n.status !== 'SUPERSEDED') && (showFailed || n.kind !== 'FailedAttempt') && (showSide || STATEMENT_KINDS.has(n.kind) || n.kind === 'FailedAttempt' || n.kind === 'Counterexample'));
    const keep = new Set(ns.map((n) => n.id));
    const rs = data.routes.filter((r) => visible.has(r.id) && keep.has(r.target) && (showFailed || r.status !== 'FAILED') && r.premises.every((p: string) => keep.has(p)));
    // Dependency highlight: everything the selection depends on and everything that depends on it.
    const rel = new Set<string>();
    if (sel) {
      const up = (x: string) => { for (const r of rs) if (r.premises.includes(x) && !rel.has(r.id)) { rel.add(r.id); rel.add(r.target); up(r.target); } };
      const down = (x: string) => { for (const r of rs) if (r.target === x && !rel.has(r.id)) { rel.add(r.id); for (const p of r.premises) { rel.add(p); down(p); } } };
      if (sel.kind === 'node') { rel.add(sel.id); up(sel.id); down(sel.id); for (const e of data.edges) { if (e.src === sel.id) rel.add(e.dst); if (e.dst === sel.id) rel.add(e.src); } } else { const r = rs.find((x) => x.id === sel.id); if (r) { rel.add(r.id); rel.add(r.target); r.premises.forEach((p: string) => { rel.add(p); down(p); }); up(r.target); } }
    }
    const g = new dagre.graphlib.Graph(); g.setGraph({ rankdir: 'BT', nodesep: 22, ranksep: 42 }); g.setDefaultEdgeLabel(() => ({}));
    ns.forEach((n) => g.setNode(n.id, { width: 210, height: 50 }));
    rs.forEach((r) => g.setNode(r.id, { width: 150, height: 20 }));
    const es: Edge[] = [];
    for (const r of rs) {
      for (const p of r.premises) { g.setEdge(p, r.id); es.push({ id: `${p}>${r.id}`, source: p, target: r.id, style: { stroke: r.status === 'FAILED' ? 'var(--bad)' : 'var(--line-strong)', strokeDasharray: r.status === 'FAILED' || r.status === 'STALE' ? '4 3' : undefined } }); }
      g.setEdge(r.id, r.target);
      es.push({ id: `${r.id}>${r.target}`, source: r.id, target: r.target, markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12, color: 'var(--line-strong)' }, style: { stroke: r.status === 'ESTABLISHED' ? 'var(--ok)' : r.status === 'FAILED' ? 'var(--bad)' : 'var(--line-strong)', strokeDasharray: r.status === 'FAILED' || r.status === 'STALE' ? '4 3' : undefined } });
    }
    for (const e of data.edges) if (keep.has(e.src) && keep.has(e.dst) && EDGE_COLOR[e.type]) { g.setEdge(e.src, e.dst); es.push({ id: e.id, source: e.src, target: e.dst, label: e.type, labelStyle: { fontSize: 9, fill: 'var(--ink-3)' }, labelBgStyle: { fill: 'var(--panel)' }, style: { stroke: EDGE_COLOR[e.type], strokeDasharray: '2 3' } }); }
    dagre.layout(g);
    const hl = (x: string) => (!sel ? 'none' : (sel.id === x ? 'focus' : rel.has(x) ? 'related' : 'dim'));
    return {
      nodes: [
        ...ns.map((n): Node => ({ id: n.id, type: 's', position: { x: g.node(n.id).x - 105, y: g.node(n.id).y - 25 }, data: { n, hl: hl(n.id), main: n.id === data.refs?.main } })),
        ...rs.map((r): Node => ({ id: r.id, type: 'r', position: { x: g.node(r.id).x - 75, y: g.node(r.id).y - 10 }, data: { r, hl: hl(r.id) } })),
      ],
      edges: es.map((e) => (sel && !(rel.has(e.source) && rel.has(e.target)) ? { ...e, style: { ...e.style, opacity: 0.15 } } : e)),
      related: rel,
    };
  }, [data, sel, showFailed, showSuperseded, showSide, step]);
  void related;

  if (data && !data.refs) return <Empty icon={<GitFork size={20} />} title={L('还没有研究超图', 'No research hypergraph yet')}>{L('规划完成后，这里会显示命题、引理、证明路线和证据。早于 2.0 的研究没有超图。', 'Statements, lemmas, proof routes and evidence appear here after planning. Studies from before 2.0 have no hypergraph.')}</Empty>;
  const node = sel?.kind === 'node' ? data?.nodes.find((n) => n.id === sel.id) : undefined;
  const route = sel?.kind === 'route' ? data?.routes.find((r) => r.id === sel.id) : undefined;
  const rollbackTo = async (snap: string) => { setMsg(undefined); try { const r = await api<{ restoredHash: string }>(`/research/${id}/hypergraph/rollback`, { json: { snapshotId: snap } }); setMsg(L(`已回滚，哈希 ${r.restoredHash.slice(0, 12)}`, `Rolled back; hash ${r.restoredHash.slice(0, 12)}`)); reload(); } catch (e) { setMsg((e as Error).message); } };
  const nameOf = (x: string) => data?.nodes.find((n) => n.id === x)?.label ?? x;

  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)_380px]">
      <div className="relative">
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={hgTypes} fitView onNodeClick={(_, n) => setSel({ kind: n.type === 'r' ? 'route' : 'node', id: n.id })} onPaneClick={() => setSel(undefined)} nodesDraggable={false} proOptions={{ hideAttribution: true }} minZoom={0.1} onlyRenderVisibleElements>
          <Background gap={22} size={1} color="var(--line)" /><Controls showInteractive={false} />
        </ReactFlow>
        <div className="absolute left-4 top-3 flex flex-wrap items-center gap-3 rounded-[7px] border border-line bg-panel px-2.5 py-1.5 text-[10.5px] text-ink-3">
          {Object.entries(NODE_TONE).map(([s, tone]) => <span key={s} className="flex items-center gap-1"><Dot tone={tone} />{s.toLowerCase()}</span>)}
          <label className="flex items-center gap-1"><input type="checkbox" checked={showFailed} onChange={(e) => setShowFailed(e.target.checked)} />{L('失败路线', 'failed routes')}</label>
          <label className="flex items-center gap-1"><input type="checkbox" checked={showSuperseded} onChange={(e) => setShowSuperseded(e.target.checked)} />{L('旧版本', 'superseded')}</label>
          <label className="flex items-center gap-1"><input type="checkbox" checked={showSide} onChange={(e) => setShowSide(e.target.checked)} />{L('候选/证书/实验', 'candidates, certificates, experiments')}</label>
        </div>
        {total > 0 && (
          <div className="absolute bottom-3 left-14 right-4 flex items-center gap-2 rounded-[7px] border border-line bg-panel px-2.5 py-1.5 text-[10.5px] text-ink-3">
            <span>{L('回放', 'Replay')}</span>
            <input aria-label={L('时间轴回放', 'Timeline replay')} type="range" min={1} max={total} value={step ?? total} onChange={(e) => setStep(Number(e.target.value) >= total ? null : Number(e.target.value))} className="flex-1" />
            <span className="mono">{step ?? total}/{total}</span>
          </div>
        )}
        {data?.cycle && <div className="absolute right-4 top-3 rounded-[7px] border border-bad bg-panel px-2.5 py-1.5 text-[11px] text-bad">{L('检测到循环依赖', 'Dependency cycle detected')}: {data.cycle.map(nameOf).join(' → ')}</div>}
      </div>
      <aside className="overflow-y-auto border-l border-line bg-panel p-3 text-[12px]">
        {node && (
          <div className="rise flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2"><Badge tone={NODE_TONE[node.status] ?? 'plain'}>{node.status}</Badge><Badge tone={LEVEL_TONE[node.level] ?? 'plain'} mono>{node.level}</Badge><span className="mono text-[11px] text-ink-3">{node.kind} · v{node.version}</span></div>
            <div className="text-[13px] font-medium">{node.label}{node.id === data?.refs?.main && <span className="ml-1 text-[11px] text-accent">({L('主命题', 'main statement')})</span>}</div>
            <div className="rounded-[8px] border border-line bg-panel-2 p-2.5 text-[13px]"><Tex block>{node.statement}</Tex></div>
            <KV k={L('直接证据', 'Direct evidence')} v={`${node.direct_level}${node.direct_ref ? ` · ${node.direct_ref}` : ''}`} mono />
            <div className="mt-1 text-[11px] text-ink-3">{L('到达此命题的路线（任一成立即可）', 'Routes to this statement (any one suffices)')}</div>
            {(data?.routes ?? []).filter((r) => r.target === node.id).map((r) => (
              <button key={r.id} onClick={() => setSel({ kind: 'route', id: r.id })} className="rounded-[7px] border border-line p-2 text-left hover:bg-panel-2">
                <div className="flex items-center gap-1.5"><Dot tone={ROUTE_TONE[r.status] ?? 'plain'} /><span className="truncate">{r.label}</span></div>
                <div className="mono mt-0.5 text-[10px] text-ink-3">AND({r.premises.length}) · step {r.step_level}{r.failure ? ` · ${r.failure.reason.slice(0, 80)}` : ''}</div>
              </button>
            ))}
            {Object.keys(node.payload ?? {}).length > 0 && <Code className="max-h-[220px]">{JSON.stringify(node.payload, null, 2)}</Code>}
          </div>
        )}
        {route && (
          <div className="rise flex flex-col gap-2">
            <div className="flex items-center gap-2"><Badge tone={ROUTE_TONE[route.status] ?? 'plain'}>{route.status}</Badge><span className="mono text-[11px] text-ink-3">AND · step {route.step_level} · level {route.level}</span></div>
            <div className="text-[13px] font-medium">{route.label}</div>
            <KV k={L('目标', 'Target')} v={nameOf(route.target)} />
            <KV k={L('策略/模型槽', 'Strategy / slot')} v={route.strategy ?? '—'} mono />
            {route.failure && <div className="rounded-[7px] border border-bad p-2 text-[11.5px] text-bad">{route.failure.reason}</div>}
            <div className="text-[11px] text-ink-3">{L('前提（必须全部成立）', 'Premises (all required)')}</div>
            {route.premises.map((p: string) => { const n = data?.nodes.find((x) => x.id === p); return <button key={p} onClick={() => setSel({ kind: 'node', id: p })} className="flex items-center gap-1.5 rounded-[6px] px-1.5 py-1 text-left hover:bg-panel-2"><Dot tone={NODE_TONE[n?.status] ?? 'plain'} /><span className="truncate">{n?.label}</span><span className="mono ml-auto text-[10px] text-ink-3">{n?.level}</span></button>; })}
          </div>
        )}
        {!sel && <div className="text-[12px] text-ink-3">{L('点选命题或路线：查看陈述、证据、依赖与失败原因；相关依赖会高亮。', 'Select a statement or route to see its statement, evidence, dependencies and failure reasons; related dependencies are highlighted.')}</div>}
        <div className="mt-5 text-[11px] font-medium text-ink-3">{L('快照', 'Snapshots')}</div>
        {msg && <div className="mt-1 text-[11.5px] text-ink-2">{msg}</div>}
        {(data?.snapshots ?? []).slice().reverse().map((s) => (
          <div key={s.id} className="mt-1 flex items-center gap-2 text-[11px]"><span className="mono shrink-0 text-ink-3">{fmtTime(s.created_at)}</span><span className="min-w-0 truncate" title={s.label ?? s.id}>{s.label ?? s.id}</span>
            <Button size="sm" variant="outline" className="ml-auto shrink-0 whitespace-nowrap" disabled={!parked} title={parked ? undefined : L('研究运行中不能回滚', 'Not while the study is running')} onClick={() => void rollbackTo(s.id)}>{L('回滚', 'Roll back')}</Button></div>
        ))}
        {data && !data.snapshots.length && <div className="mt-1 text-[11px] text-ink-3">{L('还没有快照（调度器做决定前会自动拍一张）。', 'No snapshots yet (the scheduler takes one before each decision).')}</div>}
      </aside>
    </div>
  );
}

const LABEL_TONE: Record<string, Tone> = { FORMALLY_VERIFIED: 'ok', EXACTLY_COMPUTED: 'ok', HUMAN_REVIEWED: 'ok', AI_REVIEWED: 'run', EMPIRICALLY_SUPPORTED: 'accent', PARTIAL_RESULT: 'warn', UNVERIFIED: 'warn', REFUTED: 'bad', KNOWN_RESULT: 'plain', STAGNATED: 'warn' };

export function EvidenceView({ id }: { id: string }) {
  const { data } = useResource<{ labels: { main: any; lemmas: any[] }; ledger: any; problems: string[] }>(`/research/${id}/evidence`, 10000);
  if (!data) return <Empty icon={<ShieldCheck size={20} />} title={L('正在读取证据账本…', 'Loading the evidence ledger…')} />;
  const { labels, ledger, problems } = data; const main = ledger.claims[0];
  return (
    <div className="h-full overflow-y-auto p-5">
      <div className="mx-auto flex max-w-[1100px] flex-col gap-4">
        <Panel title={L('主结论的证据', 'Evidence for the main statement')} sub={L('一个结论可以同时有多个标签；每个标签只表示它写明的含义。', 'A claim can carry several labels; each means exactly what it says.')} bodyClass="flex flex-col gap-2 p-3">
          {labels.main.labels.map((l: any) => (
            <div key={l.label} className="flex items-start gap-3"><Badge tone={LABEL_TONE[l.label] ?? 'plain'}>{l.label}</Badge><div className="text-[12.5px]">{l.meaning}{l.qualifier && <div className="text-[11.5px] text-warn">{l.qualifier}</div>}</div></div>
          ))}
        </Panel>
        <Panel title={L('追溯链', 'Trace')} sub={L('原问题 → 命题 → 路线/引理 → 证明候选 → 审稿 → 验证 → 结论', 'Problem → statement → routes/lemmas → candidates → reviews → verification → conclusion')} bodyClass="p-3">
          <KV k={L('原问题哈希', 'Problem hash')} v={ledger.problem.statementHash} mono />
          <KV k={L('主命题', 'Main statement')} v={`v${main.statementVersion ?? '—'} · ${main.status ?? '—'} · ${main.level ?? '—'}`} mono />
          <table className="mt-2 w-full text-[11.5px]"><thead className="text-left text-ink-3"><tr><th className="py-1">{L('路线', 'Route')}</th><th>{L('状态', 'Status')}</th><th>{L('推理步证据', 'Step evidence')}</th><th>{L('候选', 'Candidate')}</th><th>{L('失败原因', 'Failure')}</th></tr></thead>
            <tbody>{main.chain.routes.map((r: any) => <tr key={r.route} className="border-t border-line"><td className="mono py-1">{r.route.slice(0, 14)}</td><td><Badge tone={ROUTE_TONE[r.status] ?? 'plain'}>{r.status}</Badge></td><td className="mono">{r.stepLevel}{r.stepRef ? ` · ${String(r.stepRef).slice(0, 14)}` : ''}</td><td className="mono">{r.candidate ?? '—'}</td><td className="text-ink-3">{r.failure?.slice(0, 120) ?? ''}</td></tr>)}</tbody></table>
          <div className="mt-2 text-[11.5px] text-ink-3">{L('审稿记录', 'Reviews')}: <span className="mono">{main.chain.reviews.join(', ') || '—'}</span></div>
          {main.chain.verification.length > 0 && <div className="mt-1 text-[11.5px] text-ink-3">{L('验证', 'Verification')}: {main.chain.verification.map((v: any) => `${v.kind} (${v.relation}, ${v.level})`).join(' · ')}</div>}
        </Panel>
        {labels.lemmas.length > 0 && (
          <Panel title={L('引理', 'Lemmas')} bodyClass="p-3">
            {labels.lemmas.map((c: any) => <div key={c.claimId} className="flex items-start gap-2 border-t border-line py-1.5 first:border-0"><div className="flex shrink-0 gap-1">{c.labels.map((l: any) => <Badge key={l.label} tone={LABEL_TONE[l.label] ?? 'plain'}>{l.label}</Badge>)}</div><div className="min-w-0 text-[12px]"><span className="font-medium">{c.label}</span> <Tex>{c.statement}</Tex>{c.labels[0]?.qualifier && <div className="text-[11px] text-warn">{c.labels[0].qualifier}</div>}</div></div>)}
          </Panel>
        )}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title={L('模型', 'Models')} bodyClass="p-3">{ledger.models.map((m: any) => <KV key={`${m.provider}${m.model}${m.reportedModel}`} k={`${m.provider ?? '—'} · ${m.model ?? L('默认', 'default')}`} v={`${m.calls} ${L('次调用', 'calls')}${m.reportedModel ? ` · ${L('报告型号', 'reported')} ${m.reportedModel}` : ''}`} mono />)}</Panel>
          <Panel title={L('工具版本', 'Tool versions')} bodyClass="p-3"><Code className="max-h-[180px]">{JSON.stringify(ledger.toolchain, null, 2)}</Code></Panel>
          <Panel title={L('预算使用', 'Budget usage')} bodyClass="p-3">{Object.entries(ledger.budgetUsage).map(([k, v]) => <KV key={k} k={k} v={fmtNum(v as number)} mono />)}</Panel>
          <Panel title={L('策略版本', 'Strategy')} bodyClass="p-3">{Object.entries(ledger.strategy).map(([k, v]) => <KV key={k} k={k} v={String(v)} mono />)}</Panel>
        </div>
        <Panel title={L('完整性', 'Integrity')} sub={L('哈希只说明记录没被改过，不说明内容正确。', 'Hashes show the records were not changed — not that their content is correct.')} bodyClass="p-3">
          <KV k={L('根哈希', 'Root hash')} v={ledger.rootHash} mono />
          <KV k={L('记录数', 'Records')} v={String(Object.keys(ledger.records).length)} />
          <div className={cn('mt-1 text-[12px]', problems.length ? 'text-bad' : 'text-ok')}>{problems.length ? problems.join('; ') : L('所有记录与数据库一致。', 'All records match the database.')}</div>
        </Panel>
      </div>
    </div>
  );
}

const ACT_TONE: Record<string, Tone> = { SUCCEEDED: 'ok', RUNNING: 'run', FAILED: 'bad', BLOCKED: 'warn', CANCELLED: 'idle' };

export function ObservatoryView({ id, agent }: { id: string; agent: Record<string, AgentEvent[]> }) {
  const { data: acts } = useResource<any[]>(`/research/${id}/actions`, 4000);
  const { data: decisions } = useResource<any[]>(`/research/${id}/decisions`, 4000);
  const [filter, setFilter] = useState<'all' | 'model' | 'tool'>('all');
  const [open, setOpen] = useState<string>();
  const list = (acts ?? []).filter((a) => filter === 'all' || a.kind === filter).slice().reverse();
  const running = (acts ?? []).filter((a) => a.state === 'RUNNING');
  if (acts && !acts.length) return <Empty icon={<Telescope size={20} />} title={L('还没有行动记录', 'No actions recorded yet')}>{L('每次模型调用和工具调用都会出现在这里。', 'Every model call and tool call appears here.')}</Empty>;
  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)_400px]">
      <div className="flex min-h-0 flex-col">
        <div className="flex items-center gap-2 border-b border-line px-4 py-2 text-[11.5px] text-ink-3">
          {(['all', 'model', 'tool'] as const).map((f) => <button key={f} onClick={() => setFilter(f)} className={cn('rounded-[6px] px-2 py-0.5', filter === f ? 'bg-accent-soft text-ink' : 'hover:bg-panel-2')}>{f === 'all' ? L('全部', 'All') : f === 'model' ? L('模型调用', 'Model calls') : L('工具调用', 'Tool calls')}</button>)}
          <span className="ml-auto">{L('只显示系统记录的行动、输入摘要和输出，不显示模型的内部思考。', 'Shows recorded actions, inputs and outputs — not a model\'s hidden reasoning.')}</span>
        </div>
        {running.length > 0 && <div className="border-b border-line px-4 py-2 text-[12px]">{running.map((a) => <span key={a.id} className="mr-3 inline-flex items-center gap-1.5"><Dot tone="run" live />{a.name} · {a.executor?.slot ?? a.kind} {a.model ? `· ${a.model}` : ''}</span>)}</div>}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <table className="w-full text-[11.5px]"><thead className="sticky top-0 bg-panel text-left text-ink-3"><tr><th className="px-4 py-1.5">{L('时间', 'Time')}</th><th>{L('行动', 'Action')}</th><th>{L('执行者', 'Executor')}</th><th>{L('状态', 'State')}</th><th>{L('资源', 'Resources')}</th></tr></thead>
            <tbody>{list.map((a) => (
              <Fragment key={a.id}>
                <tr onClick={() => setOpen(open === a.id ? undefined : a.id)} className="cursor-pointer border-t border-line hover:bg-panel-2">
                  <td className="mono px-4 py-1">{fmtTime(a.started_at)}</td>
                  <td><span className="mono text-[10px] text-ink-3">{a.kind}</span> {a.name}{a.attempt > 1 ? ` #${a.attempt}` : ''}</td>
                  {(() => { const ex = a.kind === 'model' ? `${a.executor?.slot ?? ''} · ${a.executor?.provider ?? ''}${a.reported_model ? ` · ${a.reported_model}` : a.model ? ` · ${a.model}` : ''}` : (a.tool_versions?.runner ?? a.tool_versions?.lean ?? '—'); return <td className="mono max-w-[240px] truncate" title={ex}>{ex}</td>; })()}
                  <td><Badge tone={ACT_TONE[a.state] ?? 'plain'}>{a.state}</Badge>{a.failure_kind ? <span className="ml-1 text-[10px] text-bad">{a.failure_kind}</span> : null}</td>
                  <td className="mono whitespace-nowrap pr-3">{a.resources ? [a.resources.tokens != null && `${fmtNum(a.resources.tokens)} tok`, a.resources.durationMs != null && `${(a.resources.durationMs / 1000).toFixed(1)} s`].filter(Boolean).join(' · ') : '—'}</td>
                </tr>
                {open === a.id && <tr><td colSpan={5} className="bg-panel-2 px-4 py-2"><div className="grid grid-cols-2 gap-3"><div><div className="text-[10.5px] text-ink-3">{L('输入摘要', 'Input summary')}</div><Code className="max-h-[160px]">{JSON.stringify({ ...a.input, contextHash: a.context_hash, policy: a.policy_version }, null, 2)}</Code></div><div><div className="text-[10.5px] text-ink-3">{L('输出（截断）', 'Output (truncated)')} · {a.output_hash?.slice(0, 12)}</div><Code className="max-h-[160px]">{a.output_preview ?? a.failure ?? '—'}</Code></div></div></td></tr>}
              </Fragment>
            ))}</tbody></table>
        </div>
      </div>
      <aside className="overflow-y-auto border-l border-line bg-panel p-3 text-[12px]">
        <div className="text-[11px] font-medium text-ink-3">{L('决策记录', 'Decisions')}</div>
        {(decisions ?? []).slice().reverse().slice(0, 60).map((d) => <Decision key={d.seq} d={d} />)}
        {decisions && !decisions.length && <div className="mt-1 text-ink-3">{L('还没有调度、选模型或防火墙决策（v1 线性策略下只有固定流程）。', 'No scheduler, routing or firewall decisions yet (the v1 linear policy follows a fixed path).')}</div>}
        <div className="mt-5 text-[11px] font-medium text-ink-3">{L('实时输出', 'Live output')}</div>
        {Object.entries(agent).map(([slot, evs]) => <div key={slot} className="mt-1"><div className="mono text-[10.5px] text-ink-3">{slot}</div><div className="line-clamp-3 text-[11.5px]">{evs.filter((e) => e.event.text).at(-1)?.event.text ?? evs.at(-1)?.event.type}</div></div>)}
      </aside>
    </div>
  );
}

function Decision({ d }: { d: any }) {
  const p = d.payload;
  const body = d.type === 'scheduler.decision' ? `${p.policy}: ${p.chosen ? `${p.chosen.kind} (score ${Number(p.chosen.score).toFixed(2)})` : '—'} · ${p.considered.length} ${L('个选项', 'options')}`
    : d.type === 'scheduler.switched' ? `${L('改审另一条路线', 'switched to another route')} · ${L('候选', 'candidate')} ${p.candidate} · ${L('分支', 'branch')} ${p.branch}`
    : d.type === 'scheduler.local_repair' ? `${L('局部修补', 'local repair')}: ${(p.lemmas ?? []).join(', ')}`
    : d.type === 'lemma.merged' ? `${L('合并为新候选', 'merged into')} ${p.candidate}${p.mainEstablished ? ` · ${L('主命题成立', 'main established')}` : ''}`
    : d.type === 'lemma.abandoned' ? p.reason
    : d.type === 'hypergraph.rollback' ? `${L('回滚到快照', 'rolled back to snapshot')} ${p.snapshotId} · ${String(p.restoredHash).slice(0, 12)}`
    : d.type === 'routing.decision' ? `${p.policy} → ${p.chosen ?? '—'} (${p.task})`
    : d.type === 'firewall.blocked' ? p.issues.map((i: any) => `${i.category} @ ${i.location}`).join('; ')
    : d.type === 'lemma.strategy' ? `${p.lemma}: ${p.strategy}`
    : d.type === 'formal.alignment' ? `${p.aligned ? L('一致', 'aligned') : L('不一致', 'NOT aligned')} · ${p.checks.map((c: any) => `${c.check}=${c.equivalent ? '✓' : '✗'}`).join(' ')}`
    : d.type === 'context.built' ? `${p.tokens} tok${p.undefinedSymbols?.length ? ` · ${L('未定义符号', 'undefined')}: ${p.undefinedSymbols.join(', ')}` : ''}`
    : JSON.stringify(p).slice(0, 140);
  const tone: Tone = d.type.startsWith('firewall') ? 'bad' : d.type === 'lemma.abandoned' ? 'warn' : d.type === 'lemma.merged' ? 'ok' : 'run';
  return (
    <details className="mt-1.5 rounded-[7px] border border-line p-2">
      <summary className="cursor-pointer list-none"><div className="flex items-center gap-1.5"><Dot tone={tone} /><span className="mono text-[10.5px]">{d.type}</span><span className="mono ml-auto text-[10px] text-ink-3">{fmtTime(d.ts)}</span></div><div className="mt-0.5 line-clamp-3 break-words text-[11.5px]">{body}</div></summary>
      {d.type === 'scheduler.decision' && <table className="mt-1 w-full text-[10.5px]"><thead className="text-ink-3"><tr><th className="text-left">action</th><th>P</th><th>I</th><th>V</th><th>R</th><th>D</th><th>C</th><th>K</th><th>score</th></tr></thead><tbody>{p.considered.map((a: any, i: number) => <tr key={i} className={cn(p.chosen?.route === a.route && p.chosen?.kind === a.kind && 'text-accent')}><td>{a.kind}</td>{['P', 'I', 'V', 'R', 'D', 'C', 'K'].map((k) => <td key={k} className="mono text-center">{Number(a.terms[k]).toFixed(2)}</td>)}<td className="mono text-center">{Number(a.score).toFixed(2)}</td></tr>)}</tbody></table>}
      {d.type !== 'scheduler.decision' && <Code className="mt-1 max-h-[160px]">{JSON.stringify(p, null, 2)}</Code>}
    </details>
  );
}
