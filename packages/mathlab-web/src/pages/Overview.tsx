import { useState } from 'react';
import { Plus, X, PenLine, Route, Hand, FolderGit2, FileText, RefreshCw } from 'lucide-react';
import { fmtTime, useResource } from '../api';
import { ReadinessBadge, ReadinessDetail, readinessRank, type Readiness } from '../components/Readiness';
import { Button, Tex, cn } from '../ui';
import { MiniRoute } from '../components/Journey';
import { Team } from '../components/Team';
import { computeProgress, L, STAGES } from '../progress';
import { go } from '../App';

const toneText = { run: 'text-accent', wait: 'text-warn', ok: 'text-ok', bad: 'text-bad', idle: 'text-ink-3' } as const;

export function Overview({ list }: { list: any[] }) {
  const [guide, setGuide] = useState(() => localStorage.getItem('guide-dismissed') !== '1');
  const { data: remote, error: remoteErr, reload: reloadRemote, loading: remoteLoading } = useResource<any[]>('/github/projects', 0);
  const { data: gh } = useResource<any>('/github/status', 0);
  const all: Readiness[] = [...list.map((r) => r.progress?.readiness).filter(Boolean), ...(Array.isArray(remote) ? remote.map((p) => p.readiness) : [])];
  const countOf = (lv: string) => all.filter((x) => x.level === lv).length;
  const needsYou = list.filter((r) => { const p = computeProgress(r); return p.tone === 'wait' && (p.action === 'resume' || p.action === 'handoff' || p.action === 'approve' || p.action === 'statement'); });

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-[1180px] grid-cols-1 gap-8 px-8 py-8 xl:grid-cols-[minmax(0,1fr)_300px]">
        <main className="min-w-0">
          <header className="flex items-end justify-between gap-4">
            <div>
              <h1 className="display text-[30px] font-semibold leading-tight text-ink">{L('研究台', 'Research desk')}</h1>
              <p className="mt-1 text-[13.5px] text-ink-2">{all.length ? L(`共 ${all.length} 个项目：${[countOf('ready') && `${countOf('ready')} 个可考虑投稿`, countOf('submitted') && `${countOf('submitted')} 个已投稿`, countOf('partial') && `${countOf('partial')} 个可发部分结果`, countOf('not-ready') && `${countOf('not-ready')} 个还不够`, countOf('educational') && `${countOf('educational')} 个是已知结果`].filter(Boolean).join('，')}${needsYou.length ? `；${needsYou.length} 个在等你处理` : ''}`, `${all.length} projects${needsYou.length ? `, ${needsYou.length} waiting for you` : ''}`) : L('写下一个命题，剩下的交给模型团队。', 'Write a statement; the model team does the rest.')}</p>
            </div>
            <Button variant="primary" className="h-[36px] px-4 text-[13.5px]" onClick={() => go('new')}><Plus size={15} /> {L('新建研究', 'New research')}</Button>
          </header>

          {guide && (
            <section className="rise relative mt-6 rounded-[14px] border border-line bg-panel p-5">
              <button aria-label={L('关闭引导', 'Dismiss')} onClick={() => { localStorage.setItem('guide-dismissed', '1'); setGuide(false); }} className="absolute right-3 top-3 rounded-[6px] p-1 text-ink-3 hover:bg-panel-2 hover:text-ink"><X size={15} /></button>
              <h2 className="display text-[17px] font-semibold text-ink">{L('三步用起来', 'Three steps')}</h2>
              <ol className="mt-4 grid gap-4 md:grid-cols-3">
                {[
                  { icon: <PenLine size={18} />, t: L('写下命题', 'Write the statement'), d: L('点「新建研究」，用中文或英文加 LaTeX 写清要证明的结论。它会被冻结，模型改不了。', 'Click New research and state the claim precisely. It is frozen.') },
                  { icon: <Route size={18} />, t: L('按开始，看路线图', 'Start and watch the route'), d: L('研究会依次走过 8 个阶段。路线图上蓝色是正在做的，绿色是做完的。', 'The study moves through 8 stages; blue is current, green is done.') },
                  { icon: <Hand size={18} />, t: L('黄色时轮到你', 'Amber means it needs you'), d: L('额度用完、需要确认或批准时会变黄，并告诉你点哪个按钮。', 'When amber, it tells you exactly what to press.') },
                ].map((s, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="grid size-[34px] shrink-0 place-items-center rounded-full bg-accent-soft text-accent">{s.icon}</span>
                    <div><div className="text-[13.5px] font-semibold text-ink">{i + 1}. {s.t}</div><p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-2">{s.d}</p></div>
                  </li>
                ))}
              </ol>
              <button onClick={() => go('guide')} className="mt-4 text-[12.5px] font-medium text-accent hover:underline">{L('看完整说明：8 个阶段分别做什么', 'Full guide: what each stage does')}</button>
            </section>
          )}

          <section className="mt-7">
            <h2 className="display mb-3 text-[18px] font-semibold text-ink">{L('MathLab 里的研究', 'Studies in MathLab')}</h2>
            {list.length === 0 ? (
              <div className="rounded-[14px] border border-dashed border-line-strong bg-panel/60 px-6 py-12 text-center">
                <p className="display text-[18px] text-ink">{L('还没有研究', 'No research yet')}</p>
                <p className="mx-auto mt-1 max-w-[420px] text-[13px] text-ink-2">{L('从一个你确定表述无误的小命题开始，比如「前 n 个奇数之和等于 n²」，先熟悉整个流程。', 'Start with a small, precisely stated claim to learn the flow.')}</p>
                <Button variant="primary" className="mt-4" onClick={() => go('new')}><Plus size={14} /> {L('新建研究', 'New research')}</Button>
              </div>
            ) : (
              <ul className="flex flex-col gap-3">
                {list.map((r) => {
                  const p = computeProgress(r);
                  const stage = STAGES[p.currentIndex]!;
                  return (
                    <li key={r.id}>
                      <button onClick={() => go(`r/${r.id}`)} className="group w-full rounded-[14px] border bg-panel p-5 text-left transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-[0_2px_10px_-4px_rgba(27,36,51,0.12)] focus-visible:outline-2 focus-visible:outline-accent" style={{ borderColor: p.tone === 'wait' ? 'color-mix(in oklab, var(--warn) 45%, var(--line))' : 'var(--line)' }}>
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0">
                            <div className="truncate text-[15px] font-semibold text-ink"><Tex>{r.title}</Tex></div>
                            {r.statement && <div className="mt-0.5 line-clamp-1 text-[12.5px] text-ink-3"><Tex>{r.statement}</Tex></div>}
                          </div>
                          <span className="shrink-0 text-[12px] text-ink-3">{fmtTime(r.updated_at)}</span>
                        </div>
                        <div className="mt-4"><MiniRoute p={p} /></div>
                        <div className="mt-3 flex items-baseline justify-between gap-3">
                          <p className={cn('text-[13px] font-medium', toneText[p.tone])}>{p.headline}</p>
                          <span className="shrink-0 text-[12px] text-ink-3">{L(`第 ${p.currentIndex + 1}/8 步：${stage.zh}`, `Step ${p.currentIndex + 1}/8: ${stage.en}`)}</span>
                        </div>
                        {r.progress?.readiness && <div className="mt-3 flex items-center gap-2 border-t border-line pt-3"><span className="text-[12px] text-ink-3">{L('能不能发表', 'Publishable?')}</span><ReadinessBadge r={r.progress.readiness} /><span className="truncate text-[12px] text-ink-2">{L(r.progress.readiness.zh, r.progress.readiness.en)}</span></div>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="mt-9">
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <h2 className="display text-[18px] font-semibold text-ink">{L(`GitHub 上的项目（${gh?.org ?? 'Math-Eray'}）`, `Projects on GitHub (${gh?.org ?? 'Math-Eray'})`)}</h2>
              <button onClick={() => fetch('/api/v1/github/projects?fresh=1').then(reloadRemote)} className="flex items-center gap-1 text-[12px] text-accent hover:underline"><RefreshCw size={12} className={cn(remoteLoading && 'animate-spin')} />{L('刷新', 'Refresh')}</button>
            </div>
            {remoteErr && <p className="rounded-[12px] border border-line bg-panel p-4 text-[13px] text-ink-2">{L('读不到 GitHub：', 'Cannot read GitHub: ')}{remoteErr}</p>}
            {!remote && !remoteErr && <p className="text-[13px] text-ink-3">{L('正在读取 GitHub 上的 README…', 'Reading READMEs from GitHub…')}</p>}
            <ul className="flex flex-col gap-3">
              {(Array.isArray(remote) ? [...remote].sort((a, b) => readinessRank[a.readiness.level as Readiness['level']] - readinessRank[b.readiness.level as Readiness['level']]) : []).map((p) => {
                const total = p.counts.done + p.counts.computed + p.counts.partial + p.counts.open || 1;
                return (
                  <li key={p.key} className="rounded-[14px] border border-line bg-panel p-5">
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <div className="text-[15px] font-semibold text-ink"><Tex>{p.title}</Tex></div>
                        <div className="mt-0.5 text-[12.5px] text-ink-2">{L('猜想：', 'Conjecture: ')}<Tex>{p.conjecture}</Tex></div>
                      </div>
                      <ReadinessBadge r={p.readiness} />
                    </div>
                    <div className="mt-4 flex h-[8px] overflow-hidden rounded-full bg-line" role="img" aria-label={L(`完成度 ${Math.round(p.fraction * 100)}%`, `${Math.round(p.fraction * 100)}% done`)}>
                      <span style={{ width: `${(p.counts.done / total) * 100}%`, background: 'var(--ok)' }} />
                      <span style={{ width: `${(p.counts.computed / total) * 100}%`, background: 'color-mix(in oklab, var(--ok) 55%, var(--accent))' }} />
                      <span style={{ width: `${(p.counts.partial / total) * 100}%`, background: 'var(--warn)' }} />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-3">
                      <span><b className="text-ok">{p.counts.done}</b> {L('项已证明', 'proved')}</span>
                      <span><b className="text-ink-2">{p.counts.computed}</b> {L('项有限计算', 'computed')}</span>
                      {p.counts.partial > 0 && <span><b className="text-warn">{p.counts.partial}</b> {L('项部分完成', 'partial')}</span>}
                      <span><b className="text-ink-2">{p.counts.open}</b> {L('项仍开放', 'open')}</span>
                      <span className="text-ink-2"><Tex>{p.statusText}</Tex></span>
                    </div>
                    <div className="mt-4 border-t border-line pt-3"><ReadinessDetail r={p.readiness} /></div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <a href={p.url} target="_blank" rel="noreferrer noopener" className="inline-flex h-[28px] items-center gap-1.5 rounded-[7px] border border-line-strong px-2.5 text-[12px] text-ink hover:bg-panel-2"><FolderGit2 size={13} />{`${p.org}/${p.repo}`}</a>
                      {p.papers.map((pp: string) => <a key={pp} href={`https://github.com/${p.org}/${p.repo}/blob/HEAD/${pp}`} target="_blank" rel="noreferrer noopener" className="inline-flex h-[28px] items-center gap-1.5 rounded-[7px] border border-line px-2.5 text-[12px] text-ink-2 hover:bg-panel-2"><FileText size={13} />{pp.split('/').pop()}</a>)}
                      {p.doi && <a href={`https://doi.org/${p.doi}`} target="_blank" rel="noreferrer noopener" className="inline-flex h-[28px] items-center rounded-[7px] border border-line px-2.5 text-[12px] text-ink-2 hover:bg-panel-2">doi:{p.doi}</a>}
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 text-[11.5px] text-ink-3">{L('根据仓库 README 里的状态表自动判断，只作参考；AI 审稿不等于同行评审，投稿前请老师或同行读一遍。', 'Derived from the README status tables; guidance only. AI review is not peer review.')}</p>
          </section>
        </main>

        <aside className="flex flex-col gap-5 xl:pt-[76px]">
          <section className="rounded-[14px] border border-line bg-panel p-5">
            <div className="flex items-baseline justify-between">
              <h2 className="display text-[16px] font-semibold text-ink">{L('模型团队', 'Model team')}</h2>
              <button onClick={() => go('settings')} className="text-[12px] text-accent hover:underline">{L('设置', 'Settings')}</button>
            </div>
            <div className="mt-4"><Team /></div>
          </section>
          <section className="rounded-[14px] border border-line bg-panel p-5 text-[12.5px] leading-relaxed text-ink-2">
            <h2 className="display text-[15px] font-semibold text-ink">{L('结果怎么读', 'Reading results')}</h2>
            <dl className="mt-3 flex flex-col gap-2">
              <div><dt className="font-semibold text-ok">{L('内核已验证', 'Kernel-checked')}</dt><dd>{L('Lean 机器检查通过，最可靠。', 'Passed the Lean kernel; strongest evidence.')}</dd></div>
              <div><dt className="font-semibold text-accent">{L('AI 审稿通过', 'AI-reviewed')}</dt><dd>{L('三个模型都认可，但不等于正式证明。', 'All reviewers agreed; not a formal proof.')}</dd></div>
              <div><dt className="font-semibold text-warn">{L('部分成果', 'Partial')}</dt><dd>{L('没过全部关卡，成果包写明了缺什么。', 'Not every gate passed; the package lists gaps.')}</dd></div>
              <div><dt className="font-semibold text-bad">{L('已证伪', 'Refuted')}</dt><dd>{L('找到并核实了反例。', 'A verified counterexample.')}</dd></div>
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
