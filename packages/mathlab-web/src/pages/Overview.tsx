import { useState } from 'react';
import { Plus, X, PenLine, Route, Hand } from 'lucide-react';
import { fmtTime } from '../api';
import { Button, Tex, cn } from '../ui';
import { MiniRoute } from '../components/Journey';
import { Team } from '../components/Team';
import { computeProgress, L, STAGES } from '../progress';
import { go } from '../App';

const toneText = { run: 'text-accent', wait: 'text-warn', ok: 'text-ok', bad: 'text-bad', idle: 'text-ink-3' } as const;

export function Overview({ list }: { list: any[] }) {
  const [guide, setGuide] = useState(() => localStorage.getItem('guide-dismissed') !== '1');
  const needsYou = list.filter((r) => { const p = computeProgress(r); return p.tone === 'wait' && (p.action === 'resume' || p.action === 'handoff' || p.action === 'approve' || p.action === 'statement'); });

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-[1180px] grid-cols-1 gap-8 px-8 py-8 xl:grid-cols-[minmax(0,1fr)_300px]">
        <main className="min-w-0">
          <header className="flex items-end justify-between gap-4">
            <div>
              <h1 className="display text-[30px] font-semibold leading-tight text-ink">{L('研究台', 'Research desk')}</h1>
              <p className="mt-1 text-[13.5px] text-ink-2">{list.length ? L(`${list.length} 项研究${needsYou.length ? `，其中 ${needsYou.length} 项在等你` : ''}`, `${list.length} studies${needsYou.length ? `, ${needsYou.length} waiting for you` : ''}`) : L('写下一个命题，剩下的交给模型团队。', 'Write a statement; the model team does the rest.')}</p>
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
                            <div className="truncate text-[15px] font-semibold text-ink">{r.title}</div>
                            {r.statement && <div className="mt-0.5 line-clamp-1 text-[12.5px] text-ink-3"><Tex>{r.statement}</Tex></div>}
                          </div>
                          <span className="shrink-0 text-[12px] text-ink-3">{fmtTime(r.updated_at)}</span>
                        </div>
                        <div className="mt-4"><MiniRoute p={p} /></div>
                        <div className="mt-3 flex items-baseline justify-between gap-3">
                          <p className={cn('text-[13px] font-medium', toneText[p.tone])}>{p.headline}</p>
                          <span className="shrink-0 text-[12px] text-ink-3">{L(`第 ${p.currentIndex + 1}/8 步：${stage.zh}`, `Step ${p.currentIndex + 1}/8: ${stage.en}`)}</span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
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
