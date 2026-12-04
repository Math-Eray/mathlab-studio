import { useMemo, useState } from 'react';
import { ReactFlow, Background, Controls, MarkerType, Handle, Position, type Edge, type Node, type NodeProps } from '@xyflow/react';
import dagre from '@dagrejs/dagre';
import { BookOpen, Cpu, FileText, GitBranch, ShieldCheck } from 'lucide-react';
import { useResource, fmtNum, fmtTime, type LiveEvent, type AgentEvent } from '../api';
import { Badge, Code, Dot, Empty, KV, Panel, SelectMenu, Tabs, Tex, cn, statusTone } from '../ui';
import { t, stateLabel } from '../i18n';

// ─── Workflow graph ─────────────────────────────────────────────────────────────
const LAYOUT: Record<string, [number, number, string]> = {
  PLANNING: [0, 120, 'Research Planner'], LITERATURE_RESEARCH: [220, 120, 'Literature'], WAITING_FOR_LITERATURE: [220, 0, 'Muse handoff'],
  FORMALIZING_PROBLEM: [441, 120, 'Formalize statement'], PARALLEL_PROVING: [661, 120, 'Proving'], CANDIDATE_SELECTION: [882, 120, 'Candidate proofs'],
  COUNTEREXAMPLE_SEARCH: [1102, 120, 'Counterexample search'], ADVERSARIAL_REVIEW: [1322, 120, 'Adversarial review'], PROOF_REPAIR: [1212, 260, 'Proof repair'], LEMMA_PROVING: [1212, 380, 'Lemma proving'], LEMMA_REVIEW: [1438, 380, 'Lemma review'],
  FORMAL_VERIFICATION: [1543, 120, 'Lean verification'], MANUSCRIPT_GENERATION: [1543, 300, 'Manuscript'], FINAL_REVIEW: [1322, 420, 'Triple review'],
  NOVELTY_AUDIT: [1102, 420, 'Novelty audit'], WAITING_FOR_HUMAN: [882, 420, 'Human approval'], READY_FOR_EXPORT: [661, 420, 'Research export'], COMPLETED: [441, 420, 'Completed'],
  REFUTED: [1543, 0, 'Refuted'],
};
const FLOW: Array<[string, string]> = [['PROOF_REPAIR', 'LEMMA_PROVING'], ['LEMMA_PROVING', 'LEMMA_REVIEW'], ['LEMMA_REVIEW', 'FORMAL_VERIFICATION'], ['PLANNING', 'LITERATURE_RESEARCH'], ['LITERATURE_RESEARCH', 'WAITING_FOR_LITERATURE'], ['WAITING_FOR_LITERATURE', 'FORMALIZING_PROBLEM'], ['LITERATURE_RESEARCH', 'FORMALIZING_PROBLEM'], ['FORMALIZING_PROBLEM', 'PARALLEL_PROVING'], ['PARALLEL_PROVING', 'CANDIDATE_SELECTION'], ['CANDIDATE_SELECTION', 'COUNTEREXAMPLE_SEARCH'], ['COUNTEREXAMPLE_SEARCH', 'ADVERSARIAL_REVIEW'], ['ADVERSARIAL_REVIEW', 'FORMAL_VERIFICATION'], ['ADVERSARIAL_REVIEW', 'PROOF_REPAIR'], ['PROOF_REPAIR', 'ADVERSARIAL_REVIEW'], ['PROOF_REPAIR', 'COUNTEREXAMPLE_SEARCH'], ['ADVERSARIAL_REVIEW', 'MANUSCRIPT_GENERATION'], ['FORMAL_VERIFICATION', 'MANUSCRIPT_GENERATION'], ['MANUSCRIPT_GENERATION', 'FINAL_REVIEW'], ['FINAL_REVIEW', 'PROOF_REPAIR'], ['FINAL_REVIEW', 'MANUSCRIPT_GENERATION'], ['FINAL_REVIEW', 'NOVELTY_AUDIT'], ['NOVELTY_AUDIT', 'MANUSCRIPT_GENERATION'], ['NOVELTY_AUDIT', 'WAITING_FOR_HUMAN'], ['WAITING_FOR_HUMAN', 'READY_FOR_EXPORT'], ['READY_FOR_EXPORT', 'COMPLETED'], ['ADVERSARIAL_REVIEW', 'REFUTED'], ['CANDIDATE_SELECTION', 'PARALLEL_PROVING']];
const ROLLBACK = new Set(['LEMMA_REVIEW>LEMMA_PROVING', 'LEMMA_PROVING>PROOF_REPAIR', 'ADVERSARIAL_REVIEW>PROOF_REPAIR', 'FINAL_REVIEW>PROOF_REPAIR', 'FINAL_REVIEW>MANUSCRIPT_GENERATION', 'NOVELTY_AUDIT>MANUSCRIPT_GENERATION', 'CANDIDATE_SELECTION>PARALLEL_PROVING']);

function StateNode({ data }: NodeProps) {
  const d = data as { label: string; state: string; status: 'current' | 'visited' | 'idle' | 'failed'; runs: number; live: boolean };
  return (
    <div className={cn('w-[176px] rounded-[9px] border bg-panel px-2.5 py-2 transition-colors', d.status === 'current' ? 'border-run' : d.status === 'visited' ? 'border-line-strong' : d.status === 'failed' ? 'border-bad' : 'border-line opacity-60')}
      style={d.status === 'current' ? { boxShadow: '0 0 0 3px color-mix(in oklab, var(--run) 18%, transparent)' } : undefined}>
      <Handle type="target" position={Position.Left} className="!size-1.5 !border-0 !bg-line-strong" />
      <div className="flex items-center gap-1.5"><Dot tone={d.status === 'current' ? 'run' : d.status === 'visited' ? 'ok' : d.status === 'failed' ? 'bad' : 'idle'} live={d.status === 'current' && d.live} /><span className="truncate text-[11.5px] font-medium text-ink">{t(d.label)}</span></div>
      <div className="mono mt-0.5 flex justify-between text-[9.5px] text-ink-3"><span className="truncate">{d.state}</span>{d.runs > 0 && <span>×{d.runs}</span>}</div>
      <Handle type="source" position={Position.Right} className="!size-1.5 !border-0 !bg-line-strong" />
    </div>
  );
}
const nodeTypes = { state: StateNode };

export function WorkflowView({ id, r, events }: { id: string; r: any; events: LiveEvent[] }) {
  const [sel, setSel] = useState<string>();
  const { data: runs } = useResource<any[]>(`/research/${id}/node-runs`, 4000);
  const transitions = events.filter((e) => e.type === 'state.transition').map((e) => e.payload as { from: string; to: string; note?: string });
  const visits = new Map<string, number>(); const traversed = new Map<string, number>();
  for (const tr of transitions) { visits.set(tr.to, (visits.get(tr.to) ?? 0) + 1); traversed.set(`${tr.from}>${tr.to}`, (traversed.get(`${tr.from}>${tr.to}`) ?? 0) + 1); }
  const current = r.state === 'PAUSED' || r.state === 'WAITING_FOR_HUMAN' ? r.resume_state : r.state;
  const nodes: Node[] = Object.entries(LAYOUT).map(([state, [x, y, label]]) => ({ id: state, type: 'state', position: { x, y }, data: { label, state, runs: visits.get(state) ?? 0, live: r.running, status: state === current ? (r.state === 'FAILED' ? 'failed' : 'current') : visits.has(state) ? (state === 'REFUTED' ? 'failed' : 'visited') : 'idle' } }));
  const edges: Edge[] = FLOW.map(([a, b]) => {
    const k = `${a}>${b}`; const n = traversed.get(k) ?? 0; const back = ROLLBACK.has(k);
    const color = n ? (back ? 'var(--bad)' : 'var(--ok)') : 'var(--line-strong)';
    return { id: k, source: a, target: b, animated: n > 0 && current === a, label: n > 1 ? `×${n}` : undefined, labelStyle: { fill: 'var(--ink-3)', fontSize: 10, fontFamily: 'var(--font-mono)' }, labelBgStyle: { fill: 'var(--panel)' }, style: { stroke: color, strokeWidth: n ? 1.6 : 1, strokeDasharray: back ? '4 3' : undefined }, markerEnd: { type: MarkerType.ArrowClosed, color, width: 14, height: 14 }, type: back ? 'smoothstep' : 'default' };
  });
  const selRuns = (runs ?? []).filter((x) => sel && (x.node === sel || x.node.startsWith(sel.split('_')[0]!)));
  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)_340px]">
      <div className="relative">
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView fitViewOptions={{ padding: 0.12 }} nodesDraggable={false} onNodeClick={(_, n) => setSel(n.id)} proOptions={{ hideAttribution: true }} minZoom={0.3}>
          <Background gap={22} size={1} color="var(--line)" />
          <Controls showInteractive={false} />
        </ReactFlow>
        <div className="pointer-events-none absolute left-4 top-3 flex gap-3 text-[10.5px] text-ink-3">
          <span className="flex items-center gap-1"><span className="h-[2px] w-4 bg-ok" /> {t('traversed')}</span>
          <span className="flex items-center gap-1"><span className="h-[2px] w-4 border-t-2 border-dashed border-bad" /> {t('rollback')}</span>
          <span className="flex items-center gap-1"><Dot tone="run" /> {t('current')}</span>
        </div>
      </div>
      <aside className="overflow-y-auto border-l border-line bg-panel p-3">
        {sel ? (
          <>
            <div className="mono text-[11px] text-ink-3">{t('node')}</div>
            <div className="text-[13px] font-semibold">{t(LAYOUT[sel]?.[2] ?? sel)}</div>
            <div className="mt-3 flex flex-col gap-2">
              {selRuns.length ? selRuns.map((x) => (
                <div key={x.id} className="rounded-[8px] border border-line p-2.5">
                  <div className="flex items-center gap-1.5"><Dot tone={x.status === 'SUCCEEDED' ? 'ok' : x.status === 'RUNNING' ? 'run' : 'bad'} live={x.status === 'RUNNING'} /><span className="mono text-[11px]">{x.slot ?? x.node}</span><Badge className="ml-auto" mono>{x.status}</Badge></div>
                  <KV k={t('provider / model')} v={`${x.provider ?? 'tool'} · ${x.model ?? '—'}`} mono />
                  {x.effort && <KV k={t('effort')} v={x.effort} mono />}
                  <KV k={t('attempts · tokens')} v={`${x.attempt} · ${fmtNum(x.tokens)}`} mono />
                  {x.duration_ms != null && <KV k={t('duration')} v={`${(x.duration_ms / 1000).toFixed(1)} s`} mono />}
                  {x.error && <div className="mt-1 text-[11px] text-bad">{x.error_class}: {x.error}</div>}
                </div>
              )) : <div className="text-[12px] text-ink-3">{t('No runs recorded for this node yet.')}</div>}
            </div>
          </>
        ) : (
          <>
            <div className="text-[12.5px] font-semibold">{t('Transitions')}</div>
            <ol className="mt-2 flex flex-col gap-1">
              {transitions.slice().reverse().map((tr, i) => (
                <li key={i} className="text-[11.5px]"><span className="text-ink-3">{stateLabel(tr.from)}</span> → <span className={cn(ROLLBACK.has(`${tr.from}>${tr.to}`) ? 'text-bad' : 'text-ink')}>{stateLabel(tr.to)}</span>{tr.note && <div className="pl-3 text-[10.5px] text-ink-3">{t(tr.note)}</div>}</li>
              ))}
            </ol>
            {!transitions.length && <div className="mt-2 text-[12px] text-ink-3">{t('Click a node to inspect its runs.')}</div>}
          </>
        )}
      </aside>
    </div>
  );
}

// ─── Agent command center ───────────────────────────────────────────────────────
export function AgentsView({ id, r, agent }: { id: string; r: any; agent: Record<string, AgentEvent[]> }) {
  const { data: runs } = useResource<any[]>(`/research/${id}/node-runs`, 3000);
  const slots: any[] = r.config.slots;
  const toolRuns = (runs ?? []).filter((x) => !x.slot);
  return (
    <div className="h-full overflow-y-auto p-4">
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3">
        {slots.map((s) => {
          const mine = (runs ?? []).filter((x) => x.slot === s.slot);
          const last = mine.at(-1);
          const live = agent[s.slot] ?? [];
          const text = live.filter((e) => e.event.type === 'text').map((e) => e.event.text).join('').slice(-600);
          const usage = live.filter((e) => e.event.type === 'usage').at(-1)?.event.status;
          const skipped = r.working.skippedSlots?.[s.slot];
          const tone = !last ? 'idle' : last.status === 'RUNNING' ? 'run' : last.status === 'SUCCEEDED' ? 'ok' : 'bad';
          return (
            <Panel key={s.slot} title={<span className="mono">{s.slot}</span>} actions={<><Badge>{s.role}</Badge><Dot tone={tone} live={tone === 'run'} /></>} bodyClass="p-3">
              <KV k={t('provider')} v={s.provider} mono />
              <KV k={t('model (configured)')} v={s.model ?? t('manual / user-chosen')} mono />
              <KV k={t('model (reported)')} v={last?.model ?? '—'} mono />
              <KV k={t('effort')} v={s.effort ?? '—'} mono />
              <KV k={t('session')} v={last?.session_id ? last.session_id.slice(0, 18) + '…' : '—'} mono />
              <KV k={t('calls · tokens')} v={`${mine.length} · ${fmtNum(mine.reduce((a, x) => a + (x.tokens ?? 0), 0))}`} mono />
              {last?.started_at && <KV k={t('last run')} v={`${stateLabel(last.node)} · ${fmtTime(last.started_at)}`} />}
              {usage && <KV k={t('plan usage')} v={<Badge tone={usage.state === 'limited' ? 'bad' : usage.state === 'warning' ? 'warn' : 'ok'}>{usage.window ?? ''} {usage.utilization != null ? `${Math.round(usage.utilization * 100)}%` : usage.state}</Badge>} />}
              {skipped && <div className="mt-1 text-[11px] text-warn">{t('Skipped by user:')} {skipped}</div>}
              {last?.error && <div className="mt-1.5 rounded-[6px] border border-bad/30 px-2 py-1 text-[11px] text-bad">{last.error_class}: {last.error.slice(0, 220)}</div>}
              {text && <div className="mono mt-2 max-h-[96px] overflow-hidden rounded-[6px] bg-panel-2 p-2 text-[10.5px] leading-snug text-ink-2">{text}</div>}
              {!text && tone === 'run' && <div className="mt-2 text-[11px] text-ink-3">{t('Working… only the provider\'s visible output is shown, never hidden reasoning.')}</div>}
            </Panel>
          );
        })}
        <Panel title={<span className="flex items-center gap-1.5"><Cpu size={12} /> {t('Tool agents')}</span>} bodyClass="p-3">
          <KV k="Lean 4" v={r.working.formal?.verified ? <Badge tone="ok">{t('kernel-checked')}</Badge> : r.working.formalAttempts ? <Badge tone="warn">{t('{n} attempt(s)', { n: r.working.formalAttempts })}</Badge> : '—'} />
          <KV k={t('SymPy / Z3 runs')} v={toolRuns.filter((x) => x.node === 'SYMPY').length} mono />
          <KV k={t('Literature searches')} v={toolRuns.filter((x) => x.node.includes('DB')).length} mono />
          <KV k={t('tool executions')} v={r.working.toolExecutions} mono />
        </Panel>
      </div>
    </div>
  );
}

// ─── Proof explorer ─────────────────────────────────────────────────────────────
function ProofNodeBox({ data }: NodeProps) {
  const d = data as { n: any };
  const tone = statusTone(d.n.status);
  return (
    <div className="w-[190px] rounded-[8px] border bg-panel px-2.5 py-1.5" style={{ borderColor: `color-mix(in oklab, var(--${tone === 'plain' ? 'line-strong' : tone === 'idle' ? 'idle' : tone}) 70%, var(--line))` }}>
      <Handle type="target" position={Position.Top} className="!size-1 !border-0 !bg-transparent" />
      <div className="flex items-center gap-1.5"><Dot tone={tone} /><span className="mono text-[9.5px] text-ink-3">{d.n.kind}</span><span className="ml-auto mono truncate text-[10px] text-ink-2">{d.n.label}</span></div>
      <div className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-ink">{d.n.statement.replace(/\$/g, '')}</div>
      <Handle type="source" position={Position.Bottom} className="!size-1 !border-0 !bg-transparent" />
    </div>
  );
}
const proofTypes = { p: ProofNodeBox };
export function ProofView({ id, selected }: { id: string; selected?: string }) {
  const { data } = useResource<{ nodes: any[]; edges: any[] }>(`/research/${id}/graph`, 5000);
  const [sel, setSel] = useState<any>();
  const [hideSuperseded, setHide] = useState(true);
  const candidates = useMemo(() => [...new Set((data?.nodes ?? []).map((n) => n.payload?.candidate).filter(Boolean))] as string[], [data]);
  const [cand, setCand] = useState<string>();
  const shown = cand ?? (selected && candidates.includes(selected) ? selected : candidates.at(-1));
  const { nodes, edges } = useMemo((): { nodes: Node[]; edges: Edge[] } => {
    if (!data) return { nodes: [] as Node[], edges: [] as Edge[] };
    const list = data.nodes.filter((n) => (!hideSuperseded || n.status !== 'SUPERSEDED') && (!n.payload?.candidate || n.payload.candidate === shown));
    const keep = new Set(list.map((n) => n.id));
    const g = new dagre.graphlib.Graph(); g.setGraph({ rankdir: 'TB', nodesep: 26, ranksep: 46 }); g.setDefaultEdgeLabel(() => ({}));
    list.forEach((n) => g.setNode(n.id, { width: 190, height: 52 }));
    const es = data.edges.filter((e) => keep.has(e.src) && keep.has(e.dst) && e.type !== 'SUPERSEDES');
    es.forEach((e) => g.setEdge(e.src, e.dst));
    dagre.layout(g);
    return {
      nodes: list.map((n) => ({ id: n.id, type: 'p', position: { x: g.node(n.id).x - 95, y: g.node(n.id).y - 26 }, data: { n } })),
      edges: es.map((e) => ({ id: e.id, source: e.src, target: e.dst, label: e.type === 'DEPENDS_ON' ? undefined : e.type.toLowerCase(), labelStyle: { fontSize: 9, fill: 'var(--ink-3)' }, labelBgStyle: { fill: 'var(--panel)' }, style: { stroke: e.type === 'CONTRADICTS' ? 'var(--bad)' : e.type === 'VERIFIED_BY' ? 'var(--ok)' : 'var(--line-strong)' }, markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12, color: 'var(--line-strong)' } })),
    };
  }, [data, hideSuperseded, shown]);
  if (data && !data.nodes.length) return <Empty icon={<GitBranch size={20} />} title={t('No proof structure yet')}>{t('Lemmas and steps appear here once a solver returns a candidate.')}</Empty>;
  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)_360px]">
      <div className="relative">
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={proofTypes} fitView onNodeClick={(_, n) => setSel((n.data as any).n)} nodesDraggable={false} proOptions={{ hideAttribution: true }} minZoom={0.2}>
          <Background gap={22} size={1} color="var(--line)" /><Controls showInteractive={false} />
        </ReactFlow>
        <div className="absolute left-4 right-4 top-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[7px] border border-line bg-panel px-2.5 py-1.5 text-[10.5px] text-ink-3 sm:right-auto">
          {[['VERIFIED', 'verified'], ['VERIFYING', 'reviewed / verifying'], ['UNPROVED', 'unproved'], ['ERROR', 'error'], ['NOT_STARTED', 'not started']].map(([s, l]) => <span key={s} className="flex items-center gap-1 whitespace-nowrap"><Dot tone={statusTone(s!)} />{t(l!)}</span>)}
          <label className="ml-2 flex items-center gap-1 whitespace-nowrap"><input type="checkbox" checked={hideSuperseded} onChange={(e) => setHide(e.target.checked)} /> {t('hide superseded')}</label>
          <div className="ml-2 w-[180px] shrink-0">
            <SelectMenu
              ariaLabel={t('Candidate')}
              value={shown ?? ''}
              options={candidates.map((c) => ({ value: c, label: `${c}${c === selected ? ` ${t('(selected)')}` : ''}` }))}
              onChange={(v) => setCand(v)}
            />
          </div>
        </div>
      </div>
      <aside className="overflow-y-auto border-l border-line bg-panel p-3">
        {sel ? (
          <div className="rise flex flex-col gap-2">
            <div className="flex items-center gap-2"><Badge tone={statusTone(sel.status)}>{sel.status}</Badge><span className="mono text-[11px] text-ink-3">{sel.kind} · {sel.label} · v{sel.version}</span></div>
            <div className="rounded-[8px] border border-line bg-panel-2 p-2.5 text-[13px]"><Tex block>{sel.statement}</Tex></div>
            {sel.payload?.proof && <><div className="text-[11px] text-ink-3">{t('Proof')}</div><div className="text-[12.5px]"><Tex block>{sel.payload.proof}</Tex></div></>}
            {sel.payload?.justification && <><div className="text-[11px] text-ink-3">{t('Justification')}</div><div className="text-[12.5px]"><Tex block>{sel.payload.justification}</Tex></div></>}
            <div className="text-[11px] text-ink-3">{t('Dependencies')}</div>
            <ul className="text-[11.5px]">{(data?.edges ?? []).filter((e) => e.src === sel.id).map((e) => { const tn = data!.nodes.find((n) => n.id === e.dst); return <li key={e.id} className="flex items-center gap-1.5 py-0.5"><span className="mono text-[10px] text-ink-3">{e.type.toLowerCase()}</span><Dot tone={statusTone(tn?.status ?? '')} /><span className="truncate">{tn?.label}</span></li>; })}</ul>
            {Object.keys(sel.payload ?? {}).length > 0 && <Code className="max-h-[200px]">{JSON.stringify(sel.payload, null, 2)}</Code>}
          </div>
        ) : <div className="text-[12px] text-ink-3">{t('Select a node to see its statement, proof, dependencies and verification history.')}</div>}
      </aside>
    </div>
  );
}

// ─── Reviews ────────────────────────────────────────────────────────────────────
export function ReviewsView({ id, r }: { id: string; r: any }) {
  const { data: reviews } = useResource<any[]>(`/research/${id}/reviews`, 5000);
  const { data: issues } = useResource<any[]>(`/research/${id}/issues`, 5000);
  const finals = (reviews ?? []).filter((x) => x.kind === 'final');
  const hashes = [...new Set(finals.map((f) => f.artifact_hash))].reverse();
  const adv = (reviews ?? []).filter((x) => x.kind === 'adversarial').reverse();
  const current = r.working.manuscript?.hash;
  return (
    <div className="h-full overflow-y-auto p-4">
      <div className="flex flex-col gap-4">
        {hashes.map((h) => {
          const group = finals.filter((f) => f.artifact_hash === h);
          const strict = group.length === 3 && group.every((g) => g.verdict === 'PASS');
          return (
            <section key={h}>
              <div className="mb-2 flex items-center gap-2"><h3 className="text-[12.5px] font-semibold">{t('Independent final review')}</h3><span className="mono text-[10.5px] text-ink-3">{t('manuscript')} {h.slice(0, 16)}…</span>{h === current ? <Badge tone="accent">{t('current')}</Badge> : <Badge>{t('superseded — not counted')}</Badge>}<Badge tone={strict ? 'ok' : 'warn'} className="ml-auto">{strict ? t('strict triple pass') : t('{n}/3 pass', { n: group.filter((g) => g.verdict === 'PASS').length })}</Badge></div>
              <div className="grid grid-cols-3 gap-3">{group.map((g) => <ReviewCard key={g.id} rv={g} issues={(issues ?? []).filter((i) => i.review_id === g.id)} />)}</div>
            </section>
          );
        })}
        <section>
          <h3 className="mb-2 text-[12.5px] font-semibold">{t('Adversarial reviews')}</h3>
          <div className="grid grid-cols-2 gap-3">{adv.map((g) => <ReviewCard key={g.id} rv={g} issues={(issues ?? []).filter((i) => i.review_id === g.id)} />)}</div>
          {!adv.length && !hashes.length && <Empty title={t('No reviews yet')} />}
        </section>
      </div>
    </div>
  );
}
function ReviewCard({ rv, issues }: { rv: any; issues: any[] }) {
  const j = rv.json;
  return (
    <Panel title={<span className="mono">{rv.slot}</span>} sub={rv.model} actions={<Badge tone={statusTone(rv.verdict)}>{rv.verdict}{j.modelVerdict && j.modelVerdict !== rv.verdict ? ` ${t('(model said {v})', { v: j.modelVerdict })}` : ''}</Badge>} bodyClass="p-3">
      <p className="text-[12px] text-ink-2"><Tex>{j.summary ?? ''}</Tex></p>
      <div className="mt-1 text-[10.5px] text-ink-3">{t('coverage:')} {j.coverage}</div>
      <ul className="mt-2 flex flex-col gap-1.5">
        {issues.map((i) => (
          <li key={i.id} className="rounded-[7px] border border-line p-2">
            <div className="flex items-center gap-1.5"><Badge tone={statusTone(i.severity)}>{i.severity}</Badge><span className="mono text-[10.5px] text-ink-3">{i.category} @ {i.location}</span><Badge tone={statusTone(i.status)} className="ml-auto">{i.status}</Badge></div>
            <div className="mt-1 text-[12px]"><Tex>{i.description}</Tex></div>
            {i.required_repair && <div className="mt-0.5 text-[11px] text-ink-3">{t('Repair:')} <Tex>{i.required_repair}</Tex></div>}
          </li>
        ))}
      </ul>
      <div className="mono mt-2 text-[9.5px] text-ink-3">{rv.artifact_type} {rv.artifact_id} · {rv.artifact_hash.slice(0, 12)} · {fmtTime(rv.created_at)}</div>
    </Panel>
  );
}

// ─── Verification center ────────────────────────────────────────────────────────
export function VerificationView({ id, r }: { id: string; r: any }) {
  const { data: files } = useResource<any[]>(`/research/${id}/artifacts`, 6000);
  const w = r.working;
  const attempts = (files ?? []).filter((f) => /^formalization\/attempt-\d+\/formal-verification\.json$/.test(f.path)).sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
  const [open, setOpen] = useState<string>();
  const { data: report } = useResource<any>(open ? `/research/${id}/file?path=${encodeURIComponent(open)}` : null);
  const { data: candidate } = useResource<any[]>(`/research/${id}/candidates`, 6000);
  const sel = (candidate ?? []).find((c) => c.id === w.selectedCandidate);
  const exp = (files ?? []).filter((f) => f.path.startsWith('experiments/'));
  return (
    <div className="grid h-full grid-cols-1 content-start gap-3 overflow-y-auto p-4 xl:grid-cols-2">
      <Panel title={<span className="flex items-center gap-1.5"><ShieldCheck size={13} /> Lean 4</span>} bodyClass="p-3">
        <KV k="mode" v={r.config.mode} mono />
        <KV k={t('statement aligned (independent check)')} v={w.formal ? <Badge tone={w.formal.aligned ? 'ok' : 'warn'}>{w.formal.aligned ? 'aligned' : t('needs confirmation')}</Badge> : '—'} />
        <KV k={t('kernel check')} v={w.formal?.verified ? <Badge tone="ok">{t('PASSED')}</Badge> : <Badge tone={w.formalAttempts ? 'warn' : 'plain'}>{w.formalAttempts ? t('not yet ({n} attempts)', { n: w.formalAttempts }) : t('not run')}</Badge>} />
        {w.formal?.report && <><KV k={t('toolchain')} v={w.formal.report.toolchain} mono /><KV k={t('axioms')} v={(w.formal.report.axioms ?? []).join(', ') || 'none'} mono /><KV k={t('isolation')} v={w.formal.report.isolation} mono /></>}
        {w.formal && <><div className="mt-2 text-[11px] text-ink-3">{t('Locked statement')} · {w.formal.hash.slice(0, 16)}</div><Code className="mt-1">{w.formal.statement}</Code></>}
        {w.formal?.report?.source && <><div className="mt-2 text-[11px] text-ink-3">{t('Accepted proof')}</div><Code className="mt-1 max-h-[300px]">{w.formal.report.source}</Code></>}
        <div className="mt-3 text-[11px] text-ink-3">{t('Attempts')}</div>
        <div className="mt-1 flex flex-wrap gap-1">{attempts.map((a) => <button key={a.path} onClick={() => setOpen(a.path)} className={cn('mono rounded-[5px] border px-1.5 py-0.5 text-[10.5px]', open === a.path ? 'border-accent text-ink' : 'border-line text-ink-3')}>{a.path.split('/')[1]}</button>)}</div>
        {report && <div className="mt-2"><div className="flex gap-1.5"><Badge tone={report.ok ? 'ok' : 'bad'}>{report.stage}</Badge>{report.guardIssues?.map((g: any) => <Badge key={g.rule} tone="bad">{g.rule}</Badge>)}{report.untrustedAxioms?.length > 0 && <Badge tone="bad">untrusted: {report.untrustedAxioms.join(', ')}</Badge>}</div><Code className="mt-1 max-h-[220px]">{report.compileOutput || '(no output)'}</Code></div>}
      </Panel>
      <div className="flex flex-col gap-3">
        <Panel title={t('Open proof obligations')} sub={sel ? sel.id : ''} bodyClass="p-3">
          {sel ? (<ul className="flex flex-col gap-1 text-[12px]">{[...sel.json.unresolvedObligations.map((o: string) => ['obligation', o]), ...sel.json.lemmas.filter((l: any) => l.status === 'unproved').map((l: any) => [`lemma ${l.id}`, l.statement])].map(([k, v]: any, i: number) => <li key={i} className="flex gap-2"><Badge tone="warn">{t(String(k).split(' ')[0]!)}{String(k).includes(' ') ? ` ${String(k).split(' ').slice(1).join(' ')}` : ''}</Badge><Tex>{v}</Tex></li>)}{!sel.json.unresolvedObligations.length && !sel.json.lemmas.some((l: any) => l.status === 'unproved') && <li className="text-ink-3">{t('None declared by the selected candidate (declarations are model claims until reviewed or verified).')}</li>}</ul>) : <span className="text-[12px] text-ink-3">{t('No candidate selected yet.')}</span>}
        </Panel>
        <Panel title={t('Sandboxed computations')} sub={t('exact evidence for the computed cases only — never a proof')} bodyClass="p-3">
          {exp.map((f) => <ExperimentFile key={f.path} id={id} path={f.path} />)}
          {!exp.length && <span className="text-[12px] text-ink-3">{t('No computations yet.')}</span>}
        </Panel>
      </div>
    </div>
  );
}
function ExperimentFile({ id, path }: { id: string; path: string }) {
  const { data } = useResource<any[]>(`/research/${id}/file?path=${encodeURIComponent(path)}`);
  return <div className="mb-2">{(data ?? []).map((e, i) => <div key={i} className="mb-1.5 rounded-[7px] border border-line p-2"><div className="flex items-center gap-1.5 text-[11.5px]"><Dot tone={e.ok ? 'ok' : 'bad'} />{e.purpose}<Badge className="ml-auto" mono>{e.isolation}</Badge></div><pre className="mono mt-1 max-h-[80px] overflow-auto text-[10.5px] text-ink-2">{e.stdout}</pre></div>)}</div>;
}

// ─── Literature ─────────────────────────────────────────────────────────────────
export function LiteratureView({ id }: { id: string }) {
  const { data } = useResource<any[]>(`/research/${id}/literature`, 8000);
  const [q, setQ] = useState('');
  const rows = (data ?? []).filter((l) => !q || `${l.title} ${l.doi ?? ''} ${l.arxiv_id ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  if (data && !data.length) return <Empty icon={<BookOpen size={20} />} title={t('No literature yet')} />;
  return (
    <div className="flex h-full flex-col p-4">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Filter by title, DOI, arXiv id…')} className="mb-3 h-[30px] w-[360px] rounded-[7px] border border-line bg-panel px-2.5 text-[12px] outline-none focus:border-accent" />
      <div className="min-h-0 flex-1 overflow-auto rounded-[10px] border border-line bg-panel">
        <table className="w-full text-[12px]">
          <thead className="sticky top-0 bg-panel"><tr className="border-b border-line text-left text-[11px] text-ink-3"><th className="py-2 pl-3 font-medium">{t('Title')}</th><th className="font-medium">{t('Identifier')}</th><th className="font-medium">{t('Source')}</th><th className="font-medium">{t('Access')}</th><th className="pr-3 font-medium">Verification</th></tr></thead>
          <tbody>{rows.map((l) => (
            <tr key={l.id} className="border-b border-line align-top last:border-0">
              <td className="max-w-[520px] py-2 pl-3"><div className="text-ink">{l.title}</div><div className="text-[11px] text-ink-3">{(l.json.authors ?? []).slice(0, 4).join(', ')}{l.json.publicationDate ? ` · ${l.json.publicationDate}` : ''}</div>{l.json.abstract && <div className="mt-1 line-clamp-2 text-[11px] text-ink-3">{l.json.abstract}</div>}</td>
              <td className="mono py-2 text-[10.5px]">{l.doi ? <a className="text-accent hover:underline" href={`https://doi.org/${l.doi}`} target="_blank" rel="noreferrer noopener">doi:{l.doi}</a> : l.arxiv_id ? <a className="text-accent hover:underline" href={`https://arxiv.org/abs/${l.arxiv_id}`} target="_blank" rel="noreferrer noopener">arXiv:{l.arxiv_id}</a> : '—'}</td>
              <td className="py-2"><Badge>{l.source}</Badge></td>
              <td className="py-2"><Badge>{t(l.access_status.toLowerCase().replace('_', ' '))}</Badge></td>
              <td className="py-2 pr-3"><Badge tone={statusTone(l.verification)}>{l.verification}</Badge></td>
            </tr>))}</tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Memory explorer ────────────────────────────────────────────────────────────
const LAYERS = ['working', 'semantic', 'failure', 'proof', 'literature', 'episodic', 'procedural', 'checkpoints'] as const;
export function MemoryView({ id }: { id: string }) {
  const [layer, setLayer] = useState<(typeof LAYERS)[number]>('semantic');
  const { data } = useResource<any[]>(`/research/${id}/memory?layer=${layer}`, 6000);
  const [q, setQ] = useState('');
  const rows = (data ?? []).filter((x) => !q || JSON.stringify(x).toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 border-b border-line px-3"><Tabs tabs={LAYERS.map((l) => ({ id: l, label: t(l) }))} value={layer} onChange={setLayer} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search this layer…')} className="ml-auto h-[26px] w-[240px] rounded-[6px] border border-line bg-panel px-2 text-[11.5px] outline-none focus:border-accent" /></div>
      <div className="min-h-0 flex-1 overflow-auto p-4">
        {layer === 'working' && rows[0] ? <Code>{JSON.stringify(JSON.parse(rows[0].json), null, 2)}</Code> : (
          <div className="flex flex-col gap-1.5">
            {rows.map((x, i) => (
              <div key={x.id ?? x.seq ?? i} className="rounded-[8px] border border-line bg-panel p-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(x.status || x.verification_status || x.verification) && <Badge tone={statusTone(x.status ?? x.verification_status ?? x.verification)}>{x.status ?? x.verification_status ?? x.verification}</Badge>}
                  {(x.kind || x.type) && <span className="mono text-[10.5px] text-ink-3">{x.kind ?? x.type}</span>}
                  {x.scope && <Badge>{x.scope}</Badge>}{x.source && <span className="mono text-[10.5px] text-ink-3">{t('source:')} {x.source}</span>}
                  <span className="mono ml-auto text-[10px] text-ink-3">{fmtTime(x.created_at ?? x.ts)}</span>
                </div>
                <div className="mt-1 text-[12px]">{x.title && <span className="font-medium">{x.title}: </span>}<Tex>{String(x.content ?? x.description ?? x.statement ?? x.label ?? x.name ?? x.hash ?? x.state ?? '')}</Tex></div>
                {x.reason && <div className="mt-0.5 text-[11px] text-ink-3">{t('reason:')} {x.reason}{x.retry_conditions ? ` · ${t('retry if:')} ${x.retry_conditions}` : ''}</div>}
              </div>
            ))}
            {!rows.length && <Empty title={t('Nothing in this layer yet')} />}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Paper studio ───────────────────────────────────────────────────────────────
export function PaperView({ id, r }: { id: string; r: any }) {
  const { data: files } = useResource<any[]>(`/research/${id}/artifacts`, 6000);
  const versions = [...new Set((files ?? []).map((f) => /^manuscripts\/(v\d+)\//.exec(f.path)?.[1]).filter(Boolean))] as string[];
  const [v, setV] = useState<string>();
  const cur = v ?? versions.at(-1);
  const has = (p: string) => (files ?? []).some((f) => f.path === `manuscripts/${cur}/${p}`);
  const { data: tex } = useResource<string>(cur ? `/research/${id}/file?path=${encodeURIComponent(`manuscripts/${cur}/paper.tex`)}` : null);
  const { data: cites } = useResource<any[]>(cur ? `/research/${id}/file?path=${encodeURIComponent(`manuscripts/${cur}/citations.json`)}` : null);
  if (!versions.length) return <Empty icon={<FileText size={20} />} title={t('No manuscript yet')}>{t('A manuscript is written only after the proof passes adversarial review (and Lean, in strict mode).')}</Empty>;
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2">
        {versions.map((x) => <button key={x} onClick={() => setV(x)} className={cn('mono rounded-[5px] border px-2 py-0.5 text-[11px]', cur === x ? 'border-accent text-ink' : 'border-line text-ink-3')}>{x}</button>)}
        {cur === `v${r.working.manuscript?.version}` && <span className="mono text-[10.5px] text-ink-3">sha256 {r.working.manuscript.hash.slice(0, 20)}… · {t('frozen')}</span>}
        <div className="ml-auto flex gap-1.5">{(cites ?? []).map((c) => <Badge key={c.key} tone={statusTone(c.status === 'VERIFIED' ? 'VERIFIED' : 'UNVERIFIED')}>{c.key}: {c.status}</Badge>)}</div>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-2">
        <pre className="mono overflow-auto border-r border-line p-4 text-[11.5px] leading-[1.6] whitespace-pre-wrap text-ink-2">{typeof tex === 'string' ? tex : ''}</pre>
        {has('paper.pdf') ? <iframe title="paper.pdf" className="h-full w-full bg-white" src={`/api/v1/research/${id}/file?path=${encodeURIComponent(`manuscripts/${cur}/paper.pdf`)}`} /> : <Empty title={t('PDF not built')}>{t('Tectonic compiles the frozen LaTeX inside the sandbox; see build.log in the artifacts.')}</Empty>}
      </div>
    </div>
  );
}

// ─── Event log ──────────────────────────────────────────────────────────────────
export function EventsView({ events, connected }: { events: LiveEvent[]; connected: boolean }) {
  const [filter, setFilter] = useState('');
  const rows = events.filter((e) => !filter || e.type.includes(filter) || (e.node ?? '').toLowerCase().includes(filter.toLowerCase()));
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2"><Dot tone={connected ? 'ok' : 'bad'} live={connected} /><span className="text-[11.5px] text-ink-3">{connected ? t('live') : t('disconnected')} · {t('append-only, hash-chained log')}</span><input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t('filter type or node…')} className="ml-auto h-[26px] w-[220px] rounded-[6px] border border-line bg-panel px-2 text-[11.5px] outline-none focus:border-accent" /></div>
      <div className="mono min-h-0 flex-1 overflow-auto px-4 py-2 text-[11px]">
        {rows.slice().reverse().map((e) => (
          <div key={e.seq} className="grid grid-cols-[46px_64px_200px_1fr] gap-2 border-b border-line/60 py-[3px]">
            <span className="text-ink-3">#{e.seq}</span><span className="text-ink-3">{e.ts.slice(11, 19)}</span>
            <span className={cn(e.type.includes('fail') || e.type.includes('error') ? 'text-bad' : e.type.startsWith('state') ? 'text-accent' : 'text-ink')}>{e.type}</span>
            <span className="truncate text-ink-3" title={JSON.stringify(e.payload)}>{e.node ? `[${e.node}] ` : ''}{JSON.stringify(e.payload)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
