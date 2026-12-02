import { useEffect, useState } from 'react';
import { Lock, Play } from 'lucide-react';
import { api, useResource } from '../api';
import { Badge, Button, Panel, Tex, cn } from '../ui';
import { RosterEditor } from '../components/RosterEditor';
import { L } from '../progress';
import { go } from '../App';
import { t, stateLabel } from '../i18n';

const field = 'w-full rounded-[7px] border border-line bg-panel-2 px-2.5 py-2 text-[12.5px] text-ink outline-none transition-colors focus:border-accent';

export function NewResearch() {
  const { data: settings } = useResource<any>('/settings');
  const [title, setTitle] = useState('');
  const [statement, setStatement] = useState('');
  const [mode, setMode] = useState<'exploratory' | 'strict-formal'>('exploratory');
  const [runMode, setRunMode] = useState<'subscription' | 'hybrid' | 'api'>('subscription');
  const [budget, setBudget] = useState({ maxRounds: 20, maxModelCalls: 200, maxParallelSolvers: 2, stagnationThreshold: 5, maxRepairAttempts: 8 });
  const [slots, setSlots] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const { data: modes } = useResource<any[]>('/modes');
  const [researchMode, setResearchMode] = useState<string>();
  const chooseMode = (m: any) => { if (researchMode === m.id) { setResearchMode(undefined); return; } setResearchMode(m.id); if (m.config.mode) setMode(m.config.mode); if (m.config.budget) setBudget((b) => ({ ...b, ...m.config.budget })); };
  const [error, setError] = useState<string>();
  useEffect(() => { if (settings) { setSlots(settings.defaultSlots); setRunMode(settings.runMode); } }, [settings]);

  const submit = async (autoStart: boolean) => {
    setBusy(true); setError(undefined);
    try { const { id } = await api<{ id: string }>('/research', { json: { title, statement, mode, runMode, budget, slots, autoStart, researchMode } }); go(`r/${id}`); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-[1240px] grid-cols-1 gap-4 p-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(360px,1fr)]">
        <div className="flex flex-col gap-3">
          <header>
            <h1 className="text-[20px] font-semibold tracking-tight">{t('New research')}</h1>
            <p className="mt-0.5 text-[12.5px] text-ink-3">{t('The statement is frozen and hashed at creation. Models may restate it, never replace it.')}</p>
          </header>
          <Panel title={L('研究模式', 'Research mode')} sub={L('可选。每种模式都是同一个研究内核的一组设置，下面的表单会相应更新。', 'Optional. Each mode is a preset of the same research kernel; the form below updates accordingly.')} bodyClass="flex flex-col gap-2 p-3">
            <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
              {(modes ?? []).filter((m) => m.available).map((m) => (
                <button key={m.id} type="button" onClick={() => chooseMode(m)} aria-pressed={researchMode === m.id} className={cn('rounded-[8px] border p-2.5 text-left transition-colors', researchMode === m.id ? 'border-accent bg-accent-soft' : 'border-line hover:bg-panel-2')}>
                  <div className="text-[12.5px] font-medium">{L(m.zh, m.en)}</div><div className="mt-0.5 text-[11.5px] text-ink-3">{L(m.descriptionZh, m.descriptionEn)}</div>
                </button>
              ))}
            </div>
            {(modes ?? []).some((m) => !m.available) && <details className="text-[11.5px] text-ink-3"><summary className="cursor-pointer">{L('尚未实现的模式', 'Modes not implemented yet')}</summary>{(modes ?? []).filter((m) => !m.available).map((m) => <div key={m.id} className="mt-0.5">{L(m.zh, m.en)} — {m.reason}</div>)}</details>}
          </Panel>
          <Panel title={t('Problem')} bodyClass="flex flex-col gap-3 p-3">
            <label className="flex flex-col gap-1"><span className="text-[11.5px] text-ink-3">{t('Title')}</span><input className={field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('e.g. Sum of the first n odd numbers')} /></label>
            <label className="flex flex-col gap-1"><span className="text-[11.5px] text-ink-3">{t('Statement (natural language and LaTeX)')}</span>
              <textarea className={cn(field, 'mono min-h-[150px] text-[12px] leading-relaxed')} value={statement} onChange={(e) => setStatement(e.target.value)} placeholder={'Prove that for every natural number $n$, $\\sum_{k=0}^{n-1}(2k+1) = n^2$.'} />
            </label>
            <div className="rounded-[8px] border border-dashed border-line-strong bg-bg/40 p-3">
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] text-ink-3"><Lock size={11} /> {t('Rendered preview')}</div>
              {statement ? <Tex block className="text-[14px]">{statement}</Tex> : <span className="text-[12px] text-ink-3">{t('Nothing to render yet.')}</span>}
            </div>
          </Panel>
          <Panel title={t('Research mode')} bodyClass="grid grid-cols-2 gap-2 p-3">
            {([['exploratory', 'Exploratory', 'Unformalized drafts allowed, clearly labelled UNFORMALIZED.'], ['strict-formal', 'Strict formal', 'A Lean 4 kernel check of the locked statement is required to finish.']] as const).map(([v, l, d]) => (
              <button key={v} onClick={() => setMode(v)} className={cn('rounded-[8px] border p-3 text-left transition-colors', mode === v ? 'border-accent bg-panel-2' : 'border-line hover:border-line-strong')}>
                <div className="text-[12.5px] font-medium">{l}</div><div className="mt-0.5 text-[11.5px] text-ink-3">{d}</div>
              </button>
            ))}
          </Panel>
          <Panel title={L('谁来做、用多大推理', 'Who does what, at which reasoning level')} sub={L('默认值来自设置，可以只改这一项研究', 'Defaults from Settings; change for this study only')}>
            <RosterEditor slots={slots} onChange={setSlots} policy={settings ? { solverStrategy: settings.solverStrategy, finalReviewers: settings.finalReviewers } : undefined} />
          </Panel>
          {error && <div className="rounded-[8px] border border-bad/40 px-3 py-2 text-[12px] text-bad">{error}</div>}
          <div className="flex gap-2">
            <Button variant="primary" disabled={!title || !statement || busy} onClick={() => submit(true)}><Play size={13} /> {t('Create and start')}</Button>
            <Button variant="outline" disabled={!title || !statement || busy} onClick={() => submit(false)}>{t('Create only')}</Button>
          </div>
        </div>

        <div className="flex flex-col gap-3 xl:pt-[52px]">
          <Panel title={t('Billing mode')} bodyClass="flex flex-col gap-2 p-3">
            <div className="grid grid-cols-3 gap-1 rounded-[8px] border border-line bg-panel-2 p-1">
              {(['subscription', 'hybrid', 'api'] as const).map((m) => <button key={m} onClick={() => setRunMode(m)} className={cn('h-[26px] rounded-[6px] text-[12px] transition-colors', runMode === m ? 'bg-panel text-ink shadow-sm' : 'text-ink-3 hover:text-ink-2')}>{t(m)}</button>)}
            </div>
            <p className="text-[11.5px] text-ink-3">{t('Paid API fallback is always off. A slot that cannot run pauses its node with the reason and a fix — it is never replaced by another model.')}</p>
          </Panel>
          <Panel title={t('Budget')} bodyClass="grid grid-cols-2 gap-2 p-3">
            {Object.entries(budget).map(([k, v]) => (
              <label key={k} className="flex flex-col gap-1"><span className="text-[11px] text-ink-3">{t(k.replace(/([A-Z])/g, ' $1').toLowerCase())}</span>
                <input type="number" min={1} className={cn(field, 'mono h-[30px] py-1')} value={v} onChange={(e) => setBudget({ ...budget, [k]: Number(e.target.value) })} /></label>
            ))}
          </Panel>
        </div>
      </div>
    </div>
  );
}
