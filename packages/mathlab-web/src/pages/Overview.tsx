import { useState } from 'react';
import { Plus, X, FolderGit2, FileText, RefreshCw } from 'lucide-react';
import { fmtTime, useResource } from '../api';
import { ReadinessBadge, ReadinessDetail, readinessRank, type Readiness } from '../components/Readiness';
import { Button, Entry, PageHeader, StatStrip, Tex, cn } from '../ui';
import { MiniRoute } from '../components/Journey';
import { Team } from '../components/Team';
import { computeProgress, STAGES } from '../progress';
import { go } from '../App';

const toneText = { run: 'text-accent', wait: 'text-warn', ok: 'text-ok', bad: 'text-bad', idle: 'text-ink-3' } as const;

export function Overview({ list }: { list: any[] }) {
  const [guide, setGuide] = useState(() => localStorage.getItem('guide-dismissed') !== '1');
  const { data: remote, error: remoteErr, reload: reloadRemote, loading: remoteLoading } = useResource<any[]>('/github/projects', 0);
  const { data: gh } = useResource<any>('/github/status', 0);
  const all: Readiness[] = [...list.map((r) => r.progress?.readiness).filter(Boolean), ...(Array.isArray(remote) ? remote.map((p) => p.readiness) : [])];
  const countOf = (lv: string) => all.filter((x) => x.level === lv).length;
  const needsYou = list.filter((r) => { const p = computeProgress(r); return p.tone === 'wait' && (p.action === 'resume' || p.action === 'handoff' || p.action === 'approve' || p.action === 'statement'); });

  const { data: exp } = useResource<any>('/experiences?status=', 0);
  const remoteList = Array.isArray(remote) ? [...remote].sort((a, b) => readinessRank[a.readiness.level as Readiness['level']] - readinessRank[b.readiness.level as Readiness['level']]) : [];

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-[1160px] grid-cols-1 gap-10 px-7 py-10 xl:grid-cols-[minmax(0,1fr)_260px]">
        <main className="min-w-0">
          <PageHeader title={'Research desk'} actions={<Button variant="primary" onClick={() => go('new')}><Plus size={15} /> {'New research'}</Button>}>
            {all.length ? `${all.length} ${all.length === 1 ? 'project' : 'projects'} across MathLab and GitHub.` : 'Write a statement, or continue existing research from GitHub.'}
          </PageHeader>

          <StatStrip className="mt-7" items={[
            { label: 'Studies in MathLab', value: list.length },
            { label: 'Waiting for you', value: needsYou.length, tone: needsYou.length ? 'warn' : undefined },
            { label: 'Projects on GitHub', value: remoteList.length },
            { label: 'Trusted experience', value: exp?.stats?.trusted ?? '—', hint: exp?.stats ? `${exp.stats.total} in total` : undefined },
          ]} />

          {guide && (
            <section className="rise relative mt-7 rounded-[14px] border border-line bg-panel px-6 py-5">
              <button aria-label={'Dismiss'} onClick={() => { localStorage.setItem('guide-dismissed', '1'); setGuide(false); }} className="absolute right-3 top-3 rounded-[8px] p-1 text-ink-3 hover:bg-panel-2 hover:text-ink"><X size={15} /></button>
              <h2 className="display text-[22px] text-ink">{'How it works'}</h2>
              <ol className="mt-3 flex flex-col">
                {[
                  ['Write a statement, or continue existing work', 'New research offers three ways to start. The statement is frozen at creation.'],
                  ['Start, then follow the route', 'The study moves through 8 stages; blue is current, green is done.'],
                  ['Orange means it needs you', 'When it needs you, it says exactly what to press.'],
                ].map(([t, d], i) => (
                  <li key={i} className={cn('flex gap-5 py-3', i > 0 && 'border-t border-dashed border-line-strong')}>
                    <span className="display w-[24px] shrink-0 text-[22px] leading-none text-ink-3">{i + 1}</span>
                    <div><div className="text-[14px] font-medium text-ink">{t}</div><p className="mt-0.5 text-[13px] text-ink-2">{d}</p></div>
                  </li>
                ))}
              </ol>
              <button onClick={() => go('guide')} className="mt-2 text-[13px] font-medium text-accent hover:underline">{'What each stage does'}</button>
            </section>
          )}

          <section className="mt-10">
            <h2 className="display text-[28px] text-ink">{'Studies in MathLab'}</h2>
            {list.length === 0 ? (
              <div className="mt-3 rounded-[14px] border border-dashed border-line-strong px-6 py-10 text-center">
                <p className="display text-[22px] text-ink">{'No research yet'}</p>
                <p className="mx-auto mt-1 max-w-[440px] text-[13.5px] text-ink-2">{'Start with a small, precisely stated claim, or continue a project from GitHub.'}</p>
                <div className="mt-4 flex justify-center gap-2"><Button variant="primary" onClick={() => go('new')}><Plus size={14} /> {'New research'}</Button><Button variant="outline" onClick={() => go('new/github')}>{'Continue from GitHub'}</Button></div>
              </div>
            ) : (
              <div className="mt-3 overflow-hidden rounded-[14px] border border-line bg-panel">
                {list.map((r, i) => {
                  const p = computeProgress(r);
                  const stage = STAGES[p.currentIndex]!;
                  return (
                    <div key={r.id} className={cn(i > 0 && 'border-t border-line')}>
                      <Entry onClick={() => go(`r/${r.id}`)} left={<div className="flex flex-col gap-1"><span className="mono text-[12px] text-ink-3">{fmtTime(r.updated_at)}</span><span className="text-[12.5px] text-ink-2">{`Step ${p.currentIndex + 1}/8`}</span><span className="text-[12px] text-ink-3">{stage.en}</span></div>}>
                        <div className="text-[15.5px] font-semibold leading-snug text-ink"><Tex>{r.title}</Tex></div>
                        {r.statement && <div className="mt-1 line-clamp-1 text-[13px] text-ink-3"><Tex>{r.statement}</Tex></div>}
                        <div className="mt-3"><MiniRoute p={p} /></div>
                        <p className={cn('mt-2.5 text-[13.5px] font-medium', toneText[p.tone])}>{p.headline}</p>
                        {r.progress?.readiness && <div className="mt-2 flex items-center gap-2"><ReadinessBadge r={r.progress.readiness} /><span className="truncate text-[12.5px] text-ink-2">{r.progress.readiness.en}</span></div>}
                      </Entry>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="mt-12">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="display text-[28px] text-ink">{`Projects on GitHub`} <span className="mono text-[13px] text-ink-3">{gh?.org ?? 'Math-Eray'}</span></h2>
              <div className="flex items-center gap-3">
                <button onClick={() => go('new/github')} className="text-[13px] font-medium text-accent hover:underline">{'Continue one of them'}</button>
                <button onClick={() => fetch('/api/v1/github/projects?fresh=1').then(reloadRemote)} className="flex items-center gap-1 text-[13px] text-ink-2 hover:text-ink"><RefreshCw size={12} className={cn(remoteLoading && 'animate-spin')} />{'Refresh'}</button>
              </div>
            </div>
            {remoteErr && <p className="mt-3 rounded-[14px] border border-line bg-panel p-4 text-[13.5px] text-ink-2">{'Cannot read GitHub: '}{remoteErr}</p>}
            {!remote && !remoteErr && <p className="mt-3 text-[13.5px] text-ink-3">{'Reading READMEs from GitHub…'}</p>}
            {remoteList.length > 0 && (
              <div className="mt-3 overflow-hidden rounded-[14px] border border-line bg-panel">
                {remoteList.map((p, i) => {
                  const total = p.counts.done + p.counts.computed + p.counts.partial + p.counts.open || 1;
                  return (
                    <div key={p.key} className={cn(i > 0 && 'border-t border-line')}>
                      <Entry left={<div className="flex flex-col items-start gap-2"><span className="mono text-[12.5px] text-ink">{p.id}</span><ReadinessBadge r={p.readiness} /></div>}>
                        <div className="text-[15.5px] font-semibold leading-snug text-ink"><Tex>{p.title}</Tex></div>
                        <div className="mt-1 text-[13.5px] text-ink-2"><Tex>{p.conjecture}</Tex></div>
                        <div className="mt-3 flex h-[5px] max-w-[460px] overflow-hidden rounded-full bg-line" role="img" aria-label={`${Math.round(p.fraction * 100)}% done`}>
                          <span style={{ width: `${(p.counts.done / total) * 100}%`, background: 'var(--ok)' }} />
                          <span style={{ width: `${(p.counts.computed / total) * 100}%`, background: 'color-mix(in oklab, var(--ok) 50%, var(--accent))' }} />
                          <span style={{ width: `${(p.counts.partial / total) * 100}%`, background: 'var(--warn)' }} />
                        </div>
                        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-ink-3">
                          <span><b className="font-medium text-ok">{p.counts.done}</b> {'proved'}</span>
                          <span><b className="font-medium text-ink-2">{p.counts.computed}</b> {'computed'}</span>
                          {p.counts.partial > 0 && <span><b className="font-medium text-warn">{p.counts.partial}</b> {'partial'}</span>}
                          <span><b className="font-medium text-ink-2">{p.counts.open}</b> {'open'}</span>
                        </div>
                        <div className="mt-1.5 text-[12.5px] text-ink-2"><Tex>{p.statusText}</Tex></div>
                        <details className="mt-2 text-[12.5px]"><summary className="cursor-pointer text-ink-3 hover:text-ink">{'Publishable?'}</summary><div className="mt-2"><ReadinessDetail r={p.readiness} /></div></details>
                        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]">
                          <a href={p.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 text-ink hover:underline"><FolderGit2 size={13} />{`${p.org}/${p.repo}`}</a>
                          {p.papers.map((pp: string) => <a key={pp} href={`https://github.com/${p.org}/${p.repo}/blob/HEAD/${pp}`} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 text-ink-2 hover:underline"><FileText size={13} />{pp.split('/').pop()}</a>)}
                          {p.doi && <a href={`https://doi.org/${p.doi}`} target="_blank" rel="noreferrer noopener" className="text-ink-2 hover:underline">doi:{p.doi}</a>}
                        </div>
                      </Entry>
                    </div>
                  );
                })}
              </div>
            )}
            <p className="mt-3 text-[12px] text-ink-3">{'Derived from the README status tables; guidance only. AI review is not peer review.'}</p>
          </section>
        </main>

        <aside className="flex flex-col gap-8 xl:pt-[6px]">
          <section>
            <div className="flex items-baseline justify-between">
              <h2 className="display text-[22px] text-ink">{'Model team'}</h2>
              <button onClick={() => go('settings')} className="text-[12px] text-accent hover:underline">{'Settings'}</button>
            </div>
            <div className="mt-4"><Team /></div>
          </section>
          <section className="border-t border-line pt-6 text-[13px] leading-relaxed text-ink-2">
            <h2 className="display text-[22px] text-ink">{'Reading results'}</h2>
            <dl className="mt-3 flex flex-col gap-2">
              <div><dt className="font-semibold text-ok">{'Kernel-checked'}</dt><dd>{'Passed the Lean kernel; strongest evidence.'}</dd></div>
              <div><dt className="font-semibold text-accent">{'AI-reviewed'}</dt><dd>{'All reviewers agreed; not a formal proof.'}</dd></div>
              <div><dt className="font-semibold text-warn">{'Partial'}</dt><dd>{'Not every gate passed; the package lists gaps.'}</dd></div>
              <div><dt className="font-semibold text-bad">{'Refuted'}</dt><dd>{'A verified counterexample.'}</dd></div>
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
