import { useEffect, useState } from 'react';
import { Ban, Download, Hand, Pause, Play, RotateCcw, Upload, CheckCheck, X, Clock } from 'lucide-react';
import { api, useResource, useResearchStream, toneOf, fmtNum } from '../api';
import { Badge, Button, Dot, Tabs, Tex, Code, cn } from '../ui';
import { go } from '../App';
import { WorkflowView, AgentsView, ProofView, ReviewsView, VerificationView, LiteratureView, MemoryView, PaperView, EventsView } from './views';

const TABS = ['workflow', 'agents', 'proof', 'reviews', 'verification', 'literature', 'memory', 'paper', 'events'] as const;
type Tab = (typeof TABS)[number];

export function Research({ id, tab }: { id: string; tab: string }) {
  const { data: r, reload } = useResource<any>(`/research/${id}`, 2500);
  const stream = useResearchStream(id);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const last = stream.events.at(-1)?.seq;
  useEffect(() => { reload(); }, [last, reload]);
  if (!r) return <div className="p-6 text-ink-3">Loading…</div>;
  const act = async (path: string, json?: unknown) => { setBusy(true); setErr(undefined); try { await api(`/research/${id}/${path}`, json !== undefined ? { json } : { method: 'POST' }); reload(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const terminal = ['COMPLETED', 'PARTIAL_RESULT', 'STAGNATED', 'REFUTED', 'FAILED', 'BUDGET_EXCEEDED'].includes(r.state);
  const parked = r.state === 'PAUSED' || r.state === 'WAITING_FOR_HUMAN';
  const t = (TABS as readonly string[]).includes(tab) ? (tab as Tab) : 'workflow';
  const w = r.working ?? {};
  const tokens = (r.usage ?? []).reduce((s: number, u: any) => s + (u.tokens ?? 0), 0);

  return (
    <div className="flex h-full flex-col">
      <header className="shrink-0 border-b border-line bg-panel">
        <div className="flex items-start gap-4 px-5 pt-3.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Dot tone={toneOf(r.state)} live={r.running} />
              <span className="mono text-[11px] tracking-wide text-ink-2">{r.state}</span>
              {r.resume_state && parked && <span className="mono text-[10.5px] text-ink-3">at {r.resume_state}</span>}
              <Badge tone={r.config.mode === 'strict-formal' ? 'accent' : 'plain'}>{r.config.mode === 'strict-formal' ? 'Strict formal' : 'Exploratory'}</Badge>
              <Badge>{r.config.runMode}</Badge>
              <span className="mono text-[10.5px] text-ink-3">{id}</span>
            </div>
            <h1 className="mt-1 truncate text-[16px] font-semibold tracking-tight">{r.title}</h1>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 pt-1">
            {!r.running && !terminal && !parked && <Button variant="primary" disabled={busy} onClick={() => act('run')}><Play size={13} /> Start</Button>}
            {!r.running && parked && <Button variant="primary" disabled={busy || (w.waiting?.kind === 'approval')} onClick={() => act('resume')}><RotateCcw size={13} /> Resume</Button>}
            {r.running && <Button variant="outline" disabled={busy} onClick={() => act('pause')}><Pause size={13} /> Pause</Button>}
            {!terminal && <Button variant="danger" disabled={busy} onClick={() => confirm('Cancel this research? A partial package will be exported.') && act('cancel')}><Ban size={13} /> Cancel</Button>}
            <Button variant="outline" disabled={busy} onClick={() => act('export')}><Download size={13} /> Export</Button>
          </div>
        </div>
        <div className="mx-5 mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-6">
          <div className="max-h-[64px] overflow-hidden rounded-[8px] border border-line bg-panel-2 px-3 py-1.5 text-[13px]"><Tex>{r.statement}</Tex></div>
          <div className="mono grid grid-cols-5 gap-5 text-[10.5px] text-ink-3">
            {[['round', w.round], ['model calls', w.modelCalls], ['tokens', fmtNum(tokens)], ['open issues', r.counts.openIssues], ['stagnation', `${w.stagnation ?? 0}/${r.config.budget.stagnationThreshold}`]].map(([k, v]) => (
              <div key={k as string} className="flex flex-col"><span>{k}</span><span className="text-[15px] text-ink">{v ?? 0}</span></div>
            ))}
          </div>
        </div>
        {r.status_note && <div className={cn('mx-5 mt-2 text-[11.5px]', parked ? 'text-warn' : 'text-ink-3')}>{r.status_note}</div>}
        {err && <div className="mx-5 mt-1 text-[11.5px] text-bad">{err}</div>}
        <Tabs className="mt-1 px-3" value={t} onChange={(v) => go(`r/${id}/${v}`)} tabs={TABS.map((x) => ({ id: x, label: x[0]!.toUpperCase() + x.slice(1), count: x === 'reviews' ? r.counts.reviews : x === 'literature' ? r.counts.literature : x === 'events' ? r.counts.events : undefined }))} />
      </header>
      {parked && w.waiting && <WaitingBar id={id} r={r} onDone={reload} />}
      <div className="min-h-0 flex-1 overflow-hidden">
        {t === 'workflow' && <WorkflowView id={id} r={r} events={stream.events} />}
        {t === 'agents' && <AgentsView id={id} r={r} agent={stream.agent} />}
        {t === 'proof' && <ProofView id={id} selected={w.selectedCandidate} />}
        {t === 'reviews' && <ReviewsView id={id} r={r} />}
        {t === 'verification' && <VerificationView id={id} r={r} />}
        {t === 'literature' && <LiteratureView id={id} />}
        {t === 'memory' && <MemoryView id={id} />}
        {t === 'paper' && <PaperView id={id} r={r} />}
        {t === 'events' && <EventsView events={stream.events} connected={stream.connected} />}
      </div>
    </div>
  );
}

function WaitingBar({ id, r, onDone }: { id: string; r: any; onDone: () => void }) {
  const w = r.working.waiting;
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [models, setModels] = useState<Record<string, string>>({});
  const [prompt, setPrompt] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string>();
  const run = async (fn: () => Promise<unknown>) => { setMsg(undefined); try { await fn(); onDone(); } catch (e) { setMsg((e as Error).message); } };
  const rel = (p: string) => p.slice(p.indexOf(`/${id}/`) + id.length + 2);
  return (
    <div className="rise shrink-0 border-b border-line px-5 py-3" style={{ background: 'color-mix(in oklab, var(--warn) 6%, var(--panel))' }}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 text-warn">{w.kind === 'approval' ? <CheckCheck size={16} /> : w.kind === 'blocked' ? <Clock size={16} /> : <Hand size={16} />}</span>
        <div className="min-w-0 flex-1">
          <div className="text-[12.5px] font-medium text-ink">{w.kind === 'approval' ? 'Ready for your decision' : w.kind === 'blocked' ? 'A model slot is unavailable' : 'Waiting for you'}</div>
          <div className="mt-0.5 text-[12px] text-ink-2">{w.detail}</div>
          {w.remedy && <div className="mt-1 text-[11.5px] text-ink-3">{w.remedy}{w.resetsAt ? ` · resets ${w.resetsAt}` : ''}</div>}
          {w.kind === 'approval' && (
            <div className="mt-2 flex gap-2">
              <Button variant="primary" onClick={() => run(() => api(`/research/${id}/actions`, { json: { type: 'approve' } }).then(() => api(`/research/${id}/resume`, { method: 'POST' })))}><CheckCheck size={13} /> Approve export</Button>
              <Button variant="danger" onClick={() => run(() => api(`/research/${id}/actions`, { json: { type: 'reject', note: 'rejected in UI' } }))}><X size={13} /> Reject (partial package)</Button>
            </div>
          )}
          {(w.handoffs ?? []).map((h: any) => (
            <div key={h.handoffId} className="mt-2 rounded-[8px] border border-line bg-panel p-2.5">
              {h.provider === 'muse-email' && /emailed to Muse/.test(w.detail) && <div className="mb-1.5 flex items-center gap-2 text-[11.5px] text-ink-2">Request emailed to your Muse — MathLab checks the inbox every 2 minutes and resumes automatically. <Button size="sm" variant="outline" onClick={() => run(() => api('/muse-email/poll', { method: 'POST' }))}>Check inbox now</Button></div>}
              <div className="flex items-center gap-2 text-[11.5px]"><Badge tone="warn">{h.slot}</Badge><span className="mono text-ink-3">{h.provider}</span><span className="mono text-[10.5px] text-ink-3">{h.handoffId}</span>
                <Button size="sm" className="ml-auto" onClick={async () => { const t = await fetch(`/api/v1/research/${id}/file?path=${encodeURIComponent(rel(h.promptPath))}`).then((x) => x.text()); setPrompt({ ...prompt, [h.handoffId]: t }); await navigator.clipboard?.writeText(t).catch(() => undefined); }}>Show &amp; copy prompt</Button></div>
              {prompt[h.handoffId] && <Code className="mt-2 max-h-[180px]">{prompt[h.handoffId]!}</Code>}
              <textarea className="mono mt-2 h-[70px] w-full rounded-[7px] border border-line bg-panel-2 p-2 text-[11.5px] outline-none focus:border-accent" placeholder="Paste the answer (JSON) from a fresh conversation…" value={answers[h.handoffId] ?? ''} onChange={(e) => setAnswers({ ...answers, [h.handoffId]: e.target.value })} />
              <div className="mt-1.5 flex gap-2">
                <input className="h-[28px] flex-1 rounded-[7px] border border-line bg-panel-2 px-2 text-[11.5px] outline-none focus:border-accent" placeholder="Exact model shown in the app (e.g. Gemini 4 Neon, thinking high)" value={models[h.handoffId] ?? ''} onChange={(e) => setModels({ ...models, [h.handoffId]: e.target.value })} />
                <Button variant="primary" size="sm" disabled={!answers[h.handoffId]} onClick={() => run(() => api(`/research/${id}/actions`, { json: { type: 'import-handoff', provider: h.provider, handoffId: h.handoffId, answer: answers[h.handoffId], reportedModel: models[h.handoffId] || undefined } }))}><Upload size={12} /> Import</Button>
                <Button size="sm" variant="outline" onClick={() => confirm(`Skip ${h.slot}? The result will not meet the strict independence/triple-review conditions.`) && run(() => api(`/research/${id}/actions`, { json: { type: 'skip-slot', slot: h.slot, reason: 'skipped in UI' } }))}>Skip slot</Button>
              </div>
            </div>
          ))}
          {msg && <div className="mt-1.5 text-[11.5px] text-bad">{msg}</div>}
        </div>
      </div>
    </div>
  );
}
