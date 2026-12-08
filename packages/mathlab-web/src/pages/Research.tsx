import { useEffect, useState } from 'react';
import { Ban, Download, Hand, Pause, Play, RotateCcw, Upload, CheckCheck, X, Clock, ArrowLeft, BookOpen, ChevronDown, MessageSquare } from 'lucide-react';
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
import { savedProofTranslation } from './proof-translations';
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
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 pt-4 md:flex-nowrap md:px-7">
          <button aria-label={L('返回研究台', 'Back')} onClick={() => go('')} className="rounded-[8px] p-1.5 text-ink-3 hover:bg-panel-2 hover:text-ink"><ArrowLeft size={16} /></button>
          <div className="min-w-0 flex-1 basis-[65%] md:basis-auto">
            <h1 className="display truncate text-[21px] font-semibold leading-tight text-ink"><Tex>{r.statementTranslations?.[L('zh', 'en')]?.title ?? r.title}</Tex></h1>
            <div className="mt-0.5 flex items-center gap-2 text-[12px] text-ink-3">
              <span>{r.config.mode === 'strict-formal' ? L('严格模式：必须通过 Lean 验证', 'Strict: Lean required') : L('探索模式：允许未形式化的草稿', 'Exploratory')}</span>
              <span aria-hidden>/</span><span>{L(`创建于 ${fmtTime(r.created_at)}`, `created ${fmtTime(r.created_at)}`)}</span>
            </div>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 md:w-auto md:shrink-0 md:flex-nowrap">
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

type SavedProof = {
  artifactHash?: string;
  proofSteps?: Array<{ id: string; claim: string; justification: string; status: string }>;
  proofLatex?: string;
  counterexample?: string | null;
};

type StatementTranslations = Partial<Record<'zh' | 'en', { title?: string; statement: string }>>;

function StatementProof({ id, statement, translations, refresh, candidate, hasManuscript }: { id: string; statement: string; translations: StatementTranslations; refresh: () => void; candidate?: string; hasManuscript: boolean }) {
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState<'original' | 'zh' | 'en'>(() => L('zh', 'en') === 'zh' ? 'zh' : 'en');
  const [draft, setDraft] = useState<{ zh: string; en: string }>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const activeLanguage = language !== 'original' && translations[language] ? language : 'original';
  const display = activeLanguage === 'original' ? statement : translations[activeLanguage]?.statement ?? statement;
  const save = async () => {
    if (!draft) return;
    setSaving(true); setError(undefined);
    try {
      await api(`/research/${id}/statement-translations`, { method: 'PUT', json: {
        zh: draft.zh.trim() ? { ...translations.zh, statement: draft.zh } : undefined,
        en: draft.en.trim() ? { ...translations.en, statement: draft.en } : undefined,
      } });
      setDraft(undefined);
      refresh();
    } catch (e) { setError((e as Error).message); } finally { setSaving(false); }
  };
  return (
    <section className="rounded-[14px] border border-line bg-panel px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-x-5 gap-y-3">
        <div className="min-w-0 max-w-full flex-1 basis-[16rem]">
          <h2 className="text-[12px] font-medium text-ink-3">{L('这项研究要证明什么', 'What this study aims to prove')}</h2>
          <div className="display mt-1 overflow-x-auto text-[16.5px] leading-relaxed text-ink"><Tex>{display}</Tex></div>
        </div>
        {candidate && <Button variant="outline" size="sm" aria-expanded={open} aria-controls="saved-proof-reader" onClick={() => setOpen(!open)}>
          <BookOpen size={14} /> {open ? L('收起证明', 'Hide proof') : L('阅读证明', 'Read proof')} <ChevronDown size={13} className={cn(open && 'rotate-180')} />
        </Button>}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {(['original', 'zh', 'en'] as const).filter((lang) => lang === 'original' || translations[lang]).map((lang) => (
          <Button key={lang} size="sm" variant={lang === activeLanguage ? 'outline' : 'ghost'}
            aria-pressed={lang === activeLanguage}
            onClick={() => setLanguage(lang)}>{lang === 'original' ? L('原始命题', 'Original statement') : lang === 'zh' ? '中文' : 'English'}</Button>
        ))}
        <Button size="sm" variant="ghost" onClick={() => { setError(undefined); setDraft(draft ? undefined : { zh: translations.zh?.statement ?? '', en: translations.en?.statement ?? '' }); }}>
          {draft ? L('收起编辑', 'Close editor') : L('编辑中英文', 'Edit translations')}
        </Button>
      </div>
      {draft && <form className="mt-3 grid gap-3 rounded-[9px] border border-line bg-panel-2 p-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {(['zh', 'en'] as const).map((lang) => <label key={lang} className="grid gap-1 text-[12px] text-ink-2">
          {lang === 'zh' ? '中文命题' : 'English statement'}
          <textarea className="min-h-20 w-full resize-y rounded-[7px] border border-line bg-panel p-2 text-[13px] text-ink" maxLength={20000}
            value={draft[lang]} onChange={(e) => setDraft({ ...draft, [lang]: e.target.value })} />
        </label>)}
        <p className="text-[12px] text-ink-3">{L('译文用于阅读。研究与验收以冻结的原始命题为准。', 'Translations are for reading. Research and verification use the frozen original.')}</p>
        {error && <p role="alert" className="text-[12px] text-bad">{error}</p>}
        <div><Button type="submit" size="sm" variant="primary" disabled={saving}>{L('保存译文', 'Save translations')}</Button></div>
      </form>}
      {open && candidate && <SavedProofReader key={candidate} id={id} candidate={candidate} hasManuscript={hasManuscript} />}
    </section>
  );
}

function SavedProofReader({ id, candidate, hasManuscript }: { id: string; candidate: string; hasManuscript: boolean }) {
  const proofPath = `proofs/${candidate}.json`;
  const { data, error, reload } = useResource<SavedProof>(`/research/${id}/file?path=${encodeURIComponent(proofPath)}`);
  const [language, setLanguage] = useState<'zh' | 'en'>(L('zh', 'en') === 'zh' ? 'zh' : 'en');
  const translation = savedProofTranslation(data?.artifactHash);
  const showTranslation = translation && language === 'zh';
  const steps = data?.proofSteps ?? [];
  const body = /\\begin\{proof\}([\s\S]*?)\\end\{proof\}/.exec(data?.proofLatex ?? '')?.[1]
    ?.replace(/\\(?:medskip|bigskip|smallskip|noindent|par)\b/g, '')
    .replace(/\\textbf\{([^{}]*)\}/g, '**$1**')
    .replace(/^\s*\\(?:begin|end)\{itemize\}[ \t]*$/gm, '')
    .replace(/^[ \t]*\\item\s+/gm, '• ')
    .trim();
  return (
    <div id="saved-proof-reader" className="mt-4 border-t border-line pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-[14px] font-semibold text-ink">{L('当前候选的证明与依据', 'Current candidate and reasoning')}</h3>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onClick={() => go(`r/${id}/proof`)}>{L('看证明结构', 'View proof graph')}</Button>
          {hasManuscript && <Button size="sm" variant="ghost" onClick={() => go(`r/${id}/paper`)}>{L('看论文', 'View paper')}</Button>}
        </div>
      </div>
      {error ? <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-ink-2">
        <span>{L('暂时无法读取这份证明。', 'Could not load this proof.')}</span>
        <Button size="sm" variant="outline" onClick={reload}>{L('重试', 'Retry')}</Button>
      </div> : !data ? <p role="status" className="mt-2 text-[13px] text-ink-3">{L('正在读取证明…', 'Loading proof…')}</p> : (
        <>
          {translation && (
            <>
              <aside className="my-3 max-w-4xl rounded-[9px] border border-line bg-panel-2 px-4 py-3 text-[13px] leading-relaxed text-ink-2">
                <h4 className="font-semibold text-ink">{L('这份证明的价值', 'What this proof contributes')}</h4>
                <p className="mt-1"><strong className="text-ink">{L('证明难度 · 入门偏中等', 'Proof difficulty · introductory to intermediate')}</strong></p>
                <p>{L('约为大一离散数学或入门组合竞赛水平。读懂需要子序列、反证法和鸽巢原理。独立做出的主要难点，是想到给每个位置同时记录递增和递减两个长度。', 'Roughly first-year discrete mathematics or introductory contest combinatorics. Reading it requires subsequences, contradiction, and the pigeonhole principle. Finding the proof hinges on tracking both lengths at each position.')}</p>
                <p className="mt-1">{L('适合学习和复现。它展示如何用两个最长长度把子序列问题转成鸽巢原理。五项版本是经典 Erdős–Szekeres 定理的特例，作为原创研究的贡献有限。', 'Useful for learning and replication. It turns a subsequence problem into a pigeonhole argument by tracking two lengths. The five-term case is a special case of the classical Erdős–Szekeres theorem and has limited novelty on its own.')} <a className="underline underline-offset-2" href={translation.source} target="_blank" rel="noreferrer">{L('1935 年原论文', '1935 paper')}</a></p>
              </aside>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant={showTranslation ? 'primary' : 'outline'} aria-pressed={!!showTranslation} onClick={() => setLanguage('zh')}>中文译文</Button>
                <Button size="sm" variant={showTranslation ? 'outline' : 'primary'} aria-pressed={!showTranslation} onClick={() => setLanguage('en')}>{L('英文排版', 'Formatted English')}</Button>
              </div>
            </>
          )}
          {showTranslation && <article lang="zh-Hans" className="mt-4 max-w-4xl space-y-5 break-words text-[14px] text-ink-2">
            <p className="font-semibold text-ink"><Tex>{translation.statement}</Tex></p>
            {translation.sections.map((section) => (
              <section key={section.title} className="space-y-2">
                <h4 className="font-semibold text-ink">{section.title}</h4>
                {section.paragraphs.map((text) => <p key={text}><Tex>{text}</Tex></p>)}
              </section>
            ))}
          </article>}
          {data.counterexample && <p className="mt-3 break-words text-[13px] text-ink-2"><strong>{L('候选反例', 'Proposed counterexample')}</strong> · <Tex>{data.counterexample}</Tex></p>}
          {!showTranslation && body && <div className="mt-3 max-w-4xl overflow-x-auto break-words text-[14px] text-ink-2">
            <Tex block>{body}</Tex>
          </div>}
          {!showTranslation && !body && steps.length > 0 && <ol className="mt-2 max-w-4xl divide-y divide-line">
            {steps.map((step, i) => <li key={i} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 py-3">
              <span aria-hidden="true" className="mono pt-0.5 text-[12px] text-ink-3">{i + 1}.</span>
              <div className="overflow-x-auto break-words text-[13.5px] leading-relaxed">
                <p className="font-medium text-ink"><Tex>{step.claim}</Tex>{step.status === 'unproved' && <span className="ml-2 text-[12px] text-warn">{L('待证明', 'Open')}</span>}</p>
                {step.justification.trim() && <p className="mt-1 text-ink-2"><Tex>{step.justification}</Tex></p>}
              </div>
            </li>)}
          </ol>}
          {data.proofLatex?.trim() ? (
            <details className="mt-3 rounded-[9px] border border-line bg-panel-2 px-3.5 py-2.5" open={!body && !steps.length}>
              <summary className="cursor-pointer text-[13px] font-medium text-ink">{L('查看 LaTeX 源码', 'View LaTeX source')}</summary>
              <pre className="mono mt-3 max-h-96 overflow-auto whitespace-pre-wrap break-words text-[12px] leading-relaxed text-ink-2">{data.proofLatex}</pre>
            </details>
          ) : !steps.length && !data.counterexample && <p className="mt-3 text-[13px] text-ink-3">{L('当前候选没有保存证明正文。', 'This candidate has no saved proof text.')}</p>}
        </>
      )}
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
      <div className="mx-auto flex max-w-[1180px] flex-col gap-6 px-4 py-5 sm:px-8 sm:py-7">
        <StatementProof key={id} id={id} statement={r.statement} translations={r.statementTranslations ?? {}} refresh={reload} candidate={w.selectedCandidate} hasManuscript={!!w.manuscript} />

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
            {r.significance && (['COMPLETED', 'READY_FOR_EXPORT', 'REFUTED', 'STAGNATED', 'PARTIAL_RESULT', 'BUDGET_EXCEEDED'].includes(r.state) || (r.state === 'WAITING_FOR_HUMAN' && w.waiting?.kind === 'approval')) && (
              <SignificanceCard s={r.significance} />
            )}
            {parked && w.waiting && (w.waiting.kind === 'approval' || (w.waiting.handoffs ?? []).length > 0) && <div className="mt-4 border-t border-line pt-4"><WaitingBar id={id} r={r} onDone={reload} /></div>}
          </section>

          <NowActivity r={r} events={events} agent={agent} />
          </div>

          <aside className="flex flex-col gap-6">
            <StepModels id={id} r={r} stageKey={stageKey} reload={reload} />
            {r.progress?.readiness && <PublishPanel id={id} r={r} reload={reload} />}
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
  const museHandoff = (w.handoffs ?? []).some((h: { provider: string }) => h.provider === 'muse-email');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [models, setModels] = useState<Record<string, string>>({});
  const [prompt, setPrompt] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string>();
  const [mailBusy, setMailBusy] = useState(false);
  const [mailNotice, setMailNotice] = useState<string>();
  const run = async (fn: () => Promise<unknown>) => { setMsg(undefined); try { await fn(); onDone(); } catch (e) { setMsg((e as Error).message); } };
  const rel = (p: string) => p.slice(p.indexOf(`/${id}/`) + id.length + 2);
  return (
    <div className="rise shrink-0 border-b border-line px-5 py-3" style={{ background: 'color-mix(in oklab, var(--warn) 6%, var(--panel))' }}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 text-warn">{w.kind === 'approval' ? <CheckCheck size={16} /> : w.kind === 'blocked' ? <Clock size={16} /> : <Hand size={16} />}</span>
        <div className="min-w-0 flex-1">
          <div className="text-[12.5px] font-medium text-ink">{w.kind === 'approval' ? t('Ready for your decision') : w.kind === 'blocked' ? t('A model slot is unavailable') : t('Waiting for you')}</div>
          <div className="mt-0.5 text-[12px] text-ink-2">{museHandoff ? L('收到并校验 Muse 回信后，研究会自动继续。也可以手动查收或重发。', 'The study resumes after MathLab validates Muse’s reply. You can check the inbox or resend.') : w.detail}</div>
          {!museHandoff && w.remedy && <div className="mt-1 text-[11.5px] text-ink-3">{w.remedy}{w.resetsAt ? ` · ${t('resets')} ${w.resetsAt}` : ''}</div>}
          {w.kind === 'approval' && (
            <div className="mt-2 flex gap-2">
              <Button variant="primary" onClick={() => run(() => api(`/research/${id}/actions`, { json: { type: 'approve' } }).then(() => api(`/research/${id}/resume`, { method: 'POST' })))}><CheckCheck size={13} /> {t('Approve export')}</Button>
              <Button variant="danger" onClick={() => run(() => api(`/research/${id}/actions`, { json: { type: 'reject', note: 'rejected in UI' } }))}><X size={13} /> {t('Reject (partial package)')}</Button>
            </div>
          )}
          {(w.handoffs ?? []).map((h: any) => (
            <div key={h.handoffId} className="mt-2 rounded-[8px] border border-line bg-panel p-2.5">
              {h.provider === 'muse-email' && <div className="mb-2 flex flex-wrap items-center gap-2 text-[11.5px] text-ink-2">
                <Button size="sm" variant="outline" disabled={mailBusy} onClick={() => {
                  setMailBusy(true); setMailNotice(undefined);
                  void run(async () => {
                    const results = await api<Array<{ researchId: string; imported: boolean; error?: string }>>('/muse-email/poll', { method: 'POST', json: { researchId: id } });
                    const result = results.find((x) => x.researchId === id);
                    if (result?.error) throw new Error(result.error);
                    setMailNotice(result?.imported ? L('已收到回信，正在继续。', 'Reply received. Continuing.') : L('还没有找到回信。', 'No reply found yet.'));
                  }).finally(() => setMailBusy(false));
                }}>{L('查收 Muse 回信', 'Check Muse inbox')}</Button>
                <Button size="sm" variant="outline" disabled={mailBusy} onClick={() => {
                  setMailBusy(true); setMailNotice(undefined);
                  void run(async () => {
                    const res = await api<{ sent: boolean }>(`/research/${id}/muse-resend`, { json: { handoffId: h.handoffId } });
                    setMailNotice(res.sent ? L('已重新发送。收到回信后自动继续。', 'Resent. The study continues when the reply arrives.') : L('已有回信，正在检查。', 'A reply is already available.'));
                  }).finally(() => setMailBusy(false));
                }}>{L('重新发给 Muse', 'Resend to Muse')}</Button>
                {mailNotice && <span role="status">{mailNotice}</span>}
              </div>}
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

function SignificanceCard({ s }: { s: any }) {
  const tierTone: Record<string, 'ok' | 'accent' | 'warn' | 'plain'> = { S: 'ok', A: 'ok', B: 'warn', C: 'plain', D: 'plain' };
  const clsLabel = (c: string) => {
    if (c === 'NOVEL' || c === 'ORIGINAL' || c === 'NEW') return { tone: 'ok' as const, text: L('原创', 'Novel') };
    if (c === 'POSSIBLY_NOVEL') return { tone: 'accent' as const, text: L('可能原创（待人工查重）', 'Possibly novel') };
    if (c === 'IMPLIED_BY_KNOWN_RESULT') return { tone: 'warn' as const, text: L('可由前人结果推得', 'Implied by known') };
    if (c === 'KNOWN' || c === 'SPECIAL_CASE_OF_KNOWN') return { tone: 'warn' as const, text: L('已知结果', 'Known') };
    return { tone: 'plain' as const, text: c };
  };
  return (
    <div className="mt-4 rounded-[12px] border border-line bg-panel p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[13px] font-semibold text-ink">{L('成果含金量评估', 'Contribution & Significance')}</div>
        <Badge tone={tierTone[s.tier] ?? 'plain'}>{L(s.labelZh, s.labelEn)}</Badge>
      </div>
      <p className="mt-2 text-[13.5px] font-medium leading-relaxed text-ink">{L(s.headlineZh, s.headlineEn)}</p>
      <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-2">
        <span className="font-medium text-ink">{L('大概是什么水平：', 'Caliber: ')}</span>
        {L(s.benchmarkZh, s.benchmarkEn)}
      </p>
      <p className="mt-1 text-[12px] leading-relaxed text-ink-3">{L(s.detailZh, s.detailEn)}</p>
      {Array.isArray(s.theorems) && s.theorems.length > 0 && (
        <div className="mt-3 rounded-[9px] border border-line bg-panel-2 p-3">
          <div className="text-[11.5px] font-medium text-ink-3">{L('逐条结论原创度拆解', 'Claim-by-claim novelty')}</div>
          <ul className="mt-2 space-y-1.5">
            {s.theorems.map((th: any, idx: number) => {
              const tag = clsLabel(String(th.classification ?? ''));
              return (
                <li key={idx} className="flex flex-wrap items-start justify-between gap-2 text-[12px]">
                  <span className="min-w-0 flex-1 text-ink-2">{th.claimId}</span>
                  <Badge tone={tag.tone}>{tag.text}</Badge>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {Array.isArray(s.provedPartialLemmas) && s.provedPartialLemmas.length > 0 && (
        <div className="mt-3 rounded-[9px] border border-line bg-panel-2 p-3">
          <div className="text-[11.5px] font-medium text-ink-3">{L('目前已证出的阶段性引理 / 充分条件', 'Partial lemmas / sufficient conditions proved so far')}</div>
          <ul className="mt-2 space-y-1.5">
            {s.provedPartialLemmas.map((l: any, idx: number) => (
              <li key={idx} className="text-[12px] leading-relaxed text-ink-2">
                <span className="mono mr-1.5 font-medium text-ink">{l.id}</span>
                <Tex>{l.statement}</Tex>
              </li>
            ))}
          </ul>
        </div>
      )}
      {Array.isArray(s.discoveredBarriers) && s.discoveredBarriers.length > 0 && (
        <div className="mt-3 rounded-[9px] border border-line bg-panel-2 p-3">
          <div className="text-[11.5px] font-medium text-ink-3">{L('已探明的关键数学障碍', 'Discovered mathematical barriers')}</div>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-ink-2">
            {s.discoveredBarriers.map((b: string, idx: number) => (
              <li key={idx}><Tex>{b}</Tex></li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-3 border-t border-line pt-2.5 text-[12px] leading-relaxed text-ink-2">
        <span className="font-medium text-ink">{L('怎么进一步提升含金量：', 'How to raise impact: ')}</span>
        {L(s.nextStepZh, s.nextStepEn)}
      </p>
    </div>
  );
}

function PublishPanel({ id, r, reload }: { id: string; r: any; reload: () => void }) {
  const { data: gh } = useResource<any>('/github/status', 0);
  const [branch, setBranch] = useState('main');
  const [state, setState] = useState<{ busy?: boolean; url?: string; pushedBranch?: string; err?: string }>({});
  const [upBusy, setUpBusy] = useState(false);
  const [upErr, setUpErr] = useState<string>();
  const target = gh ? `${gh.org}/${gh.prRepo}` : 'Math-Eray/001';
  const cleanBranch = branch.trim() || 'main';
  const missingLean = !r.working?.formal?.verified;
  const missingPdf = !r.working?.manuscript?.pdf;
  const canUpgrade = !r.running && !!r.working?.selectedCandidate && (missingLean || missingPdf) && ['COMPLETED', 'READY_FOR_EXPORT', 'WAITING_FOR_HUMAN', 'PARTIAL_RESULT'].includes(r.state);
  const upgradeForPublish = async () => {
    const desc = missingLean
      ? L('将保留当前已通过审稿的证明，直接切换为严格形式化模式，自动补跑 Lean 4 验证 → 重新生成含 Lean 证书的终版 PDF → 终审，完成后即可发布到 Zenodo。确认开始？', 'Keep the reviewed proof, switch to strict-formal mode, run Lean 4 verification, rebuild the final PDF with the Lean certificate, and re-run final review so it is ready for Zenodo. Start now?')
      : L('重新生成终版论文 PDF 并完成终审，完成后即可发布到 Zenodo。确认开始？', 'Rebuild the final manuscript PDF and finish final review so it is ready for Zenodo. Start now?');
    if (!confirm(desc)) return;
    setUpBusy(true); setUpErr(undefined);
    try {
      await api(`/research/${id}/prepare-publish`, { method: 'POST' });
      reload();
    } catch (e) { setUpErr((e as Error).message); } finally { setUpBusy(false); }
  };
  const pushBranch = async () => {
    if (!confirm(L(`把这项研究的成果包直接提交并推送到 ${target} 的 ${cleanBranch} 分支？`, `Commit and push this study's package directly to branch ${cleanBranch} of ${target}?`))) return;
    setState({ busy: true });
    try {
      const res = await api<{ url: string; branch: string }>(`/research/${id}/github-push`, { json: { branch: cleanBranch } });
      setState({ url: res.url, pushedBranch: res.branch });
    } catch (e) { setState({ err: (e as Error).message }); }
  };
  return (
    <section className="rounded-[14px] border border-line bg-panel p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="display text-[15px] font-semibold text-ink">{L('能不能发表', 'Publishable?')}</h3>
        <ReadinessBadge r={r.progress.readiness} />
      </div>
      <div className="mt-3"><ReadinessDetail r={r.progress.readiness} compact /></div>
      <div className="mt-4 border-t border-line pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-[12px] text-ink-3">
            <span>{L('目标分支', 'Branch')}</span>
            <input
              type="text"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              placeholder="main"
              className="mono h-[28px] w-[112px] rounded-[7px] border border-line bg-panel-2 px-2 text-[12px] text-ink outline-none focus:border-accent"
            />
          </label>
          {state.url ? (
            <a href={state.url} target="_blank" rel="noreferrer noopener" className="text-[12.5px] font-medium text-accent hover:underline">
              {L(`已推送到 ${state.pushedBranch ?? cleanBranch}，去 GitHub 查看`, `Pushed to ${state.pushedBranch ?? cleanBranch} — view on GitHub`)}
            </a>
          ) : (
            <Button variant="outline" size="sm" disabled={state.busy || gh?.ok === false} onClick={pushBranch}>
              {state.busy ? L(`正在推送到 ${cleanBranch}…`, `Pushing to ${cleanBranch}…`) : L(`提交到 ${target} (${cleanBranch})`, `Push to ${target} (${cleanBranch})`)}
            </Button>
          )}
        </div>
        {state.err && <p className="mt-2 text-[12px] text-bad">{state.err}</p>}
        {canUpgrade && (
          <div className="mt-3 rounded-[10px] border border-line bg-panel-2 p-3">
            <div className="text-[12px] font-medium text-ink">{L('想发 Zenodo？先一键补齐缺失项', 'Preparing for Zenodo? Fill missing checks')}</div>
            <p className="mt-1 text-[11.5px] leading-relaxed text-ink-3">
              {missingLean
                ? L('当前缺少 Lean 4 形式化验证。点下面按钮会保留现有证明，自动补跑 Lean 4 机器验证并重新生成带证书的终版 PDF。', 'Lean 4 verification is missing. Click below to keep the existing proof, run Lean 4 verification, and rebuild the final PDF.')
                : L('当前缺少终版 paper.pdf。点下面按钮自动重新编译终版论文。', 'Final paper.pdf is missing. Click below to rebuild it.')}
            </p>
            <Button className="mt-2" size="sm" variant="primary" disabled={upBusy} onClick={() => void upgradeForPublish()}>
              {upBusy ? L('正在启动补齐…', 'Starting upgrade…') : missingLean ? L('为发 Zenodo 一键补齐 Lean 4 与终版 PDF', 'Upgrade for Zenodo (add Lean 4 & PDF)') : L('为发 Zenodo 补齐终版 PDF', 'Build final PDF for Zenodo')}
            </Button>
            {upErr && <p className="mt-1.5 text-[12px] text-bad">{upErr}</p>}
          </div>
        )}
        {r.state === 'COMPLETED' && (
          <ZenodoPublish id={id} title={r.title} defaultAbstract={r.manuscriptAbstract ?? ''} hasPdf={!!r.working?.manuscript?.pdf} />
        )}
        {gh?.ok === false && <p className="mt-2 text-[12px] text-ink-3">{L('GitHub 未连接：', 'GitHub not connected: ')}{gh.detail}</p>}
      </div>
    </section>
  );
}

function ZenodoPublish({ id, title, defaultAbstract, hasPdf }: { id: string; title: string; defaultAbstract: string; hasPdf: boolean }) {
  const settings = useResource<{ secrets?: { zenodo_token?: boolean } }>('/settings');
  const [open, setOpen] = useState(false);
  const [metadata, setMetadata] = useState({ title, author: 'Tian, Ruiming', abstract: defaultAbstract, token: '' });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [record, setRecord] = useState<{ url: string; doi?: string }>();
  useEffect(() => {
    setMetadata((prev) => ({ ...prev, title: prev.title || title, abstract: prev.abstract || defaultAbstract }));
  }, [title, defaultAbstract]);
  const publish = async () => {
    if (!confirm(L('公开发布最终 PDF 到正式版 Zenodo（zenodo.org），按 CC BY 4.0 授权并永久申请 DOI？', 'Publish the final PDF publicly on Zenodo (zenodo.org) under CC BY 4.0 and mint a permanent DOI?'))) return;
    setBusy(true); setMessage('');
    try {
      setRecord(await api(`/research/${id}/zenodo`, { json: { ...metadata, token: metadata.token || undefined } }));
      setMetadata({ ...metadata, token: '' }); setOpen(false);
    } catch (e) { setMessage((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="mt-3 border-t border-line pt-3">
      {record ? <a className="text-[12.5px] font-medium text-accent underline" href={record.url} target="_blank" rel="noreferrer">{record.doi ? `Zenodo DOI: ${record.doi}` : L('去 Zenodo 查看记录', 'View Zenodo record')}</a>
        : <Button size="sm" variant="primary" disabled={!hasPdf} onClick={() => setOpen(!open)}>{L('发布到 Zenodo（申请正式 DOI）', 'Publish to Zenodo (DOI)')}</Button>}
      {!hasPdf && !record && <p className="mt-1.5 text-[11.5px] text-ink-3">{L('当前成果还没有编译出 paper.pdf，暂无法上传 Zenodo。', 'No compiled paper.pdf yet; build the PDF before publishing to Zenodo.')}</p>}
      {open && <form className="mt-2.5 grid gap-2" onSubmit={(e) => { e.preventDefault(); void publish(); }}>
        {([['title', '论文标题', 'Title'], ['author', '作者（姓, 名）', 'Author (family, given)'], ['abstract', '摘要（已自动填入，可修改）', 'Abstract (auto-filled, editable)']] as const).map(([key, zh, en]) => (
          <label key={key} className="grid gap-1 text-[12px] text-ink-2">{L(zh, en)}
            <textarea required rows={key === 'abstract' ? 4 : 1} className="w-full rounded border border-line bg-panel-2 p-1.5 text-[12px] text-ink"
              value={metadata[key]} onChange={(e) => setMetadata({ ...metadata, [key]: e.target.value })} />
          </label>
        ))}
        {!settings.data?.secrets?.zenodo_token && <label className="grid gap-1 text-[12px] text-ink-2">
          {L('Zenodo 访问令牌（deposit:write、deposit:actions）', 'Zenodo access token (deposit:write, deposit:actions)')}
          <input type="password" required autoComplete="off" className="w-full rounded border border-line bg-panel-2 p-1.5 text-[12px] text-ink" value={metadata.token} onChange={(e) => setMetadata({ ...metadata, token: e.target.value })} />
        </label>}
        <Button size="sm" variant="primary" disabled={busy} type="submit">{busy ? L('发布中…', 'Publishing…') : L('确认公开发布到 Zenodo', 'Confirm public release on Zenodo')}</Button>
        {message && <p role="alert" className="text-[12px] text-bad">{message}</p>}
      </form>}
    </div>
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
