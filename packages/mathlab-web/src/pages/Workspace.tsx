/**
 * MathLab 2.0 workspace pages (Phase 6): Mathematical Knowledge Bank, Benchmark Arena, Strategy Evolution Lab.
 * All data comes from the engine's records (knowledge banks, eval result files, strategy registry).
 */
import { useMemo, useState } from 'react';
import { BarChart3, Library, FlaskConical } from 'lucide-react';
import { api, useResource, fmtTime } from '../api';
import { Badge, Button, Code, Empty, KV, Panel, Tabs, Tex, cn } from '../ui';

const field = 'rounded-[7px] border border-line bg-panel-2 px-2.5 py-1.5 text-[12.5px] text-ink outline-none focus:border-accent';
const pct = (x: number | null | undefined) => (x == null ? '—' : `${(100 * x).toFixed(1)}%`);

// ─── Knowledge Bank ─────────────────────────────────────────────────────────────
const BANKS = ['theorem', 'lemma', 'strategy', 'failure', 'frontier'] as const;
const BANK_LABEL: Record<(typeof BANKS)[number], string> = { theorem: 'Theorems', lemma: 'Lemmas', strategy: 'Strategies', failure: 'Failures', frontier: 'Frontier' };

export function KnowledgePage() {
  const [bank, setBank] = useState<(typeof BANKS)[number]>('theorem');
  const [q, setQ] = useState('');
  const { data, reload } = useResource<any[]>(q.trim() ? `/knowledge/search?q=${encodeURIComponent(q)}&revoked=1` : `/knowledge/banks/${bank}`, 0);
  const [revoking, setRevoking] = useState<string>(); const [reason, setReason] = useState(''); const [msg, setMsg] = useState<string>();
  const doRevoke = async (id: string, undo: boolean) => {
    setMsg(undefined);
    try { await api(undo ? '/knowledge/unrevoke' : '/knowledge/revoke', { json: undo ? { nodeId: id } : { nodeId: id, reason } }); setRevoking(undefined); setReason(''); reload(); } catch (e) { setMsg((e as Error).message); }
  };
  const download = async () => { const d = await api('/knowledge/export'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' })); a.download = 'mathlab-knowledge.json'; a.click(); };
  const statementLike = q.trim() || bank === 'theorem' || bank === 'lemma';
  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-line px-6 pb-2 pt-5">
        <div className="flex items-center gap-3"><h1 className="text-[20px] font-semibold tracking-tight">{'Mathematical knowledge bank'}</h1>
          <input aria-label={'Search'} className={cn(field, 'ml-auto w-[320px]')} placeholder={'Search statements (exact matches first)'} value={q} onChange={(e) => setQ(e.target.value)} />
          <Button variant="outline" size="sm" onClick={() => void download()}>{'Export JSON'}</Button></div>
        <p className="mt-1 text-[12px] text-ink-3">{'“Verified” holds only Lean-proved or source-backed results; AI-reviewed ones are marked “reviewed”. Revoked statements are never reused.'}</p>
        {!q.trim() && <Tabs className="mt-2" value={bank} onChange={setBank} tabs={BANKS.map((b) => ({ id: b, label: BANK_LABEL[b] }))} />}
      </header>
      {msg && <div className="px-6 py-1 text-[12px] text-bad">{msg}</div>}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-3">
        {data && !data.length && <Empty icon={<Library size={20} />} title={'Nothing here yet'}>{'Established statements, strategy outcomes and failures appear here as studies run.'}</Empty>}
        {statementLike && (data ?? []).map((e) => (
          <div key={e.id} className={cn('mb-2 rounded-[9px] border border-line bg-panel p-3', e.revoked && 'opacity-60')}>
            <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
              <Badge tone={e.tier === 'verified' ? 'ok' : 'run'}>{e.tier === 'verified' ? 'verified' : 'reviewed'}</Badge>
              <Badge tone="plain" mono>{e.level}</Badge><span className="font-medium">{e.label}</span><span className="mono text-ink-3">{e.kind} · {e.research_id}</span>
              {e.exact && <Badge tone="accent">{'exact match'}</Badge>}
              {e.revoked && <Badge tone="bad">{'revoked'}: {e.revoked.reason}</Badge>}
              <span className="ml-auto">{e.revoked ? <Button size="sm" variant="ghost" onClick={() => void doRevoke(e.id, true)}>{'Restore'}</Button> : <Button size="sm" variant="ghost" onClick={() => setRevoking(revoking === e.id ? undefined : e.id)}>{'Revoke'}</Button>}</span>
            </div>
            <div className="mt-1.5 text-[13px]"><Tex>{e.statement}</Tex></div>
            {e.evidence && <div className="mono mt-1 text-[10.5px] text-ink-3">{e.evidence}</div>}
            {revoking === e.id && <div className="mt-2 flex gap-2"><input className={cn(field, 'flex-1')} placeholder={'Reason (required)'} value={reason} onChange={(ev) => setReason(ev.target.value)} /><Button size="sm" variant="danger" disabled={!reason.trim()} onClick={() => void doRevoke(e.id, false)}>{'Revoke'}</Button></div>}
          </div>
        ))}
        {!q.trim() && bank === 'strategy' && (data ?? []).length > 0 && (
          <table className="w-full text-[12px]"><thead className="text-left text-ink-3"><tr><th className="py-1">{'Domain'}</th><th>{'Strategy'}</th><th>{'Successes'}</th><th>{'Failures'}</th><th>{'Refuted'}</th><th>{'No counterexample'}</th><th>{'Success (posterior mean)'}</th></tr></thead>
            <tbody>{(data ?? []).map((s) => <tr key={`${s.domain}${s.strategy}`} className="border-t border-line"><td className="py-1">{s.domain}</td><td className="mono">{s.strategy}</td><td>{s.successes}</td><td>{s.failures}</td><td>{s.refuted}</td><td>{s.noCounterexample}</td><td className="mono">{pct(s.mean)}</td></tr>)}</tbody></table>
        )}
        {!q.trim() && bank === 'failure' && (data ?? []).map((f) => <div key={f.id} className="border-t border-line py-1.5 text-[12px]"><Badge tone={f.kind === 'refuted' ? 'bad' : 'warn'}>{f.kind}</Badge> <span className="font-medium">{f.label}</span> <span className="mono text-[10.5px] text-ink-3">{f.research_id} · {f.source}</span><div className="text-ink-2"><Tex>{f.detail}</Tex></div></div>)}
        {!q.trim() && bank === 'frontier' && (data ?? []).map((f) => <div key={f.id} className="border-t border-line py-1.5 text-[12px]"><Badge tone={f.status === 'NEEDS_REVERIFICATION' ? 'warn' : 'idle'}>{f.status}</Badge> <span className="font-medium">{f.label}</span> <span className="mono text-[10.5px] text-ink-3">{f.kind} · {f.research_id} · {'open routes'} {f.openRoutes} · {'failed'} {f.failedRoutes}</span><div><Tex>{f.statement}</Tex></div></div>)}
      </div>
    </div>
  );
}

// ─── Benchmark Arena ────────────────────────────────────────────────────────────
function RateBar({ p }: { p?: { rate: number | null; ci95: [number, number] | null } }) {
  if (!p || p.rate == null) return <span className="text-ink-3">—</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <svg width="120" height="10" aria-hidden><rect x="0" y="3" width="120" height="4" rx="2" fill="var(--line)" />{p.ci95 && <rect x={p.ci95[0] * 120} y="1" width={Math.max(1, (p.ci95[1] - p.ci95[0]) * 120)} height="8" rx="2" fill="color-mix(in oklab, var(--accent) 30%, transparent)" />}<rect x={p.rate * 120 - 1} y="0" width="2" height="10" fill="var(--accent)" /></svg>
      <span className="mono">{pct(p.rate)}</span>
    </span>
  );
}

export function ArenaPage() {
  const { data: runs } = useResource<any[]>('/arena/runs', 15000);
  const [a, setA] = useState<string>(); const [b, setB] = useState<string>();
  const { data: paired, error } = useResource<{ comparison: any; markdown: string }>(a && b ? `/arena/paired?a=${a}&b=${b}` : null, 0);
  const evals = (runs ?? []).filter((r) => r.kind === 'eval'); const trust = (runs ?? []).filter((r) => r.kind === 'trust');
  const pick = (id: string) => { if (!a || (a && b)) { setA(id); setB(undefined); } else if (id !== a) setB(id); };
  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto flex max-w-[1240px] flex-col gap-4">
        <header><h1 className="text-[20px] font-semibold tracking-tight">{'Benchmark arena'}</h1>
          <p className="mt-0.5 text-[12.5px] text-ink-3">{'Results come from the run files under ~/.mathlab/eval. Solve rates count every problem (not run, undecided, budget-stopped and errors are unsolved); intervals are 95 % Wilson. Mock runs reflect the harness, not model ability.'}</p></header>
        {runs && !runs.length && <Empty icon={<BarChart3 size={20} />} title={'No evaluation results yet'}><span className="mono">npm run mathlab:eval -- --config T</span> · <span className="mono">sh packages/mathlab/scripts/arena.sh dev 40 --yes</span></Empty>}
        {evals.length > 0 && (
          <Panel title={'Evaluation runs'} sub={'Click two runs for a paired per-problem comparison'} bodyClass="p-0">
            <table className="w-full text-[12px]"><thead className="text-left text-ink-3"><tr><th className="px-3 py-1.5">{'Time'}</th><th>{'Config'}</th><th>{'Suite'}</th><th>{'Strict solve rate (95 % CI)'}</th><th>{'Solved/total'}</th><th>{'Calls / solved'}</th><th>{'Formal verification'}</th></tr></thead>
              <tbody>{evals.map((r) => (
                <tr key={r.id} onClick={() => pick(r.id)} className={cn('cursor-pointer border-t border-line hover:bg-panel-2', (r.id === a || r.id === b) && 'bg-accent-soft')}>
                  <td className="mono px-3 py-1">{fmtTime(r.createdAt)}</td>
                  <td>{r.config}{r.searchPolicy && r.config === 'C' ? <span className="mono text-[10.5px] text-ink-3"> · {r.searchPolicy}</span> : null} {r.mock && <Badge tone="warn">MOCK</Badge>} {r.heldOut && <Badge tone="accent">{'held-out'}</Badge>}</td>
                  <td className="mono">{r.suite}</td>
                  <td><RateBar p={r.metrics?.strictSolveRate} /></td>
                  <td className="mono">{r.totals?.passed}/{r.totals?.problems}</td>
                  <td className="mono">{r.metrics?.callsPerVerified ?? '—'}</td>
                  <td className="mono">{r.metrics ? `${r.metrics.formalVerificationRate.k}/${r.metrics.formalVerificationRate.n}` : '—'}</td>
                </tr>
              ))}</tbody></table>
          </Panel>
        )}
        {(a || b) && (
          <Panel title={'Paired comparison'} sub={`A = ${a ?? '—'} · B = ${b ?? 'select a second run'}`} bodyClass="p-3">
            {error && <div className="text-[12px] text-bad">{error}</div>}
            {paired && (
              <div className="grid grid-cols-2 gap-4 text-[12px] md:grid-cols-4">
                <KV k={'Paired problems'} v={String(paired.comparison.n)} /><KV k={'Both solved'} v={String(paired.comparison.both)} />
                <KV k={'Only A'} v={String(paired.comparison.onlyA)} /><KV k={'Only B'} v={String(paired.comparison.onlyB)} />
                <KV k={'Difference B − A'} v={`${(100 * paired.comparison.diff).toFixed(1)} pp`} /><KV k={'95 % paired bootstrap'} v={`${(100 * paired.comparison.ci95[0]).toFixed(1)} … ${(100 * paired.comparison.ci95[1]).toFixed(1)}`} />
                <KV k="McNemar p" v={String(paired.comparison.mcnemarP)} /><KV k={'Same problems'} v={paired.comparison.sameProblems ? '✓' : `✗ (${paired.comparison.missing.length})`} />
              </div>
            )}
          </Panel>
        )}
        {trust.length > 0 && (
          <Panel title={'Verifier trust suite'} sub={'Labelled attack files must all be rejected; honest proofs must be accepted'} bodyClass="p-0">
            <table className="w-full text-[12px]"><thead className="text-left text-ink-3"><tr><th className="px-3 py-1.5">{'Time'}</th><th>Lean</th><th>{'False acceptance'}</th><th>{'False rejection'}</th><th>{'Undecided'}</th></tr></thead>
              <tbody>{trust.map((r) => <tr key={r.id} className="border-t border-line"><td className="mono px-3 py-1">{fmtTime(r.createdAt)}</td><td>{r.trust.leanAvailable ? '✓' : 'not installed'}</td><td><RateBar p={r.trust.falseAcceptance} /> <span className="mono text-ink-3">{r.trust.falseAcceptance.k}/{r.trust.falseAcceptance.n}</span></td><td><RateBar p={r.trust.falseRejection} /> <span className="mono text-ink-3">{r.trust.falseRejection.k}/{r.trust.falseRejection.n}</span></td><td>{r.trust.undecided}</td></tr>)}</tbody></table>
          </Panel>
        )}
      </div>
    </div>
  );
}

// ─── Strategy Evolution Lab ─────────────────────────────────────────────────────
const STATUS_TONE: Record<string, 'ok' | 'run' | 'warn' | 'bad' | 'idle'> = { production: 'ok', 'awaiting-approval': 'run', candidate: 'idle', rejected: 'bad', retired: 'idle' };

export function StrategyPage() {
  const { data: reg, reload } = useResource<any>('/strategies', 0);
  const [by, setBy] = useState(''); const [msg, setMsg] = useState<string>(); const [open, setOpen] = useState<string>();
  const versions = useMemo(() => Object.values(reg?.versions ?? {}) as any[], [reg]);
  const act = async (path: string, json: unknown) => { setMsg(undefined); try { await api(path, { json }); reload(); } catch (e) { setMsg((e as Error).message); } };
  if (!reg) return <Empty icon={<FlaskConical size={20} />} title={'Loading strategies…'} />;
  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto flex max-w-[1100px] flex-col gap-4">
        <header><h1 className="text-[20px] font-semibold tracking-tight">{'Strategy lab'}</h1>
          <p className="mt-0.5 text-[12.5px] text-ink-3">{'Candidates change one parameter at a time; screened on the dev split, evaluated on the validation split, released only after every gate passes and you approve. The verifier, review policy and budgets cannot be changed by a strategy; the held-out test split is never used. Mock evaluations can never be released.'}</p></header>
        {msg && <div className="text-[12px] text-bad">{msg}</div>}
        <Panel title={'Production strategy'} bodyClass="flex items-center gap-3 p-3 text-[12.5px]">
          <span className="mono">{reg.production}</span><span className="mono text-ink-3">{JSON.stringify(reg.versions[reg.production]?.params ?? {})}</span>
          <input className={cn(field, 'ml-auto w-[180px]')} placeholder={'Your name'} value={by} onChange={(e) => setBy(e.target.value)} />
          <Button size="sm" variant="outline" disabled={!by.trim()} onClick={() => void act('/strategies/rollback', { by })}>{'Roll back'}</Button>
        </Panel>
        <Panel title={'Versions'} sub={<span className="mono">mathlab strategy propose · mathlab strategy evaluate &lt;id&gt; --real --max-calls N --yes</span>} bodyClass="p-0">
          {versions.map((v) => (
            <div key={v.id} className="border-t border-line px-3 py-2 first:border-0">
              <div className="flex items-center gap-2 text-[12px]">
                <Badge tone={STATUS_TONE[v.status] ?? 'plain'}>{v.status}</Badge><span className="mono">{v.id}</span><span className="mono text-ink-3">{JSON.stringify(v.params)}</span>
                {v.evaluation?.mock && <Badge tone="warn">MOCK</Badge>}
                {v.approvedBy && <span className="text-[11px] text-ink-3">{'approved by'} {v.approvedBy}</span>}
                <span className="ml-auto flex gap-1">
                  {v.evaluation && <Button size="sm" variant="ghost" onClick={() => setOpen(open === v.id ? undefined : v.id)}>{'Report'}</Button>}
                  {v.status === 'awaiting-approval' && <Button size="sm" variant="primary" disabled={!by.trim() || v.evaluation?.mock} title={v.evaluation?.mock ? 'Mock evaluations cannot be released' : undefined} onClick={() => void act('/strategies/approve', { id: v.id, by })}>{'Approve release'}</Button>}
                </span>
              </div>
              {v.evaluation && <div className="mt-1 flex flex-wrap gap-1">{v.evaluation.gates.map((g: any) => <Badge key={g.gate} tone={g.ok ? 'ok' : 'bad'}>{g.gate}</Badge>)}</div>}
              {open === v.id && <Code className="mt-2 max-h-[320px]">{v.evaluation.report}</Code>}
            </div>
          ))}
        </Panel>
        <Panel title={'History'} bodyClass="p-3">{(reg.history ?? []).slice().reverse().map((h: any, i: number) => <KV key={i} k={`${fmtTime(h.at)} · ${h.action}`} v={`${h.previous ?? '—'} → ${h.production} (${h.by})`} mono />)}</Panel>
      </div>
    </div>
  );
}
