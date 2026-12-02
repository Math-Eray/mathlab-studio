/**
 * Discover new research with Muse. The request goes to the user's own Muse (email bridge or manual handoff); waiting
 * for Muse is shown separately from active research. Candidates are checked independently against the literature
 * (how far others have got), ranked with heuristic weights (not probabilities), and started only on request — or by
 * Auto Select when the user explicitly enabled it.
 */
import { useEffect, useState } from 'react';
import { Copy, Search } from 'lucide-react';
import { api, fmtTime, useResource } from '../api';
import { Badge, Button, Code, Drawer, Empty, PageHeader, ScoreBar, Tex, Timeline, cn, fieldClass, type Tone } from '../ui';
import { go } from '../App';

const DOMAINS: Array<[string, string]> = [['', 'Any'], ['number-theory', 'Number theory'], ['combinatorics', 'Combinatorics'], ['graph-theory', 'Graph theory'], ['algebra', 'Algebra'], ['analysis', 'Analysis'], ['geometry', 'Geometry'], ['probability', 'Probability'], ['logic', 'Logic & proof complexity']];
const REQ: Record<string, [string, Tone]> = { DRAFT: ['Draft', 'idle'], WAITING_MUSE: ['Waiting for Muse', 'run'], WAITING_MANUAL: ['Waiting for you to hand it to Muse', 'warn'], RECEIVED: ['Received', 'ok'], IMPORTED: ['Candidates imported', 'ok'], INVALID: ['Reply not in the requested format', 'bad'], FAILED: ['Not sent', 'bad'], TIMEOUT: ['No reply (timed out)', 'warn'] };
const LIT: Record<string, [string, Tone]> = { CONFIRMED_OPEN: ['Open per an identified source', 'ok'], APPARENTLY_OPEN: ['Apparently open (limited search)', 'run'], PARTIALLY_SOLVED: ['Partially solved', 'warn'], ALREADY_SOLVED: ['Already solved', 'bad'], UNKNOWN: ['Unknown', 'idle'] };
const CAND: Record<string, string> = { PROPOSED: 'To check', VERIFYING: 'Checking', VERIFIED: 'Checked', REJECTED: 'Rejected', STARTED: 'Research started', INVESTIGATE: 'Investigating' };
const PKIND: Record<string, string> = { solved: 'claims a resolution', partial: 'partial result', bound: 'bound', computation: 'computation' };
const CRIT: Array<[string, string]> = [['value', 'Research value'], ['compatibility', 'Fit with MathLab experience'], ['feasibility', 'Feasibility of partial results'], ['originality', 'Potential originality'], ['formal', 'Formalization feasibility'], ['compute', 'Compute efficiency']];

export function DiscoverResearch({ requestId }: { requestId?: string }) {
  const { data: reqs, reload } = useResource<any[]>('/discovery/requests', 15000);
  const { data: probs } = useResource<any>('/discovery/problems', 0);
  const [cfg, setCfg] = useState({ automatic: false, domain: '', difficulty: 'any', preference: 'balanced', lean: true, originality: 'balanced', count: 6, budgetCalls: 200, autoSelect: false });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string>();
  const send = async () => {
    setBusy(true); setErr(undefined);
    try { const r = await api('/discovery/requests', { json: { ...cfg, domain: cfg.automatic || !cfg.domain ? undefined : cfg.domain } }); reload(); go(`new/muse/${r.id}`); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const seg = (k: keyof typeof cfg, opts: Array<[string, string]>) => (
    <div className="grid gap-1 rounded-[10px] border border-line bg-panel-2 p-1" style={{ gridTemplateColumns: `repeat(${opts.length}, minmax(0,1fr))` }}>
      {opts.map(([v, en]) => <button key={v} type="button" onClick={() => setCfg({ ...cfg, [k]: v })} className={cn('h-[30px] rounded-[8px] text-[12.5px]', cfg[k] === v ? 'bg-panel font-medium text-ink shadow-sm' : 'text-ink-3 hover:text-ink-2')}>{en}</button>)}
    </div>
  );
  const selected = requestId ?? reqs?.[0]?.id;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1160px] px-7 py-10">
        <button onClick={() => go('new')} className="text-[12.5px] text-ink-3 hover:text-ink">← {'New research'}</button>
        <PageHeader className="mt-3" title={'Discover new research with Muse'}>
          {'The request carries only your preferences and a short summary of MathLab’s mathematical experience — no personal memory, chats or credentials. Muse’s candidates are checked independently: literature, how far others got, then a heuristic ranking (not a probability of success).'}
          {probs?.stats?.total ? <span className="mono mt-2 block text-[12px] text-ink-3">{`Open-problem index: ${probs.stats.byStatus.OPEN ?? 0} open of ${probs.stats.total} (google-deepmind/formal-conjectures)`}</span> : null}
        </PageHeader>

        <div className="mt-8 grid gap-8 xl:grid-cols-[340px_minmax(0,1fr)]">
          <section className="flex flex-col gap-4 self-start rounded-[14px] border border-line bg-panel p-5">
            <label className="flex items-start gap-3"><input type="checkbox" className="mt-1 accent-[var(--ink)]" checked={cfg.automatic} onChange={(e) => setCfg({ ...cfg, automatic: e.target.checked })} /><span><span className="block text-[13.5px] font-medium text-ink">{'Automatic discovery'}</span><span className="block text-[12.5px] text-ink-2">{'No problem or domain needed; Muse chooses using MathLab’s experience.'}</span></span></label>
            {!cfg.automatic && <label className="flex flex-col gap-1.5"><span className="text-[12.5px] text-ink-2">{'Domain'}</span><select className={fieldClass} value={cfg.domain} onChange={(e) => setCfg({ ...cfg, domain: e.target.value })}>{DOMAINS.map(([v, en]) => <option key={v} value={v}>{en}</option>)}</select></label>}
            <div className="flex flex-col gap-1.5"><span className="text-[12.5px] text-ink-2">{'Difficulty'}</span>{seg('difficulty', [['any', 'Any'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']])}</div>
            <div className="flex flex-col gap-1.5"><span className="text-[12.5px] text-ink-2">{'Preference'}</span>{seg('preference', [['balanced', 'Balanced'], ['theory', 'Proofs'], ['computation', 'Computation']])}</div>
            <div className="flex flex-col gap-1.5"><span className="text-[12.5px] text-ink-2">{'Kind of problem'}</span>{seg('originality', [['balanced', 'Either'], ['original', 'Original'], ['extensions', 'Extensions']])}</div>
            <label className="flex items-center gap-2 text-[13px] text-ink"><input type="checkbox" className="accent-[var(--ink)]" checked={cfg.lean} onChange={(e) => setCfg({ ...cfg, lean: e.target.checked })} />{'Prefer Lean-formalizable problems'}</label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5"><span className="text-[12.5px] text-ink-2">{'Candidates'}</span><input type="number" min={1} max={15} className={cn(fieldClass, 'mono')} value={cfg.count} onChange={(e) => setCfg({ ...cfg, count: Number(e.target.value) })} /></label>
              <label className="flex flex-col gap-1.5"><span className="text-[12.5px] text-ink-2">{'Budget (calls)'}</span><input type="number" min={10} max={2000} className={cn(fieldClass, 'mono')} value={cfg.budgetCalls} onChange={(e) => setCfg({ ...cfg, budgetCalls: Number(e.target.value) })} /></label>
            </div>
            <label className="flex items-start gap-3 rounded-[10px] border border-dashed border-line-strong p-3"><input type="checkbox" className="mt-1 accent-[var(--ink)]" checked={cfg.autoSelect} onChange={(e) => setCfg({ ...cfg, autoSelect: e.target.checked })} /><span><span className="block text-[13px] font-medium text-ink">{'Auto select and start'}</span><span className="block text-[12px] leading-relaxed text-ink-2">{'After checking, starts the top-ranked candidate that is not already solved, within the budget above. Nothing is published because of it.'}</span></span></label>
            <Button variant="primary" disabled={busy} onClick={() => void send()}>{'Send to Muse'}</Button>
            {err && <p className="text-[12.5px] text-bad">{err}</p>}
          </section>

          <section className="min-w-0">
            <h2 className="display text-[26px] text-ink">{'Requests'}</h2>
            {reqs && !reqs.length && <Empty title={'No requests yet'}>{'Set your preferences on the left and send.'}</Empty>}
            <div className="mt-2 rounded-[14px] border border-line bg-panel px-5">
              <Timeline items={(reqs ?? []).slice(0, 8).map((r) => {
                const st = REQ[r.status] ?? REQ.DRAFT!;
                return {
                  when: fmtTime(r.created_at),
                  title: <button className={cn('text-left hover:underline', selected === r.id && 'underline')} onClick={() => go(`new/muse/${r.id}`)}>{r.config.automatic ? 'Automatic' : (DOMAINS.find((d) => d[0] === (r.config.domain ?? ''))?.[1] ?? r.config.domain)} · {`${r.candidates} candidates`}</button>,
                  body: <span className={cn('inline-flex items-center gap-2', st[1] === 'bad' && 'text-bad', st[1] === 'warn' && 'text-warn')}>{r.status === 'WAITING_MUSE' && <span className="breathe inline-block size-[7px] rounded-full bg-run" />}{st[0]}{r.channel ? <span className="text-ink-3">· {r.channel === 'email' ? 'email' : 'manual'}</span> : null}</span>,
                };
              })} />
            </div>
            {selected && <RequestDetail key={selected} id={selected} onChange={reload} />}
          </section>
        </div>
      </div>
    </div>
  );
}

function RequestDetail({ id, onChange }: { id: string; onChange: () => void }) {
  const { data, reload } = useResource<any>(`/discovery/requests/${id}`, 0);
  const [answer, setAnswer] = useState(''); const [prompt, setPrompt] = useState<string>();
  const [busy, setBusy] = useState<string>(); const [msg, setMsg] = useState<{ tone: Tone; text: string }>();
  const [open, setOpen] = useState<string>();
  const req = data?.request;
  useEffect(() => { if (req?.status !== 'WAITING_MUSE') return; const h = setInterval(() => void api(`/discovery/requests/${id}/poll`, { json: {} }).then(() => { reload(); onChange(); }), 60_000); return () => clearInterval(h); }, [req?.status, id, reload, onChange]);
  const act = async (name: string, fn: () => Promise<unknown>) => { setBusy(name); setMsg(undefined); try { await fn(); reload(); onChange(); } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }); } finally { setBusy(undefined); } };
  if (!req) return null;
  const cands = data.candidates as any[];
  const proposed = cands.filter((c) => c.status === 'PROPOSED').length;

  return (
    <div className="mt-8">
      {req.status === 'WAITING_MANUAL' && (
        <div className="rounded-[14px] border border-line bg-panel p-5">
          <div className="text-[14px] font-semibold text-ink">{'The Muse email bridge is off — hand it over once'}</div>
          <p className="mt-1 text-[13px] text-ink-2">{'Open Muse, start a new conversation, paste the prompt, then paste its JSON reply below.'}</p>
          <div className="mt-3 flex gap-2"><Button size="sm" variant="outline" onClick={() => void api<string>(`/discovery/requests/${id}/prompt`).then((t) => setPrompt(String(t)))}>{'Show prompt'}</Button></div>
          <textarea className={cn(fieldClass, 'mono mt-3 min-h-[120px] text-[12px]')} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder={'{"candidates": [...]}'} />
          <Button size="sm" variant="primary" className="mt-2" disabled={!answer.trim() || !!busy} onClick={() => void act('import', () => api(`/discovery/requests/${id}/import`, { json: { answer } }))}>{'Import Muse’s reply'}</Button>
        </div>
      )}
      {req.status === 'WAITING_MUSE' && <p className="text-[13.5px] text-ink-2"><span className="breathe mr-2 inline-block size-[7px] rounded-full bg-run" />{`Sent to Muse at ${fmtTime(req.sent_at)}; waiting for the reply (no research is running). The inbox is checked every minute.`} <button className="text-accent hover:underline" onClick={() => void act('poll', () => api(`/discovery/requests/${id}/poll`, { json: {} }))}>{'Check now'}</button></p>}
      {['FAILED', 'TIMEOUT', 'INVALID'].includes(req.status) && <div className="rounded-[12px] border border-bad/30 px-4 py-3 text-[13px] text-bad">{req.error}<div className="mt-2"><Button size="sm" variant="outline" onClick={() => void act('retry', () => api(`/discovery/requests/${id}/retry`, { json: {} }))}>{'Send again'}</Button></div></div>}
      {req.status === 'IMPORTED' && req.error && <p className="text-[12.5px] text-ink-3">{'Some candidates failed validation: '}{req.error}</p>}
      {msg && <p className={cn('mt-2 text-[12.5px]', msg.tone === 'bad' ? 'text-bad' : 'text-ok')}>{msg.text}</p>}

      {cands.length > 0 && (
        <>
          <div className="mt-6 flex flex-wrap items-baseline justify-between gap-3">
            <h3 className="display text-[24px] text-ink">{'Candidates'}</h3>
            {proposed > 0 && <Button variant="primary" size="sm" disabled={!!busy} onClick={() => void act('verify', async () => { const r = await api(`/discovery/requests/${id}/verify`, { json: {} }); if (r.autoSelect) setMsg({ tone: 'ok', text: r.autoSelect.reason }); })}><Search size={13} />{busy === 'verify' ? 'Checking the literature…' : `Check literature & prior work, rank (${proposed})`}</Button>}
          </div>
          <ol className="mt-3 overflow-hidden rounded-[14px] border border-line bg-panel">
            {cands.map((c, i) => {
              const lit = c.lit_status ? LIT[c.lit_status] : null;
              return (
                <li key={c.id} className={cn('flex gap-5 px-5 py-5 max-[720px]:flex-col', i > 0 && 'border-t border-line', c.status === 'REJECTED' && 'opacity-60')}>
                  <span className="display w-[40px] shrink-0 text-[30px] leading-none text-ink-3">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[15.5px] font-semibold leading-snug text-ink"><Tex>{c.candidate.title}</Tex></div>
                    <div className="mt-1 line-clamp-3 text-[13.5px] leading-relaxed text-ink-2"><Tex>{c.candidate.statement}</Tex></div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {lit && <Badge tone={lit[1]}>{lit[0]}</Badge>}
                      <Badge>{CAND[c.status] ?? c.status}</Badge>
                      <Badge>{'difficulty '}{c.candidate.difficulty}</Badge>
                      {c.total != null && <span className="ml-1 inline-flex items-center gap-2 text-[12px] text-ink-3"><ScoreBar value={Number(c.total)} /><span className="mono">{Number(c.total).toFixed(2)}</span></span>}
                    </div>
                    {c.reject_reason && <p className="mt-2 text-[12.5px] text-ink-3">{c.reject_reason}</p>}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setOpen(c.id)}>{'Evidence & prior work'}</Button>
                      {c.status === 'STARTED' && c.research_id && <Button size="sm" variant="outline" onClick={() => go(`r/${c.research_id}`)}>{'Open study'}</Button>}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}
      <CandidateDrawer id={open} onClose={() => setOpen(undefined)} onDone={() => { reload(); onChange(); }} weights={data.weights} />
      <Drawer open={!!prompt} onClose={() => setPrompt(undefined)} title={'Prompt for Muse'} width={640}>
        {prompt && <><Button size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(prompt)}><Copy size={13} />{'Copy'}</Button><Code className="mt-3 border-0 bg-transparent p-0 text-[12px]">{prompt}</Code></>}
      </Drawer>
    </div>
  );
}

function CandidateDrawer({ id, onClose, onDone, weights }: { id?: string; onClose: () => void; onDone: () => void; weights: Record<string, number> }) {
  const { data: c, reload } = useResource<any>(id ? `/discovery/candidates/${id}` : null, 0);
  const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ tone: Tone; text: string; dup?: any }>();
  const act = async (fn: () => Promise<any>) => { setBusy(true); setMsg(undefined); try { const r = await fn(); onDone(); reload(); return r; } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }); } finally { setBusy(false); } };
  const start = async (force = false) => {
    const r = await act(() => api(`/discovery/candidates/${id}/start`, { json: { force } }));
    if (r?.duplicateOf) setMsg({ tone: 'warn', text: r.duplicateOf.kind === 'repository' ? `Your repository already has this project: ${r.duplicateOf.title}. Use “Continue existing research”.` : `A matching study exists: ${r.duplicateOf.title}`, dup: r.duplicateOf });
    else if (r?.researchId) go(`r/${r.researchId}`);
  };
  const k = c?.candidate; const pw = c?.prior;
  return (
    <Drawer open={!!id} onClose={onClose} title={k ? <Tex>{k.title}</Tex> : '…'} width={560}>
      {k && (
        <div className="flex flex-col gap-5 text-[13.5px]">
          <div className="leading-relaxed text-ink"><Tex>{k.statement}</Tex></div>
          <div className="text-[12.5px] text-ink-2">{'Source: '}{k.source.title}{k.source.doi ? ` · doi:${k.source.doi}` : ''}{k.source.arxiv ? ` · arXiv:${k.source.arxiv}` : ''}</div>
          {pw && (
            <section>
              <h4 className="text-[13px] font-semibold text-ink">{'How far others have got'}</h4>
              <p className="mt-1 text-ink-2">{(LIT[pw.status] ? LIT[pw.status]![0] : pw.status)} — {pw.statusReason}</p>
              {pw.progress.length > 0 && <div className="mt-2"><Timeline items={pw.progress.slice(0, 10).map((p: any) => ({ when: p.year ?? '—', title: <span className="text-[12px] font-normal text-ink-3">{PKIND[p.kind] ?? p.kind} · {p.source}</span>, body: <Tex>{p.text.replace(/\\\(|\\\)/g, '$')}</Tex> }))} /></div>}
              {pw.methods.length > 0 && <p className="mt-2 text-[12.5px] text-ink-2">{'Methods used: '}{pw.methods.join(', ')}</p>}
              {pw.obstacles.length > 0 && <div className="mt-2 text-[12.5px] text-ink-2">{'Reported obstacles:'}<ul className="mt-1 list-disc pl-5">{pw.obstacles.slice(0, 5).map((o: string, i: number) => <li key={i}>{o}</li>)}</ul></div>}
              {pw.experience.length > 0 && <p className="mt-2 text-[12.5px] text-ink-2">{'Related MathLab experience: '}<span className="mono text-[11.5px]">{pw.experience.map((e: any) => e.id).join(', ')}</span></p>}
              <p className="mt-2 text-[12px] text-ink-3">{'When research starts, this progress is imported as sourced leads into the experience library and the study’s context; none of it is trusted until re-verified.'}</p>
              {pw.sourceChecks?.length > 0 && <p className="mono mt-1 text-[11px] text-ink-3">{pw.sourceChecks.join(' · ')}</p>}
            </section>
          )}
          {c.scores && (
            <section>
              <h4 className="text-[13px] font-semibold text-ink">{'Scores (heuristic, not probabilities)'}</h4>
              <div className="mt-2 flex flex-col gap-2.5">
                {CRIT.map(([key, en]) => c.scores[key] && (
                  <div key={key}>
                    <div className="flex items-center gap-3"><span className="min-w-0 flex-1 text-[12.5px] text-ink">{en} <span className="text-ink-3">· {Math.round((weights?.[key] ?? 0) * 100)}%</span></span><ScoreBar value={c.scores[key].score} /><span className="mono w-[34px] text-right text-[11.5px] text-ink-3">{c.scores[key].score.toFixed(2)}</span></div>
                    <div className="mt-0.5 text-[12px] text-ink-3">{c.scores[key].why}</div>
                  </div>
                ))}
              </div>
            </section>
          )}
          <section className="text-[12.5px] text-ink-2">
            <h4 className="text-[13px] font-semibold text-ink">{'Muse’s notes (unverified)'}</h4>
            {[['Known results', k.knownResults], ['Prior attempts', k.priorAttempts], ['Techniques', k.techniques], ['Initial lemmas', k.initialLemmas], ['Obstacles', k.obstacles], ['Uncertainties', k.uncertainties]].map(([label, xs]) => (xs as string[]).length ? <div key={label as string} className="mt-2"><span className="text-ink-3">{label}: </span>{(xs as string[]).map((x, i) => <div key={i} className="ml-3"><Tex>{x}</Tex></div>)}</div> : null)}
            <div className="mt-2"><span className="text-ink-3">{'Potential contribution: '}</span><Tex>{k.potentialContribution}</Tex></div>
          </section>
          {msg && <div className={cn('text-[12.5px]', msg.tone === 'bad' ? 'text-bad' : 'text-warn')}>{msg.text}{msg.dup && <div className="mt-2 flex gap-2">{msg.dup.kind === 'study' ? <Button size="sm" variant="outline" onClick={() => go(`r/${msg.dup.id}`)}>{'Open it'}</Button> : <Button size="sm" variant="outline" onClick={() => go('new/github')}>{'Continue existing research'}</Button>}<Button size="sm" variant="ghost" onClick={() => void start(true)}>{'Start anyway'}</Button></div>}</div>}
          {c.status !== 'STARTED' && c.status !== 'REJECTED' && (
            <div className="flex flex-col gap-2 border-t border-line pt-4">
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" disabled={busy || c.status === 'PROPOSED'} onClick={() => void start(false)}>{'Start research'}</Button>
                <Button variant="outline" disabled={busy} onClick={() => void act(() => api(`/discovery/candidates/${id}/investigate`, { json: { note: 'requested by user' } }))}>{'Investigate further'}</Button>
              </div>
              {c.status === 'PROPOSED' && <p className="text-[12px] text-ink-3">{'Check the literature first.'}</p>}
              <div className="flex gap-2"><input className={cn(fieldClass, 'h-[34px] py-1 text-[12.5px]')} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={'Reason (remembered; not proposed again)'} /><Button size="sm" variant="danger" disabled={reason.trim().length < 3 || busy} onClick={() => void act(() => api(`/discovery/candidates/${id}/reject`, { json: { reason } }))}>{'Reject'}</Button></div>
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}
