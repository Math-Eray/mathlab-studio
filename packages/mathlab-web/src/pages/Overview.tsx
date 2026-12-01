import { ArrowRight, CircleCheck, Plus, ShieldAlert } from 'lucide-react';
import { useResource, toneOf, fmtTime } from '../api';
import { Badge, Button, Dot, Panel, Stat, Empty } from '../ui';
import { go } from '../App';
import { t, stateLabel } from '../i18n';

const TERMINAL = new Set(['COMPLETED', 'PARTIAL_RESULT', 'STAGNATED', 'REFUTED', 'FAILED', 'BUDGET_EXCEEDED']);

export function Overview({ list }: { list: any[] }) {
  const { data: providers } = useResource<any[]>('/providers', 0);
  const active = list.filter((r) => !TERMINAL.has(r.state));
  const done = list.filter((r) => r.state === 'COMPLETED');
  const waiting = list.filter((r) => r.state === 'WAITING_FOR_HUMAN' || r.state === 'PAUSED');
  const recent = list[0]?.id;
  const { data: events } = useResource<any[]>(recent ? `/research/${recent}/events?after=0&limit=2000` : null, 5000);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-[1240px] flex-col gap-4 p-6">
        <header className="flex items-end justify-between">
          <div>
            <h1 className="text-[20px] font-semibold tracking-tight">{t('Overview')}</h1>
            <p className="mt-0.5 text-[12.5px] text-ink-3">{t('Every result below is labelled by how it was established — kernel-checked, AI-reviewed, or unverified.')}</p>
          </div>
          <Button variant="primary" onClick={() => go('new')}><Plus size={14} /> {t('New research')}</Button>
        </header>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label={t('Active research')} value={active.length} hint={t('{n} running now', { n: list.filter((r) => r.running).length })} tone={active.length ? 'run' : undefined} />
          <Stat label={t('Needs you')} value={waiting.length} hint={t('paused or waiting')} tone={waiting.length ? 'warn' : undefined} />
          <Stat label={t('Completed')} value={done.length} hint={t('passed every configured gate')} tone={done.length ? 'ok' : undefined} />
          <Stat label={t('Refuted')} value={list.filter((r) => r.state === 'REFUTED').length} hint={t('verified counterexample')} />
          <Stat label={t('Partial / stagnated')} value={list.filter((r) => ['PARTIAL_RESULT', 'STAGNATED', 'BUDGET_EXCEEDED'].includes(r.state)).length} hint={t('partial packages exported')} />
        </div>

        <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1.6fr)_minmax(340px,1fr)]">
          <Panel title={t('Research projects')} sub={t('{n} total', { n: list.length })}>
            {list.length ? (
              <table className="w-full text-[12px]">
                <thead><tr className="border-b border-line text-left text-[11px] text-ink-3"><th className="py-2 pl-3 font-medium">{t('Title')}</th><th className="px-3 font-medium">{t('State')}</th><th className="px-3 font-medium">{t('Mode')}</th><th className="px-2 font-medium whitespace-nowrap">{t('Round')}</th><th className="pr-3 text-right font-medium whitespace-nowrap">{t('Updated')}</th></tr></thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.id} onClick={() => go(`r/${r.id}`)} className="cursor-pointer border-b border-line last:border-0 hover:bg-panel-2">
                      <td className="max-w-0 w-full truncate py-2 pl-3 text-ink">{r.title}</td>
                      <td className="px-3"><span className="flex items-center gap-1.5 whitespace-nowrap"><Dot tone={toneOf(r.state)} live={r.running} /><span className="text-[11.5px] text-ink-2">{stateLabel(r.state)}</span></span></td>
                      <td className="px-3"><Badge tone={r.mode === 'strict-formal' ? 'accent' : 'plain'}>{r.mode === 'strict-formal' ? t('Strict formal') : t('Exploratory')}</Badge></td>
                      <td className="mono px-2 text-ink-2">{r.round}</td>
                      <td className="mono pr-3 text-right text-[11px] whitespace-nowrap text-ink-3">{fmtTime(r.updated_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <Empty title={t('No research yet')}>{t('Start with a precise statement. MathLab freezes it, hashes it and never lets a model change it.')}</Empty>}
          </Panel>

          <div className="flex flex-col gap-3">
            <Panel title={t('Model availability')} sub={t('live health checks')} actions={<Button size="sm" onClick={() => go('settings')}>{t('Manage')} <ArrowRight size={12} /></Button>}>
              <ul className="divide-y divide-line">
                {(providers ?? []).map((p) => (
                  <li key={p.id} className="flex items-center gap-2.5 px-3 py-2">
                    <Dot tone={p.health?.ok ? 'ok' : p.capabilities?.automation_policy?.allowed === false ? 'bad' : 'idle'} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-[12px]"><span className="mono">{p.id}</span><Badge className="h-[17px] text-[10px]">{p.capabilities?.billing ?? '—'}</Badge></div>
                      <div className="truncate text-[11px] text-ink-3">{p.health?.detail}</div>
                    </div>
                    {p.capabilities?.automation_policy?.allowed === false && <ShieldAlert size={13} className="text-bad" aria-label={t('automation not allowed by vendor policy')} />}
                  </li>
                ))}
                {!providers && <li className="px-3 py-3 text-[11.5px] text-ink-3">{t('Checking providers…')}</li>}
              </ul>
            </Panel>
            <Panel title={t('Recent activity')} sub={list[0]?.title} bodyClass="max-h-[260px] overflow-y-auto">
              <ul className="px-3 py-1.5">
                {(events ?? []).slice(-14).reverse().map((e) => (
                  <li key={e.seq} className="flex items-baseline gap-2 py-[3px] text-[11.5px]">
                    <span className="mono w-[54px] shrink-0 text-[10.5px] text-ink-3">{e.ts.slice(11, 19)}</span>
                    <span className="mono text-ink-2">{e.type}</span>
                    {e.type === 'state.transition' && <span className="mono truncate text-[10.5px] text-ink-3">{stateLabel(e.payload.from)} → <span className="text-accent">{stateLabel(e.payload.to)}</span></span>}
                  </li>
                ))}
                {!events?.length && <li className="py-3 text-[11.5px] text-ink-3"><CircleCheck size={12} className="mr-1 inline" />{t('Quiet.')}</li>}
              </ul>
            </Panel>
          </div>
        </div>
      </div>
    </div>
  );
}
