import { useEffect, useState } from 'react';
import { Ban, Download, Hand, Pause, Play, RotateCcw, Upload, CheckCheck, X, Clock, ArrowLeft, MessageSquare } from 'lucide-react';
import { api, useResource, useResearchStream, fmtNum, fmtTime } from '../api';
import { Badge, Button, Tabs, Tex, Code, cn } from '../ui';
import { go } from '../App';
import { WorkflowView, AgentsView, ProofView, ReviewsView, VerificationView, LiteratureView, MemoryView, PaperView, EventsView } from './views';
import { HypergraphView, EvidenceView, ObservatoryView } from './views2';
import { t, stateLabel } from '../i18n';
import { Journey } from '../components/Journey';
import { NowActivity, ProofProgressCard, STAGE_ROLES, StepModels, StuckRecoveryPanel, StudyChatPanel, StudySources, modelLabel } from '../components/StudyPanels';
import { Team } from '../components/Team';
import { computeProgress, L, STAGES } from '../progress';
import { ReadinessBadge, ReadinessDetail } from '../components/Readiness';
import { RosterEditor, type Slot } from '../components/RosterEditor';
import { SwitchSubscription } from '../components/SwitchSubscription';

const TABS = ['progress', 'hypergraph', 'proof', 'reviews', 'verification', 'evidence', 'paper', 'literature', 'observatory', 'agents', 'workflow', 'memory', 'events'] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, [string, string]> = { progress: ['进度', 'Progress'], hypergraph: ['研究超图', 'Graph'], evidence: ['证据账本', 'Evidence'], observatory: ['行动观测', 'Live'], proof: ['证明结构', 'Proof'], reviews: ['审稿', 'Reviews'], verification: ['验证', 'Checks'], paper: ['论文', 'Paper'], literature: ['文献', 'Literature'], agents: ['模型调用', 'Models'], workflow: ['详细流程图', 'Flow'], memory: ['记忆', 'Memory'], events: ['日志', 'Log'] };
const toneText = { run: 'text-accent', wait: 'text-warn', ok: 'text-ok', bad: 'text-bad', idle: 'text-ink-2' } as const;

export function Research({ id, tab }: { id: string; tab: string }) {
  const { data: r, reload } = useResource<any>(`/research/${id}`, 2500);
  const stream = useResearchStream(id);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const [chatOpen, setChatOpen] = useState(() => localStorage.getItem('study-chat-open') === '1');
  useEffect(() => { localStorage.setItem('study-chat-open', chatOpen ? '1' : '0'); }, [chatOpen]);
  const last = stream.events.at(-1)?.seq;
  useEffect(() => { reload(); }, [last, reload]);
  if (!r) return <div className="p-8 text-ink-3">{t('Loading…')}</div>;
  const act = async (path: string, json?: unknown) => { setBusy(true); setErr(undefined); try { await api(`/research/${id}/${path}`, json !== undefined ? { json } : { method: 'POST' }); reload(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const terminal = ['COMPLETED', 'PARTIAL_RESULT', 'STAGNATED', 'REFUTED', 'FAILED', 'BUDGET_EXCEEDED'].includes(r.state);
  const parked = r.state === 'PAUSED' || r.state === 'WAITING_FOR_HUMAN';
  const cur = (TABS as readonly string[]).includes(tab) ? (tab as Tab) : 'progress';
  const w = r.working ?? {};
  const p = computeProgress({ ...r, mode: r.config?.mode });

  return (
    <div className="flex h-full">
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="shrink-0 border-b border-line bg-panel">
        <div className="flex items-center gap-4 px-7 pt-4">
          <button aria-label={L('返回研究台', 'Back')} onClick={() => go('')} className="rounded-[8px] p-1.5 text-ink-3 hover:bg-panel-2 hover:text-ink"><ArrowLeft size={16} /></button>
          <div className="min-w-0 flex-1">
            <h1 className="display truncate text-[21px] font-semibold leading-tight text-ink"><Tex>{r.title}</Tex></h1>
            <div className="mt-0.5 flex items-center gap-2 text-[12px] text-ink-3">
              <span>{r.config.mode === 'strict-formal' ? L('严格模式：必须通过 Lean 验证', 'Strict: Lean required') : L('探索模式：允许未形式化的草稿', 'Exploratory')}</span>
              <span aria-hidden>/</span><span>{L(`创建于 ${fmtTime(r.created_at)}`, `created ${fmtTime(r.created_at)}`)}</span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {!r.running && !terminal && !parked && <Button variant="primary" className="h-[34px] px-4" disabled={busy} onClick={() => act('run')}><Play size={14} /> {t('Start')}</Button>}
            {!r.running && parked && w.waiting?.kind !== 'approval' && <Button variant="primary" className="h-[34px] px-4" disabled={busy} onClick={() => act('resume')}><RotateCcw size={14} /> {t('Resume')}</Button>}
            {r.running && <Button variant="outline" className="h-[34px]" disabled={busy} onClick={() => act('pause')}><Pause size={14} /> {t('Pause')}</Button>}
            <Button variant={chatOpen ? 'primary' : 'outline'} className="h-[34px]" onClick={() => setChatOpen(!chatOpen)}><MessageSquare size={14} /> {L('和研究对话', 'Talk')}</Button>
            <Button variant="outline" className="h-[34px]" disabled={busy} onClick={() => act('export')}><Download size={14} /> {t('Export')}</Button>
            {!terminal && <Button variant="ghost" className="h-[34px] text-ink-3" disabled={busy} onClick={() => confirm(t('Cancel this research? A partial package will be exported.')) && act('cancel')}><Ban size={14} /> {t('Cancel')}</Button>}
          </div>
        </div>
        {err && <div className="mx-7 mt-2 text-[12px] text-bad">{err}</div>}
        <Tabs className="mt-2 px-5" value={cur} onChange={(v) => go(`r/${id}/${v}`)} tabs={TABS.map((x) => ({ id: x, label: L(TAB_LABEL[x][0], TAB_LABEL[x][1]), count: x === 'reviews' ? r.counts.reviews : x === 'literature' ? r.counts.literature : undefined }))} />
      </header>
      {cur !== 'progress' && parked && w.waiting && (
        <button onClick={() => go(`r/${id}/progress`)} className="shrink-0 border-b border-line px-7 py-2 text-left text-[12.5px] font-medium text-warn" style={{ background: 'color-mix(in oklab, var(--warn) 7%, var(--panel))' }}>{p.headline}{L('，去进度页处理', ' — open Progress to act')}</button>
      )}
      <div className="min-h-0 flex-1 overflow-hidden">
        {cur === 'progress' && <ProgressView id={id} r={r} p={p} events={stream.events} agent={stream.agent} reload={reload} act={act} busy={busy} onOpenChat={() => setChatOpen(true)} />}
        {cur === 'workflow' && <WorkflowView id={id} r={r} events={stream.events} />}
        {cur === 'agents' && <AgentsView id={id} r={r} agent={stream.agent} />}
        {cur === 'hypergraph' && <HypergraphView id={id} parked={['PAUSED', 'WAITING_FOR_HUMAN', 'COMPLETED', 'PARTIAL_RESULT', 'STAGNATED', 'REFUTED', 'FAILED', 'BUDGET_EXCEEDED'].includes(r.state)} />}
        {cur === 'evidence' && <EvidenceView id={id} />}
        {cur === 'observatory' && <ObservatoryView id={id} agent={stream.agent} />}
        {cur === 'proof' && <ProofView id={id} selected={w.selectedCandidate} />}
        {cur === 'reviews' && <ReviewsView id={id} r={r} />}
        {cur === 'verification' && <VerificationView id={id} r={r} />}
        {cur === 'literature' && <LiteratureView id={id} />}
        {cur === 'memory' && <MemoryView id={id} />}
        {cur === 'paper' && <PaperView id={id} r={r} />}
        {cur === 'events' && <EventsView events={stream.events} connected={stream.connected} />}
      </div>
    </div>
    {chatOpen && <StudyChatPanel id={id} r={r} onClose={() => setChatOpen(false)} onContinued={reload} />}
    </div>
  );
}

function ProgressView({ id, r, p, events, agent, reload, act, busy, onOpenChat }: { id: string; r: any; p: ReturnType<typeof computeProgress>; events: any[]; agent: Record<string, any[]>; reload: () => void; act: (path: string, json?: unknown) => Promise<void>; busy: boolean; onOpenChat: () => void }) {
  const w = r.working ?? {};
  const [stepSel, setStepSel] = useState<string>();
  const stageKey = stepSel ?? STAGES[p.currentIndex]?.key ?? 'understand';
  const stageModels = Object.fromEntries(STAGES.map((st) => { const sl = (r.config.slots as any[]).filter((x) => (STAGE_ROLES[st.key] ?? []).includes(x.role)); return [st.key, sl.length ? (sl.length > 1 ? `${modelLabel(sl[0])} +${sl.length - 1}` : modelLabel(sl[0])) : '']; }));
  const parked = r.state === 'PAUSED' || r.state === 'WAITING_FOR_HUMAN';
  const tokens = (r.usage ?? []).reduce((s: number, u: any) => s + (u.tokens ?? 0), 0);
  const transitions = events.filter((e) => e.type === 'state.transition').slice(-8).reverse();
  const toneBg = p.tone === 'wait' ? 'color-mix(in oklab, var(--warn) 9%, var(--panel))' : p.tone === 'bad' ? 'color-mix(in oklab, var(--bad) 8%, var(--panel))' : p.tone === 'ok' ? 'color-mix(in oklab, var(--ok) 8%, var(--panel))' : 'var(--panel)';
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-6 px-8 py-7">
        <section className="rounded-[14px] border border-line bg-panel px-5 py-4">
          <div className="text-[12px] font-medium text-ink-3">{L('要证明的命题（已冻结）', 'Statement (frozen)')}</div>
          <div className="display mt-1 text-[16.5px] leading-relaxed text-ink"><Tex>{r.statement}</Tex></div>
        </section>

        <section>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="display text-[18px] font-semibold text-ink">{L('研究路线', 'Route')}</h2>
            <span className="text-[12.5px] text-ink-3">{L(`第 ${p.currentIndex + 1} / 8 步`, `Step ${p.currentIndex + 1} of 8`)}{p.loops.length ? L(`，${p.loops[0]}`, `, ${p.loops[0]}`) : ''}</span>
          </div>
          <Journey p={p} selected={stageKey} onSelect={setStepSel} models={stageModels} />
          <p className="mt-2 text-[12px] text-ink-3">{L('点路线上的任意一步，在右边选这一步用哪个模型、什么推理程度；运行中也能改，从下一次调用开始生效。', 'Click any step to choose its model and reasoning level on the right; changes during a run apply from the next call.')}</p>
        </section>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex min-w-0 flex-col gap-6">
          <ProofProgressCard id={id} />
          <section className="rounded-[14px] border p-5" style={{ background: toneBg, borderColor: p.tone === 'wait' ? 'color-mix(in oklab, var(--warn) 40%, var(--line))' : 'var(--line)' }}>
            <div className="flex items-start gap-3">
              <span className={cn('mt-0.5', toneText[p.tone])}>{p.tone === 'wait' ? (w.waiting?.kind === 'approval' ? <CheckCheck size={20} /> : w.waiting?.kind === 'handoff' ? <Hand size={20} /> : <Clock size={20} />) : p.tone === 'ok' ? <CheckCheck size={20} /> : p.tone === 'bad' ? <X size={20} /> : <span className={cn('mt-1.5 block size-[10px] rounded-full bg-accent', r.running && 'pulse')} />}</span>
              <div className="min-w-0 flex-1">
                <div className="text-[12px] font-medium text-ink-3">{L('现在', 'Now')}</div>
                <p className={cn('text-[17px] font-semibold leading-snug', toneText[p.tone])}>{p.headline}</p>
                {p.detail && <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-2">{p.detail}</p>}
                <div className="mt-4 flex flex-wrap gap-2">
                  {p.action === 'start' && <Button variant="primary" className="h-[34px] px-4" disabled={busy} onClick={() => act('run')}><Play size={14} /> {t('Start')}</Button>}
                  {p.action === 'resume' && !r.running && <Button variant="primary" className="h-[34px] px-4" disabled={busy} onClick={() => act('resume')}><RotateCcw size={14} /> {t('Resume')}</Button>}
                  {p.action === 'statement' && (
                    <>
                      <Button variant="outline" className="h-[34px]" onClick={() => go(`r/${id}/verification`)}>{L('去验证页确认 Lean 命题', 'Review the Lean statement')}</Button>
                      {r.config?.mode !== 'strict-formal' && (
                        <Button variant="primary" className="h-[34px] px-4" disabled={busy} onClick={() => void act('actions', { type: 'skip-formal', reason: 'user skipped Lean in exploratory mode' }).then(() => act('resume'))}>
                          <Play size={14} /> {L('跳过 Lean，直接探索求证', 'Skip Lean & prove directly')}
                        </Button>
                      )}
                    </>
                  )}
                  {(r.state === 'PARTIAL_RESULT' || r.state === 'COMPLETED' || r.state === 'REFUTED' || r.state === 'STAGNATED') && <Button variant="outline" className="h-[34px]" onClick={() => go(`r/${id}/reviews`)}>{L('看审稿结果', 'See reviews')}</Button>}
                </div>
              </div>
            </div>
            {r.state === 'PAUSED' && !r.running && w.waiting?.kind === 'blocked' && <SwitchSubscription id={id} r={r} onDone={reload} />}
            {!r.running && ['PARTIAL_RESULT', 'STAGNATED', 'BUDGET_EXCEEDED', 'FAILED'].includes(r.state) && <StuckRecoveryPanel id={id} r={r} onOpenChat={onOpenChat} onDone={reload} />}
            {parked && w.waiting && (w.waiting.kind === 'approval' || (w.waiting.handoffs ?? []).length > 0) && <div className="mt-4 border-t border-line pt-4"><WaitingBar id={id} r={r} onDone={reload} /></div>}
          </section>

          <NowActivity r={r} events={events} agent={agent} />
          </div>

          <aside className="flex flex-col gap-6">
            <StepModels id={id} r={r} stageKey={stageKey} reload={reload} />
            {r.progress?.readiness && <PublishPanel id={id} r={r} />}
            <StudySources id={id} />
            <StudyTeam id={id} r={r} reload={reload} />
            <section className="rounded-[14px] border border-line bg-panel p-5">
              <h3 className="display text-[15px] font-semibold text-ink">{L('关键数字', 'Key numbers')}</h3>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-[12px]">
                {[[L('求证轮次', 'Rounds'), w.round ?? 0], [L('修复次数', 'Repairs'), r.progress?.repairs ?? 0], [L('待解决问题', 'Open issues'), r.counts.openIssues], [L('模型调用', 'Model calls'), w.modelCalls ?? 0], [L('token 用量', 'Tokens'), fmtNum(tokens)], [L('停滞计数', 'Stagnation'), `${w.stagnation ?? 0} / ${r.config.budget.stagnationThreshold}`]].map(([k, v]) => (
                  <div key={String(k)}><dt className="text-ink-3">{k}</dt><dd className="display text-[18px] font-semibold text-ink">{v}</dd></div>
                ))}
              </dl>
            </section>
          </aside>
        </div>

        <section className="rounded-[14px] border border-line bg-panel p-5">
          <div className="flex items-baseline justify-between">
            <h3 className="display text-[15px] font-semibold text-ink">{L('最近经过的步骤', 'Recent steps')}</h3>
            <button onClick={() => go(`r/${id}/workflow`)} className="text-[12px] text-accent hover:underline">{L('看详细流程图', 'Detailed flow')}</button>
          </div>
          <ol className="mt-3 flex flex-col">
            {transitions.map((e) => {
              const back = ['PROOF_REPAIR'].includes(e.payload.to) || (e.payload.from === 'FINAL_REVIEW' && e.payload.to === 'MANUSCRIPT_GENERATION');
              return (
                <li key={e.seq} className="flex items-baseline gap-3 border-b border-line py-2 text-[13px] last:border-0">
                  <span className="w-[46px] shrink-0 text-[12px] text-ink-3">{new Date(e.ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
                  <span className="text-ink-2">{stateLabel(e.payload.from)}</span>
                  <span className={back ? 'text-warn' : 'text-ink-3'}>{back ? '↩' : '→'}</span>
                  <span className={cn('font-medium', back ? 'text-warn' : 'text-ink')}>{stateLabel(e.payload.to)}</span>
                  {e.payload.note && <span className="truncate text-[12px] text-ink-3">{t(e.payload.note)}</span>}
                </li>
              );
            })}
            {!transitions.length && <li className="py-2 text-[13px] text-ink-3">{L('还没有开始。', 'Not started yet.')}</li>}
          </ol>
        </section>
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
          <div className="text-[12.5px] font-medium text-ink">{w.kind === 'approval' ? t('Ready for your decision') : w.kind === 'blocked' ? t('A model slot is unavailable') : t('Waiting for you')}</div>
          <div className="mt-0.5 text-[12px] text-ink-2">{w.detail}</div>
          {w.remedy && <div className="mt-1 text-[11.5px] text-ink-3">{w.remedy}{w.resetsAt ? ` · ${t('resets')} ${w.resetsAt}` : ''}</div>}
          {w.kind === 'approval' && (
            <div className="mt-2 flex gap-2">
              <Button variant="primary" onClick={() => run(() => api(`/research/${id}/actions`, { json: { type: 'approve' } }).then(() => api(`/research/${id}/resume`, { method: 'POST' })))}><CheckCheck size={13} /> {t('Approve export')}</Button>
              <Button variant="danger" onClick={() => run(() => api(`/research/${id}/actions`, { json: { type: 'reject', note: 'rejected in UI' } }))}><X size={13} /> {t('Reject (partial package)')}</Button>
            </div>
          )}
          {(w.handoffs ?? []).map((h: any) => (
            <div key={h.handoffId} className="mt-2 rounded-[8px] border border-line bg-panel p-2.5">
              {h.provider === 'muse-email' && /emailed to Muse/.test(w.detail) && <div className="mb-1.5 flex items-center gap-2 text-[11.5px] text-ink-2">{t('Request emailed to your Muse — MathLab checks the inbox every 2 minutes and resumes automatically.')} <Button size="sm" variant="outline" onClick={() => run(() => api('/muse-email/poll', { method: 'POST' }))}>{t('Check inbox now')}</Button></div>}
              <div className="flex items-center gap-2 text-[11.5px]"><Badge tone="warn">{h.slot}</Badge><span className="mono text-ink-3">{h.provider}</span><span className="mono text-[10.5px] text-ink-3">{h.handoffId}</span>
                <Button size="sm" className="ml-auto" onClick={async () => { const txt = await fetch(`/api/v1/research/${id}/file?path=${encodeURIComponent(rel(h.promptPath))}`).then((x) => x.text()); setPrompt({ ...prompt, [h.handoffId]: txt }); await navigator.clipboard?.writeText(txt).catch(() => undefined); }}>{t('Show & copy prompt')}</Button></div>
              {prompt[h.handoffId] && <Code className="mt-2 max-h-[180px]">{prompt[h.handoffId]!}</Code>}
              <textarea className="mono mt-2 h-[70px] w-full rounded-[7px] border border-line bg-panel-2 p-2 text-[11.5px] outline-none focus:border-accent" placeholder={t('Paste the answer (JSON) from a fresh conversation…')} value={answers[h.handoffId] ?? ''} onChange={(e) => setAnswers({ ...answers, [h.handoffId]: e.target.value })} />
              <div className="mt-1.5 flex gap-2">
                <input className="h-[28px] flex-1 rounded-[7px] border border-line bg-panel-2 px-2 text-[11.5px] outline-none focus:border-accent" placeholder={t('Exact model shown in the app (e.g. Gemini 4 Neon, thinking high)')} value={models[h.handoffId] ?? ''} onChange={(e) => setModels({ ...models, [h.handoffId]: e.target.value })} />
                <Button variant="primary" size="sm" disabled={!answers[h.handoffId]} onClick={() => run(() => api(`/research/${id}/actions`, { json: { type: 'import-handoff', provider: h.provider, handoffId: h.handoffId, answer: answers[h.handoffId], reportedModel: models[h.handoffId] || undefined } }))}><Upload size={12} /> {t('Import')}</Button>
                <Button size="sm" variant="outline" onClick={() => confirm(t('Skip {slot}? The result will not meet the strict independence/triple-review conditions.', { slot: h.slot })) && run(() => api(`/research/${id}/actions`, { json: { type: 'skip-slot', slot: h.slot, reason: 'skipped in UI' } }))}>{t('Skip slot')}</Button>
              </div>
            </div>
          ))}
          {msg && <div className="mt-1.5 text-[11.5px] text-bad">{msg}</div>}
        </div>
      </div>
    </div>
  );
}

function PublishPanel({ id, r }: { id: string; r: any }) {
  const { data: gh } = useResource<any>('/github/status', 0);
  const [state, setState] = useState<{ busy?: boolean; url?: string; err?: string }>({});
  const target = gh ? `${gh.org}/${gh.prRepo}` : 'Math-Eray/001';
  const open = async () => {
    if (!confirm(L(`把这项研究的成果包放到 ${target} 的一个新分支，并开一个 PR？\n不会直接改 main，合不合并由你在 GitHub 上决定。`, `Put this study's package on a new branch of ${target} and open a PR? main is not changed.`))) return;
    setState({ busy: true });
    try { const res = await api<{ url: string }>(`/research/${id}/github-pr`, { json: {} }); setState({ url: res.url }); }
    catch (e) { setState({ err: (e as Error).message }); }
  };
  return (
    <section className="rounded-[14px] border border-line bg-panel p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="display text-[15px] font-semibold text-ink">{L('能不能发表', 'Publishable?')}</h3>
        <ReadinessBadge r={r.progress.readiness} />
      </div>
      <div className="mt-3"><ReadinessDetail r={r.progress.readiness} compact /></div>
      <div className="mt-4 border-t border-line pt-3">
        {state.url ? <a href={state.url} target="_blank" rel="noreferrer noopener" className="text-[12.5px] font-medium text-accent hover:underline">{L('PR 已创建，去 GitHub 查看', 'PR opened — view on GitHub')}</a>
          : <Button variant="outline" size="sm" disabled={state.busy || gh?.ok === false} onClick={open}>{state.busy ? L('正在提交…', 'Opening…') : L(`提交到 ${target}（开 PR）`, `Open a PR on ${target}`)}</Button>}
        {state.err && <p className="mt-2 text-[12px] text-bad">{state.err}</p>}
        {gh?.ok === false && <p className="mt-2 text-[12px] text-ink-3">{L('GitHub 未连接：', 'GitHub not connected: ')}{gh.detail}</p>}
      </div>
    </section>
  );
}

function StudyTeam({ id, r, reload }: { id: string; r: any; reload: () => void }) {
  const [edit, setEdit] = useState(false);
  const [slots, setSlots] = useState<Slot[]>(r.config.slots);
  const [err, setErr] = useState<string>();
  if (edit) return (
    <section className="rounded-[14px] border border-accent bg-panel">
      <div className="flex items-center justify-between px-4 pt-4"><h3 className="display text-[15px] font-semibold text-ink">{L('这项研究用哪些模型', 'Models for this study')}</h3></div>
      <RosterEditor slots={slots} onChange={setSlots} policy={{ solverStrategy: (r.config as any).solverStrategy, finalReviewers: (r.config as any).finalReviewers }} />
      <div className="flex gap-2 px-4 pb-4">
        <Button size="sm" variant="primary" onClick={async () => { setErr(undefined); try { await api(`/research/${id}/slots`, { method: 'PUT', json: { slots } }); setEdit(false); reload(); } catch (e) { setErr((e as Error).message); } }}>{L('保存', 'Save')}</Button>
        <Button size="sm" onClick={() => { setSlots(r.config.slots); setEdit(false); }}>{L('取消', 'Cancel')}</Button>
      </div>
      {err && <p className="px-4 pb-3 text-[12px] text-bad">{err}</p>}
    </section>
  );
  return (
    <section className="rounded-[14px] border border-line bg-panel p-5">
      <div className="flex items-baseline justify-between">
        <h3 className="display text-[15px] font-semibold text-ink">{L('模型团队', 'Model team')}</h3>
        <button disabled={r.running} title={r.running ? L('先暂停才能更换', 'Pause first') : undefined} onClick={() => { setSlots(r.config.slots); setEdit(true); }} className="text-[12px] text-accent hover:underline disabled:text-ink-3 disabled:no-underline">{L('更换模型', 'Change models')}</button>
      </div>
      <ul className="mt-3 flex flex-col gap-1.5 text-[12px]">
        {(r.config.slots as Slot[]).filter((s) => ['solver', 'reviewer', 'final-reviewer', 'literature'].includes(s.role)).map((s) => (
          <li key={s.slot} className="flex justify-between gap-2"><span className="text-ink-3">{s.slot}</span><span className="mono truncate text-[11px] text-ink-2">{s.model ?? s.provider}{s.effort ? ` (${s.effort})` : ''}</span></li>
        ))}
      </ul>
      <div className="mt-3 border-t border-line pt-3"><Team compact /></div>
    </section>
  );
}
